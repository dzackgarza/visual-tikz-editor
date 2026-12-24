import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import { editorDebug, editorFrame, pasteCode, type Point, strokePoint, TabletInput } from "./tablet";
import { chooseTool, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  story(
    { viewport: { width: 1024, height: 768 } },
    "Delete removes a pen stroke with its record and keeps the canvas, and Undo returns both",
    async function () {
      const frame = editorFrame(page);
      const input = await TabletInput.attach(page);
      await chooseTool(frame, input, "Pen");
      const box = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
      const wave = (left: number, top: number): Point[] =>
        Array.from({ length: 20 }, (_, i) => ({
          x: box.x + left + i * 12,
          y: box.y + top + 30 * Math.sin(i / 3),
        }));
      const strokes = frame.locator('[data-canvas-viewport="true"] path[data-source-id]');
      await input.penStroke(wave(150, 200));
      await expect(strokes).toHaveCount(1);
      await input.penStroke(wave(500, 450));
      await expect(strokes).toHaveCount(2);
      const drawn = (await editorDebug(page)).source;
      const count = (source: string, text: string) => source.split(text).length - 1;
      await chooseTool(frame, input, "Lasso");
      await input.touch([await strokePoint(page, strokes.first(), 0.5)]);
      await page.keyboard.press("Delete");
      await expect.poll(async () => count((await editorDebug(page)).source, "\\draw")).toBe(1);
      const deleted = (await editorDebug(page)).source;
      for (const part of ["% workbench-ink:", "% workbench-ink-end:", "\\begin{scope}", "\\end{scope}"]) {
        assert.equal(count(deleted, part), 1, `occurrences of ${part} after Delete`);
      }
      await expect(strokes).toHaveCount(1);
      await page.locator(".document-bar").getByRole("button", { name: "Undo", exact: true }).click();
      await expect.poll(async () => (await editorDebug(page)).source).toBe(drawn);
      await expect(strokes).toHaveCount(2);
      const emptied = drawn.replace(/^\\draw [^\n]*\n/m, "");
      assert.equal(count(emptied, "\\draw"), 1);
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      await pasteCode(page, emptied);
      await expect(strokes).toHaveCount(1);
    },
  );

  story(
    { viewport: { width: 1024, height: 768 } },
    "a drag that starts on the ink of a selected pen stroke moves the stroke",
    async function () {
      const frame = editorFrame(page);
      const input = await TabletInput.attach(page);
      await chooseTool(frame, input, "Pen");
      const box = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
      const wave: Point[] = Array.from({ length: 40 }, (_, i) => ({
        x: box.x + 150 + i * 6,
        y: box.y + 250 + 30 * Math.sin(i / 6),
      }));
      const stroke = frame.locator('[data-canvas-viewport="true"] path[data-source-id]');
      await input.penStroke(wave);
      await expect(stroke).toHaveCount(1);
      await chooseTool(frame, input, "Lasso");
      await input.touch([await strokePoint(page, stroke, 0.5)]);
      await expect.poll(async () => (await editorDebug(page)).selection.length).toBe(1);
      const extent = () =>
        stroke.evaluate((path) => {
          const { x, y, width, height } = path.getBoundingClientRect();
          return { x, y, width, height };
        });
      const before = await extent();
      const grip = await strokePoint(page, stroke, 0.25);
      await input.penStroke(
        Array.from({ length: 13 }, (_, i) => ({ x: grip.x + (120 * i) / 12, y: grip.y + (150 * i) / 12 })),
      );
      await expect.poll(async () => (await extent()).y, { message: "the drag changed nothing" }).not.toBe(before.y);
      const after = await extent();
      assert.ok(
        Math.abs(after.width - before.width) < 1 && Math.abs(after.height - before.height) < 1,
        `the extent of the stroke changed from ${before.width} × ${before.height} to ${after.width} × ${after.height}`,
      );
      assert.ok(Math.abs(after.x - before.x - 120) < 40 && Math.abs(after.y - before.y - 150) < 40);
      await expect(frame.getByRole("button", { name: "Edit Points", exact: true })).toBeVisible();
      const point = await strokePoint(page, stroke, 0.25);
      await input.fingerDown({ x: box.x + box.width - 60, y: box.y + box.height - 60 });
      await input.penDown(point);
      for (let i = 1; i <= 12; i++) await input.penMove({ x: point.x, y: point.y + i * 10 });
      await input.penUp({ x: point.x, y: point.y + 120 });
      await input.fingerUp();
      await expect
        .poll(async () => (await extent()).height - after.height, {
          message: "the pen drag under a held finger did not pull one point out of the stroke",
        })
        .toBeGreaterThan(40);
    },
  );
});
