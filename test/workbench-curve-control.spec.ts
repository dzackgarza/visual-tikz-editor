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
import { chooseTool, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    for (const contact of ["touch", "pen"] as const) {
      story(
        { viewport: tablet },
        `edits a curve point from the curve's own control by ${contact} in ${tablet.name}`,
        async function () {
          await editorReady(page);
          await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
          await pasteCode(page, String.raw`\begin{tikzpicture}
          \draw (2,0) .. controls (3,4) and (5,4) .. (6,0) .. controls (7,-4) and (9,-4) .. (10,0) .. controls (11,4) and (13,4) .. (14,0);
          \end{tikzpicture}`);
          await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
          const frame = editorFrame(page);
          const curve = frame.locator('svg [data-source-id="path:0"]').first();
          await expect(curve).toBeVisible();
          const input = await TabletInput.attach(page);
          await fitDiagram(frame, input);
          const tap = async (point: { x: number; y: number }) =>
            contact === "touch" ? input.touch([point]) : input.penStroke([point]);
          await chooseTool(frame, input, "Lasso");
          await tap(await strokePoint(page, curve, 0.15));
          await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);
          await tap(await stableCenter(frame.getByRole("toolbar", { name: "Selection", exact: true }).getByRole("button", { name: "Edit Points", exact: true })));
          const pointAt = async (x: number) => {
            const frameBox = (await page
              .locator('iframe[title="TikZ visual editor"]')
              .boundingBox())!;
            const anchors = await frame
              .locator('rect[data-handle-kind="move-handle"][data-source-id="path:0"]')
              .evaluateAll((nodes) =>
                nodes
                  .map((node) => {
                    const box = node.getBoundingClientRect();
                    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
                  })
                  .sort((a, b) => a.x - b.x),
              );
            return { x: frameBox.x + anchors[x].x, y: frameBox.y + anchors[x].y };
          };
          await tap(await pointAt(1));
          await expect(selectedPoints(frame)).toHaveCount(1);
          for (const name of ["Corner", "Smooth", "Delete", "Split"]) {
            await expect(frame.getByRole("toolbar", { name: "Selection", exact: true }).getByRole("button", { name, exact: true })).toBeVisible();
          }
          await storyScreenshot(page, `point-selected-${contact}-${tablet.name}`);
          await expect(
            frame.getByRole("button", { name: "Point actions", exact: true }),
          ).toHaveCount(0);
          await input.longPress(await pointAt(1));
          await expect(frame.getByRole("menu")).toHaveCount(0);
          await expect(
            frame.getByRole("toolbar", { name: "Selection", exact: true }).getByRole("button", { name: "Corner", exact: true }),
          ).toBeVisible();
          const before = (await editorDebug(page)).source;
          await input.touch([
            await stableCenter(frame.getByRole("toolbar", { name: "Selection", exact: true }).getByRole("button", { name: "Corner", exact: true })),
          ]);
          await expect.poll(async () => (await editorDebug(page)).source).not.toBe(before);
          assert.match((await editorDebug(page)).source, /\(6,0\)/);
          await expect(selectedPoints(frame)).toHaveCount(1);
          await input.touch([
            await stableCenter(frame.getByRole("toolbar", { name: "Selection", exact: true }).getByRole("button", { name: "Delete", exact: true })),
          ]);
          await expect.poll(async () => (await editorDebug(page)).source).not.toMatch(/\(6,0\)/);
        },
      );
    }
  }
});
