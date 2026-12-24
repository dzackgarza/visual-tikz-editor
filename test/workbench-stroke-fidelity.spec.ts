import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import { canvasSnapshot } from "./canvas-snapshot";
import { geometryTraces } from "../vendor/tikz-editor/fork/test/web/geometry-traces";
import {
  editorDebug,
  editorFrame,
  emptyCanvasGesture,
  stableCenter,
  strokePoint,
  TabletInput,
} from "./tablet";
import {
  author,
  chooseTool,
  context,
  drawingToolbar,
  page,
  recordedDrawing,
  setPenSimplification,
  setSnapRule,
  simplifyStroke,
  story,
  toolbarItem,
  useWorkbench,
  zoomControl,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  this.timeout(240_000);
  useWorkbench();

  story(
    {},
    "keeps a stroke as the pen recorded it, and simplifies and restores it",
    async function () {
      const frame = editorFrame(page);
      const input = await TabletInput.attach(page);
      const cdp = await context.newCDPSession(page);
      const viewport = frame.locator('[data-canvas-viewport="true"]');
      const restore = frame.getByRole("button", { name: "Restore Original Stroke", exact: true });
      const currentSource = async () => (await editorDebug(page)).source;
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      await setSnapRule(frame, input, "Lattice", false);
      await setSnapRule(frame, input, "Objects", false);
      await frame.locator("body").evaluate(() => {
        window.receivedPen = [];
        for (const kind of ["pointerdown", "pointermove", "pointerup"]) {
          window.addEventListener(
            kind,
            (event) => {
              const pointer = event as PointerEvent;
              if (pointer.pointerType !== "pen") {
                return;
              }
              const coalesced = pointer.getCoalescedEvents();
              for (const sample of coalesced.length ? coalesced : [pointer]) {
                window.receivedPen.push({
                  time: sample.timeStamp,
                  pressure: sample.pressure,
                  tiltX: sample.tiltX,
                  tiltY: sample.tiltY,
                });
              }
            },
            true,
          );
        }
      });
      const trace = geometryTraces.find(({ name }) => name === "self-intersection")!;
      await author(String.raw`\begin{tikzpicture}
% corpus authored comment
\end{tikzpicture}`);
      const zoom = zoomControl(frame);
      await input.touch([await stableCenter(zoom)]);
      await input.touch([
        await stableCenter(frame.getByRole("button", { name: "200%", exact: true })),
      ]);
      await input.touch([await stableCenter(zoom)]);
      await expect(frame.getByRole("dialog", { name: "Tool options" })).toHaveCount(0);
      await chooseTool(frame, input, "Lasso");
      await input.touch(await emptyCanvasGesture(frame, [{ x: 0, y: 0 }]));
      await expect.poll(async () => (await editorDebug(page)).selection).toEqual([]);
      await chooseTool(frame, input, "Pen");
      await expect(toolbarItem(frame, "Pen")).toHaveAttribute("aria-pressed", "true");
      await setPenSimplification(frame, input, "0");
      const pixelsPerPoint = await viewport.evaluate(
        (element) => element.querySelector<SVGSVGElement>("svg[viewBox]")!.getScreenCTM()!.a,
      );
      const box = (await viewport.boundingBox())!;
      const free = { x: box.x, y: box.y, width: box.width, height: (await drawingToolbar(frame).boundingBox())!.y - box.y };
      const xs = trace.points.map(([x]) => x),
        ys = trace.points.map(([, y]) => y);
      const middle = {
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        y: (Math.min(...ys) + Math.max(...ys)) / 2,
      };
      const screen = trace.points.map(([x, y]) => ({
        x: free.x + free.width / 2 + (x - middle.x) * pixelsPerPoint,
        y: free.y + free.height / 2 - (y - middle.y) * pixelsPerPoint,
      }));
      assert.ok(
        pixelsPerPoint >= 1.5 &&
          screen.every(
            ({ x, y }) =>
              x > free.x && x < free.x + free.width && y > free.y && y < free.y + free.height,
          ),
        `${trace.name} at ${pixelsPerPoint} px/pt does not fit the free canvas ${JSON.stringify(free)}`,
      );
      await frame.locator("body").evaluate(() => {
        window.receivedPen.length = 0;
      });
      for (const [index, point] of screen.entries()) {
        await cdp.send("Input.dispatchMouseEvent", {
          type: index === 0 ? "mousePressed" : "mouseMoved",
          ...point,
          button: "left",
          buttons: 1,
          clickCount: index === 0 ? 1 : 0,
          pointerType: "pen",
          force: 0.4 + 0.1 * Math.sin(index),
          tiltX: 12,
          tiltY: -8,
        });
      }
      await cdp.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        ...screen.at(-1)!,
        button: "left",
        buttons: 0,
        clickCount: 1,
        pointerType: "pen",
      });
      await expect.poll(currentSource).toMatch(/workbench-ink-end:/);
      const drawn = await currentSource();
      const ink = (await canvasSnapshot()).originalInk;
      assert.equal(ink.length, 1, trace.name);
      const stroke = ink[0].stroke;
      assert.deepEqual(
        stroke.samples.map(({ time, pressure, tiltX, tiltY }) => ({ time, pressure, tiltX, tiltY })),
        await frame.locator("body").evaluate(() => window.receivedPen),
        trace.name,
      );
      const [first] = stroke.samples;
      for (const [index, [x, y]] of trace.points.entries()) {
        const sample = stroke.samples[index];
        assert.ok(
          Math.abs(sample.x - first.x - (x - trace.points[0][0])) < 0.5 &&
            Math.abs(sample.y - first.y - (y - trace.points[0][1])) < 0.5,
          `${trace.name}: sample ${index} at (${sample.x}, ${sample.y}) is off the trace`,
        );
      }
      const drawing = recordedDrawing(drawn);
      assert.deepEqual(
        [...drawing.matchAll(/\(([-\d.e]+)pt,([-\d.e]+)pt\)/g)].map(([, x, y]) => [
          Number(x),
          Number(y),
        ]),
        stroke.samples.map(({ x, y }) => [x, y]),
        `${trace.name} is drawn as ${drawing}`,
      );
      assert.doesNotMatch(drawing, / controls /, trace.name);
      await setPenSimplification(frame, input, "0.25");
      const curve = frame.locator(`svg [data-source-id="${ink[0].sourceIds[0]}"]`).first();
      await simplifyStroke(frame, input, curve);
      const accepted = await canvasSnapshot();
      assert.equal(accepted.originalInk.length, 1, trace.name);
      const refit = recordedDrawing(accepted.source);
      const segments = refit.match(/ controls /g)?.length ?? 0;
      assert.ok(
        segments > 0 && segments < stroke.samples.length - 1,
        `${stroke.samples.length} samples were simplified to ${refit}`,
      );
      await chooseTool(frame, input, "Lasso");
      const simplified = frame
        .locator(`svg [data-source-id="${accepted.originalInk[0].sourceIds[0]}"]`)
        .first();
      await input.touch([await strokePoint(page, simplified, 0.3)]);
      const whole = frame.getByRole("button", { name: "Done", exact: true });
      if (await whole.isVisible()) {
        await input.touch([await stableCenter(whole)]);
      }
      await input.touch([await stableCenter(restore)]);
      await expect.poll(currentSource, { message: trace.name }).toBe(drawn);
    },
  );
});
