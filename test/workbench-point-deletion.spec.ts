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
  TabletInput,
} from "./tablet";
import { chooseTool, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    for (const contact of ["touch", "pen"] as const) {
      story(
        { viewport: tablet },
        `deletes a chosen subset of a curve's points by ${contact} in ${tablet.name}`,
        async function () {
          await editorReady(page);
          await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
          await pasteCode(page, String.raw`\begin{tikzpicture}
          \draw (2,0) .. controls (3,4) and (5,4) .. (6,0) .. controls (7,-4) and (9,-4) .. (10,0) .. controls (11,4) and (13,4) .. (14,0) .. controls (15,-4) and (17,-4) .. (18,0);
          \end{tikzpicture}`);
          await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
          const frame = editorFrame(page);
          const curve = frame.locator('svg [data-source-id="path:0"]').first();
          await expect(curve).toBeVisible();
          const input = await TabletInput.attach(page);
          await fitDiagram(frame, input);
          const frameBox = (await page
            .locator('iframe[title="TikZ visual editor"]')
            .boundingBox())!;
          const tap = async (point: { x: number; y: number }) =>
            contact === "touch" ? input.touch([point]) : input.penStroke([point]);
          await chooseTool(frame, input, "Lasso");
          const onCurve = await curve.evaluate((path: SVGGeometryElement) => {
            const p = path.getPointAtLength(path.getTotalLength() * 0.15);
            const m = path.getScreenCTM()!;
            return { x: p.x * m.a + p.y * m.c + m.e, y: p.x * m.b + p.y * m.d + m.f };
          });
          await tap({ x: frameBox.x + onCurve.x, y: frameBox.y + onCurve.y });
          await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);
          await input.touch([
            await stableCenter(frame.getByRole("button", { name: "Edit Points", exact: true })),
          ]);
          await expect(frame.getByRole("button", { name: "Done", exact: true })).toBeVisible();
          await storyScreenshot(page, `curve-actions-${contact}-${tablet.name}`);
          const anchors = frame.locator(
            'rect[data-handle-kind="move-handle"][data-source-id="path:0"]',
          );
          const points = await anchors.evaluateAll((nodes) =>
            nodes
              .map((node) => {
                const box = node.getBoundingClientRect();
                return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
              })
              .sort((a, b) => a.x - b.x),
          );
          assert.ok(points.length >= 5, `anchors: ${points.length}`);
          for (const point of [points[1], points[2]]) {
            await tap({ x: frameBox.x + point.x, y: frameBox.y + point.y });
          }
          await expect(selectedPoints(frame)).toHaveCount(2);
          await input.touch([
            await stableCenter(frame.getByRole("toolbar", { name: "Selection", exact: true }).getByRole("button", { name: "Delete", exact: true })),
          ]);
          await expect
            .poll(
              async () => ((await editorDebug(page)).source.match(/\.\. controls/g) ?? []).length,
            )
            .toBe(2);
          assert.match((await editorDebug(page)).source, /\(2,0\)[\s\S]*\(14,0\)[\s\S]*\(18,0\)/);
          assert.doesNotMatch((await editorDebug(page)).source, /\(6,0\)|\(10,0\)/);
        },
      );
    }
  }
});
