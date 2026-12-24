import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  pasteCode,
  selectedPoints,
  stableCenter,
  storyScreenshot,
  strokePoint,
  TabletInput,
} from "./tablet";
import { chooseShape, chooseTool, page, snapToggle, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `lands a placed line's ends and a dragged Bézier control point on whole lattice points in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
        \draw (0,0) -- (10,0);
        \draw (0,0) -- (0,10);
        \draw (2,4) .. controls (4,7) and (6,7) .. (8,4);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const curve = frame.locator('svg [data-source-id="path:2"]').first();
        await expect(curve).toBeAttached();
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
        await expect(snapToggle(frame)).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        const numbers = (line: string) =>
          [...line.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
        const sourceLines = async () =>
          (await editorDebug(page)).source.split("\n").map((line) => line.trim());
        await chooseShape(frame, input, "Line");
        await input.penStroke([at(1.3, 1.6), at(2.4, 2.1), at(3.6, 2.4)]);
        await expect.poll(async () => (await sourceLines()).filter((line) => line.startsWith("\\draw")).length).toBe(4);
        const placed = (await sourceLines()).filter((line) => line.startsWith("\\draw")).at(-1)!;
        assert.deepEqual(
          numbers(placed),
          [1, 2, 4, 2],
          `The placed line's ends are not the nearest whole lattice points: ${placed}`,
        );
        await chooseTool(frame, input, "Lasso");
        await input.touch([at(9, 9)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual([]);
        await input.penStroke([await strokePoint(page, curve, 0.5)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:2"]);
        await input.touch([await stableCenter(frame.getByRole("toolbar", { name: "Selection", exact: true }).getByRole("button", { name: "Edit Points", exact: true }))]);
        const anchors = frame.locator('rect[data-handle-kind="move-handle"][data-source-id="path:2"]');
        await expect(anchors).toHaveCount(2);
        const start = (await Promise.all((await anchors.all()).map((anchor) => stableCenter(anchor)))).sort(
          (a, b) => a.x - b.x,
        )[0];
        await input.penStroke([start]);
        await expect(selectedPoints(frame)).toHaveCount(1);
        const controls = frame.locator('circle[data-handle-kind="move-handle"][data-source-id="path:2"]');
        await expect(controls).toHaveCount(1);
        const firstControl = await stableCenter(controls.first());
        const to = at(3.4, 8.6);
        await input.penDown(firstControl);
        for (let i = 1; i <= 8; i++) {
          await input.penMove({
            x: firstControl.x + ((to.x - firstControl.x) * i) / 8,
            y: firstControl.y + ((to.y - firstControl.y) * i) / 8,
          });
        }
        await input.penUp(to);
        await expect
          .poll(async () => (await sourceLines()).find((line) => line.includes(".. controls")))
          .not.toMatch(/controls \(4,7\)/);
        const dragged = (await sourceLines()).find((line) => line.includes(".. controls"))!;
        assert.deepEqual(
          numbers(dragged),
          [2, 4, 3, 9, 6, 7, 8, 4],
          `The dragged control point is not on the nearest whole lattice point: ${dragged}`,
        );
        await storyScreenshot(page, `lattice-whole-points-${tablet.name}`);
      },
    );
  }
});
