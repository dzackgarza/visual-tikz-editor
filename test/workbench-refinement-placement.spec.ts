import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import { BEHAVIOUR_VIEWPORTS, editorDebug, editorFrame, editorReady, TabletInput, waveAcross } from "./tablet";
import { chooseTool, curveRefinement, openSimplify, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  // The choice of the corner is unit-tested in the fork (test/web/freehand-popup-place.spec.ts).
  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `places the curve refinement clear of its stroke wherever it is drawn, and Escape leaves the stroke as it was, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        const railBox = (await frame.locator("[data-diagram-tools]").boundingBox())!;
        const result = curveRefinement(frame);
        const clear = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
          Math.min(a.x + a.width, b.x + b.width) <= Math.max(a.x, b.x) ||
          Math.min(a.y + a.height, b.y + b.height) <= Math.max(a.y, b.y);
        const sideRail = railBox.height > railBox.width;
        const left = sideRail
          ? (railBox.x + railBox.width - viewport.x) / viewport.width + 0.03
          : 0.12;
        const bottom = sideRail
          ? 0.82
          : Math.min(0.82, (railBox.y - viewport.y) / viewport.height - 0.12);
        const corners = [
          [left, 0.12],
          [0.72, 0.12],
          [left, bottom],
          [0.72, bottom],
        ] as const;
        for (const [index, [fx, fy]] of corners.entries()) {
          await chooseTool(frame, input, "Pen");
          await input.penStroke(waveAcross(viewport, fx, fy, 110));
          const idsNow = () =>
            frame
              .locator("svg [data-source-id]")
              .evaluateAll((nodes) => [
                ...new Set(nodes.map((node) => node.getAttribute("data-source-id")!)),
              ]);
          await expect.poll(async () => (await idsNow()).length).toBe(index + 1);
          const ids = await idsNow();
          const drawing = frame.locator(`svg [data-source-id="${ids[ids.length - 1]}"]`).first();
          const before = (await editorDebug(page)).source;
          await openSimplify(frame, input, drawing);
          const stroke = (await drawing.boundingBox())!;
          const popup = (await result.boundingBox())!;
          assert.ok(
            clear(popup, stroke),
            `The curve refinement covers a stroke drawn at (${fx.toFixed(2)}, ${fy.toFixed(2)})`,
          );
          assert.ok(
            clear(popup, (await frame.locator("[data-diagram-tools]").boundingBox())!),
            "The curve refinement covers the rail",
          );
          await page.keyboard.press("Escape");
          await expect(result).toHaveCount(0);
          await expect.poll(async () => (await editorDebug(page)).source, "Escape changed the source").toBe(before);
        }
      },
    );
  }
});
