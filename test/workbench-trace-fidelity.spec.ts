import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import { canvasSnapshot } from "./editor-snapshot";
import { editorDebug, editorFrame, editorReady, stableCenter, strokePoint, TabletInput } from "./tablet";
import {
  author,
  chooseTool,
  circleFigure,
  drawingToolbar,
  page,
  recordedDrawing,
  setPenSimplification,
  storedSource,
  story,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  story(
    {},
    "refits translucent ink from the canvas with its colour and opacity before and after reopening",
    async function () {
      const frame = editorFrame(page);
      const input = await TabletInput.attach(page);
      const restore = frame.getByRole("button", { name: "Restore Original Stroke", exact: true });
      const refinement = frame.getByRole("dialog", { name: "Curve refinement" });
      const currentSource = async () => (await editorDebug(page)).source;
      const tap = async (target: Locator) => input.touch([await stableCenter(target)]);
      const selectStroke = async () => {
        const [entry] = (await canvasSnapshot()).originalInk;
        const drawing = frame.locator(`svg [data-source-id="${entry.sourceIds[0]}"]`).first();
        await input.touch([await strokePoint(page, drawing, 0.5)]);
        const whole = frame.getByRole("button", { name: "Done", exact: true });
        if (await whole.isVisible()) {
          await tap(whole);
        }
      };
      const simplify = async () => {
        const before = await currentSource();
        await tap(frame.getByRole("button", { name: "Simplify", exact: true }));
        await expect(refinement).toBeVisible();
        await tap(refinement.getByRole("button", { name: "Accept", exact: true }));
        await expect(refinement).toHaveCount(0);
        await expect.poll(currentSource).not.toBe(before);
      };
      await author(circleFigure);
      await chooseTool(frame, input, "Pen");
      await setPenSimplification(frame, input, "0");
      const colour = drawingToolbar(frame).getByRole("button", { name: /^Colour 1: / });
      await tap(colour);
      const popup = frame.getByRole("dialog", { name: "Colour options" });
      const hex = popup.getByRole("textbox", { name: "Hex", exact: true });
      await tap(hex);
      await hex.press("ControlOrMeta+a");
      await hex.pressSequentially("112233");
      const opacity = popup.getByRole("slider", { name: "Opacity" });
      await opacity.focus();
      for (let step = 0; step < 50; step++) {
        await opacity.press("ArrowLeft");
      }
      await expect(opacity).toHaveAttribute("aria-valuenow", "0.5");
      await tap(colour);
      await expect(popup).toHaveCount(0);
      const bounds = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
      const start = { x: bounds.x + bounds.width * 0.3, y: bounds.y + bounds.height * 0.3 };
      await input.penStroke(
        Array.from({ length: 20 }, (_, i) => ({
          x: start.x + i * 8,
          y: start.y + Math.sin(i) * 0.5,
        })),
      );
      await expect.poll(async () => (await canvasSnapshot()).originalInk.length).toBe(1);
      const raw = await currentSource();
      const [record] = (await canvasSnapshot()).originalInk;
      assert.equal(record.stroke.color, "rgba(17,34,51,0.5)");
      await chooseTool(frame, input, "Lasso");
      await selectStroke();
      await simplify();
      const refitted = await currentSource();
      const refit = recordedDrawing(refitted);
      assert.match(refit, /draw opacity=0\.5/, `The refit loses the ink's opacity: ${refit}`);
      assert.match(refit, /\.\. controls/, `Simplify did not refit the ink as a curve: ${refit}`);
      await selectStroke();
      await tap(restore);
      await expect.poll(currentSource).toBe(raw);
      await simplify();
      await expect
        .poll(currentSource, { message: "Simplify refits the same ink differently" })
        .toBe(refitted);
      await expect.poll(storedSource).toBe(refitted);
      await page.reload();
      await editorReady(page);
      const reopened = await canvasSnapshot();
      assert.equal(reopened.source, refitted);
      assert.deepEqual(
        reopened.originalInk.map(({ stroke }) => stroke),
        [record.stroke],
      );
      await chooseTool(frame, input, "Lasso");
      await selectStroke();
      await tap(restore);
      await expect.poll(currentSource).toBe(raw);
      await simplify();
      await expect.poll(currentSource).toBe(refitted);
    },
  );
});
