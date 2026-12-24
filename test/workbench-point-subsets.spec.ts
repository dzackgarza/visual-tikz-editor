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
  strokePoint,
  TabletInput,
} from "./tablet";
import { chooseTool, documentHistory, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `leaves point editing with Escape and keeps the curve ready to edit in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const authored = String.raw`\begin{tikzpicture}
\draw (1,1) .. controls (2,4) and (4,4) .. (5,1) .. controls (6,-2) and (8,-2) .. (9,1);
\end{tikzpicture}`;
        await pasteCode(page, authored);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        const curve = frame.locator('svg [data-source-id="path:0"]').first();
        await input.penStroke([await strokePoint(page, curve, 0.3)]);
        const strip = frame.getByRole("toolbar", { name: "Selection", exact: true });
        await expect(strip.getByRole("button", { name: "Edit Points", exact: true })).toBeVisible();
        await input.penStroke([await stableCenter(strip.getByRole("button", { name: "Edit Points", exact: true }))]);
        const anchor = frame.locator('rect[data-handle-kind="move-handle"][data-source-id="path:0"]').nth(1);
        const anchorBox = (await anchor.boundingBox())!;
        await input.penHover({ x: anchorBox.x + anchorBox.width / 2 + 9, y: anchorBox.y + anchorBox.height / 2 });
        await expect(anchor).toHaveAttribute("style", /fill: var\(--accent\)/);
        await input.penStroke([{ x: anchorBox.x + anchorBox.width / 2, y: anchorBox.y + anchorBox.height / 2 }]);
        await expect(selectedPoints(frame)).toHaveCount(1);
        await page.keyboard.press("Escape");
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);
        await expect(strip.getByRole("button", { name: "Edit Points", exact: true })).toBeVisible();
        await input.penStroke([await stableCenter(strip.getByRole("button", { name: "Edit Points", exact: true }))]);
        await expect(strip.getByRole("button", { name: "Done", exact: true })).toBeVisible();
        assert.equal((await editorDebug(page)).source, authored);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `moves the touched point with a pen drag in point editing, as one undo step, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page
          .getByRole("button", { name: "Code: left sidebar", exact: true })
          .click();
        const authored = String.raw`\begin{tikzpicture}
\draw (1,1) .. controls (2,4) and (4,4) .. (5,1) .. controls (6,-2) and (8,-2) .. (9,1);
\end{tikzpicture}`;
        await pasteCode(page, authored);
        await page
          .getByRole("button", { name: "Code: left sidebar", exact: true })
          .click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([
          await strokePoint(
            page,
            frame.locator('svg [data-source-id="path:0"]').first(),
            0.3,
          ),
        ]);
        const strip = frame.getByRole("toolbar", {
          name: "Selection",
          exact: true,
        });
        await input.penStroke([
          await stableCenter(
            strip.getByRole("button", { name: "Edit Points", exact: true }),
          ),
        ]);
        await expect(
          strip.getByRole("button", { name: "Done", exact: true }),
        ).toBeVisible();
        const anchor = frame
          .locator(
            'rect[data-handle-kind="move-handle"][data-source-id="path:0"]',
          )
          .nth(1);
        const center = async () => {
          const box = (await anchor.boundingBox())!;
          return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        };
        const from = await center();
        await input.penDown(from);
        for (let i = 1; i <= 10; i++)
          await input.penMove({ x: from.x, y: from.y - i * 6 });
        await input.penUp({ x: from.x, y: from.y - 60 });
        await expect
          .poll(async () => (await editorDebug(page)).source, {
            message: "The drag did not move the point",
          })
          .not.toBe(authored);
        const moved = (await editorDebug(page)).source;
        const anchors = [...moved.matchAll(/\((-?[\d.]+),\s*(-?[\d.]+)\)/g)]
          .filter((_, i) => i % 3 === 0)
          .map((match) => ({ x: Number(match[1]), y: Number(match[2]) }));
        assert.deepEqual(
          [anchors[0], anchors[2]],
          [
            { x: 1, y: 1 },
            { x: 9, y: 1 },
          ],
          moved,
        );
        assert.ok(anchors[1].y > 1 && Math.abs(anchors[1].x - 5) < 0.01, moved);
        await expect(selectedPoints(frame)).toHaveCount(1);
        await expect(
          strip.getByRole("button", { name: "Done", exact: true }),
        ).toBeVisible();
        assert.deepEqual((await editorDebug(page)).selection, ["path:0"]);
        await input.penStroke([await center()]);
        await expect(selectedPoints(frame)).toHaveCount(0);
        assert.equal((await editorDebug(page)).source, moved);
        await input.touch([
          await stableCenter(
            documentHistory("Undo"),
          ),
        ]);
        await expect
          .poll(async () => (await editorDebug(page)).source)
          .toBe(authored);
      },
    );
  }
});
