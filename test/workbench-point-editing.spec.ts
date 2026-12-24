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
  strokePoint,
  TabletInput,
} from "./tablet";
import { chooseTool, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `edits a point on a styled curve from its control in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
        \draw[red, thick] (2,0) .. controls (3,4) and (5,4) .. (6,0) .. controls (7,-4) and (9,-4) .. (10,0);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const curve = frame.locator('svg [data-source-id="path:0"]').first();
        await expect(curve).toBeVisible();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        await input.touch([await strokePoint(page, curve, 0.2)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);
        await expect(
          frame.getByRole("toolbar", { name: "Selection", exact: true }).getByRole("button", { name: "Edit Points", exact: true }),
        ).toBeVisible();
        await input.touch([await stableCenter(frame.getByRole("toolbar", { name: "Selection", exact: true }).getByRole("button", { name: "Edit Points", exact: true }))]);
        const frameBox = (await page.locator('iframe[title="TikZ visual editor"]').boundingBox())!;
        const middle = await frame
          .locator('rect[data-handle-kind="move-handle"][data-source-id="path:0"]')
          .evaluateAll(
            (nodes) =>
              nodes
                .map((node) => {
                  const box = node.getBoundingClientRect();
                  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
                })
                .sort((a, b) => a.x - b.x)[1],
          );
        await input.touch([{ x: frameBox.x + middle.x, y: frameBox.y + middle.y }]);
        await input.touch([
          await stableCenter(frame.getByRole("toolbar", { name: "Selection", exact: true }).getByRole("button", { name: "Corner", exact: true })),
        ]);
        await expect
          .poll(async () => (await editorDebug(page)).source)
          .not.toMatch(/\(5,4\) \.\. \(6,0\) \.\. controls \(7,-4\)/);
        assert.match((await editorDebug(page)).source, /\\draw\[red, thick\]/);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `gives a selected rectangle the shape control, not the curve control, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}\draw (2,-2) rectangle (8,2);\end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const rectangle = frame.locator('svg [data-source-id="path:0"]').first();
        await expect(rectangle).toBeVisible();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        await input.touch([await strokePoint(page, rectangle, 0.1)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);
        const strip = frame.getByRole("toolbar", { name: "Selection", exact: true });
        await expect.poll(() => strip.getByRole("button").allInnerTexts()).toEqual(["Lock", "Duplicate", "More"]);
        await expect(strip.getByRole("button", { name: "Edit Points", exact: true })).toHaveCount(0);
        await expect(strip.getByRole("button", { name: "Simplify", exact: true })).toHaveCount(0);
      },
    );
  }
});
