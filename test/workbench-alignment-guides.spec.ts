import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  layoutBox,
  pasteCode,
  stableCenter,
  storyScreenshot,
  TabletInput,
} from "./tablet";
import { chooseTool, documentHistory, page, setSnapRule, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `shows an alignment guide when a dragged square meets a circle's top, locked and free, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
        \draw (0,0) -- (10,0);
        \draw (0,0) -- (0,10);
        \draw (0,0) circle (2);
        \draw (4,-6) rectangle (6,-4);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:3"]').first()).toBeVisible();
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
        await chooseTool(frame, input, "Lasso");
        const guides = frame.locator('[class*="snapOverlay"] [class*="snapLine"]');
        for (const locked of [true, false]) {
          await setSnapRule(frame, input, "Lattice", locked);
          const grab = at(4, -5);
          await input.penDown(grab);
          for (let step = 1; step <= 12; step++) {
            await input.penMove(at(4, -5 + step / 2));
          }
          await expect(async () => {
            const top = (await layoutBox(frame.locator('svg [data-source-id="path:3"]').first())).y;
            expect(Math.abs(top - at(0, 2).y)).toBeLessThan(3);
          }).toPass({ timeout: 5_000 });
          await expect(async () => {
            const drawn = await guides.first().evaluate((line) => {
              const box = line.getBoundingClientRect();
              const style = getComputedStyle(line);
              return (
                Math.max(box.width, box.height) > 20 &&
                style.visibility === "visible" &&
                style.stroke !== "none" &&
                Number(style.opacity) > 0
              );
            });
            expect(drawn, "The alignment guide is drawn").toBe(true);
          }).toPass({ timeout: 5_000 });
          await storyScreenshot(
            page,
            `alignment-guide-${locked ? "locked" : "free"}-${tablet.name}`,
          );
          await input.penUp(at(4, 1));
          await expect.poll(async () => (await editorDebug(page)).source).toMatch(/rectangle/);
          await input.touch([
            await stableCenter(documentHistory("Undo")),
          ]);
          await expect
            .poll(async () => (await editorDebug(page)).source)
            .toContain("(4,-6) rectangle (6,-4)");
        }
        await setSnapRule(frame, input, "Alignment", false);
        await input.penDown(at(4, -5));
        for (let step = 1; step <= 12; step++) {
          await input.penMove(at(4, -5 + step / 2));
        }
        await expect(async () => {
          const top = (await layoutBox(frame.locator('svg [data-source-id="path:3"]').first())).y;
          expect(Math.abs(top - at(0, 2).y)).toBeLessThan(3);
        }).toPass({ timeout: 5_000 });
        await expect(guides).toHaveCount(0);
        await input.penUp(at(4, 1));
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/rectangle/);
        await input.touch([
          await stableCenter(documentHistory("Undo")),
        ]);
        await expect
          .poll(async () => (await editorDebug(page)).source)
          .toContain("(4,-6) rectangle (6,-4)");
      },
    );
  }
});
