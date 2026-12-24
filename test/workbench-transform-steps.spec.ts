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
  TabletInput,
} from "./tablet";
import { chooseTool, documentHistory, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `shears a square from its right edge after a second tap with the pen in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const authored = String.raw`\begin{tikzpicture}
\draw (0,0) -- (10,0);
\draw (0,0) -- (0,10);
\draw (2,2) rectangle (6,6);
\end{tikzpicture}`;
        await pasteCode(page, authored);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const square = frame.locator('svg [data-source-id="path:2"]').first();
        await expect(square).toBeVisible();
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
        const unit = Math.hypot(xTen.x - origin.x, xTen.y - origin.y) / 10;
        const at = (x: number, y: number) => ({
          x:
            frameBox.x + origin.x + ((xTen.x - origin.x) * x) / 10 + ((yTen.x - origin.x) * y) / 10,
          y:
            frameBox.y + origin.y + ((xTen.y - origin.y) * x) / 10 + ((yTen.y - origin.y) * y) / 10,
        });
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([at(2, 4)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:2"]);
        await page.waitForTimeout(600);
        await input.penStroke([at(2, 4.2)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:2"]);
        await expect(frame.locator('[data-handle-kind="shear"]').first()).toBeAttached();
        const edge = at(6, 4);
        const handles = await frame.locator('[data-resize-role="right"]').evaluateAll((nodes) =>
          nodes.map((node) => {
            const box = node.getBoundingClientRect();
            return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          }),
        );
        const grip = [
          ...handles.map((point) => ({ x: point.x + frameBox.x, y: point.y + frameBox.y })),
          edge,
        ].filter((point) => Math.hypot(point.x - edge.x, point.y - edge.y) < 24)[0];
        const target = { x: grip.x, y: grip.y - 2 * unit };
        await input.penDown(grip);
        for (let i = 1; i <= 10; i++) {
          await input.penMove({ x: grip.x, y: grip.y + ((target.y - grip.y) * i) / 10 });
        }
        await input.penUp(target);
        await expect(async () => {
          const box = await layoutBox(square);
          expect(Math.abs(box.width / unit - 4), "The sheared square is 4 wide").toBeLessThan(0.3);
          expect(Math.abs(box.height / unit - 6), "The sheared square is 6 tall").toBeLessThan(0.3);
        }).toPass({ timeout: 5_000 });
        await input.penStroke([await stableCenter(documentHistory("Undo"))]);
        await expect.poll(async () => (await editorDebug(page)).source).toBe(authored);
        await editorReady(page);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:2"]);
      },
    );
  }
});
