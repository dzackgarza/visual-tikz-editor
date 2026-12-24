import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  pasteCode,
  stableCenter,
  TabletInput,
} from "./tablet";
import {
  activeToolMenu,
  chooseShape,
  page,
  setSnapRule,
  story,
  toolbarItem,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `an open path ends with Finish, Cancel drops a construction, and neither shows before a point is placed, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
        \draw (0,0) -- (10,0);
        \draw (0,0) -- (0,10);
        \path[use as bounding box] (-10,-10) rectangle (15,15);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:1"]').first()).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const frameBox = (await page.locator('iframe[title="TikZ visual editor"]').boundingBox())!;
        const ends = async (id: string) =>
          frame
            .locator(`svg [data-source-id="${id}"]`)
            .first()
            .evaluate((path: SVGGeometryElement) => {
              const m = path.getScreenCTM()!;
              return [0, path.getTotalLength()].map((length) => {
                const p = path.getPointAtLength(length);
                return { x: p.x * m.a + p.y * m.c + m.e, y: p.x * m.b + p.y * m.d + m.f };
              });
            });
        const [[origin, xTen], [, yTen]] = [await ends("path:0"), await ends("path:1")];
        const at = (x: number, y: number) => ({
          x:
            frameBox.x + origin.x + ((xTen.x - origin.x) * x) / 10 + ((yTen.x - origin.x) * y) / 10,
          y:
            frameBox.y + origin.y + ((xTen.y - origin.y) * x) / 10 + ((yTen.y - origin.y) * y) / 10,
        });
        const source = async () => (await editorDebug(page)).source;
        const draws = async () =>
          (await source())
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line.startsWith("\\draw"));
        const shapes = toolbarItem(frame, "Shapes");
        const menu = activeToolMenu(frame);
        const command = (name: "Finish" | "Cancel") => menu.getByRole("button", { name, exact: true });
        const openMenu = async (when: string) => {
          await input.touch([await stableCenter(shapes)]);
          await expect(menu, `A tap on Shapes did not open its menu ${when}`).toBeVisible();
        };
        await setSnapRule(frame, input, "Lattice", true);
        await chooseShape(frame, input, "Path");
        const authored = await source();

        await openMenu("before a point is placed");
        await expect(command("Finish"), "Finish shows before a point is placed").toHaveCount(0);
        await expect(command("Cancel"), "Cancel shows before a point is placed").toHaveCount(0);
        await input.touch([await stableCenter(shapes)]);
        await expect(menu).toHaveCount(0);

        for (const point of [at(2, 2), at(6, 2), at(6, 5)]) {
          await input.penStroke([point]);
        }
        assert.equal(await source(), authored, "The source changed before Finish");
        await openMenu("with three points placed");
        await expect(command("Cancel")).toBeVisible();
        await input.touch([await stableCenter(command("Finish"))]);
        await expect(menu, "Finish left the menu open").toHaveCount(0);
        await expect.poll(async () => (await draws()).length, { message: "Finish did not write the path" }).toBe(3);
        const path = (await draws())[2];
        assert.match(path, /\(2,2\)\s*--\s*\(6,2\)\s*--\s*\(6,5\)\s*;$/, path);
        const withPath = await source();
        await editorReady(page);

        for (const point of [at(2, 7), at(5, 7)]) {
          await input.penStroke([point]);
        }
        await openMenu("with two points placed");
        await input.touch([await stableCenter(command("Cancel"))]);
        await expect(menu, "Cancel left the menu open").toHaveCount(0);
        await openMenu("after Cancel");
        await expect(command("Cancel"), "Cancel shows after the construction was dropped").toHaveCount(0);
        await input.touch([await stableCenter(shapes)]);
        await expect(menu).toHaveCount(0);
        assert.equal(await source(), withPath, "Cancel changed the source");
        for (const point of [at(8, 6), at(8, 9)]) {
          await input.penStroke([point]);
        }
        await openMenu("with the second path placed");
        await input.touch([await stableCenter(command("Finish"))]);
        await expect.poll(async () => (await draws()).length, { message: "Finish did not write the second path" }).toBe(4);
        const second = (await draws())[3];
        assert.match(second, /\(8,6\)\s*--\s*\(8,9\)\s*;$/, second);
        await page.getByRole("button", { name: "Undo", exact: true }).click();
        await expect.poll(source, { message: "Undo did not take back the path" }).toBe(withPath);
      },
    );
  }
});
