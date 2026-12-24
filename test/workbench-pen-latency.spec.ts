import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import { BEHAVIOUR_VIEWPORTS, editorDebug, editorFrame, editorReady, TabletInput } from "./tablet";
import { canvasFreeArea, chooseTool, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `the ink of a pen stroke stays on the canvas after the pen lifts, and the thirtieth stroke is written as fast as the first, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const source = async () => (await editorDebug(page)).source;
        const area = await canvasFreeArea(frame);
        await chooseTool(frame, input, "Pen");
        await frame.locator("body").evaluate(`(() => {
          window.inkStates = [];
          window.liftTimes = [];
          let last = "";
          const frameOfCanvas = () => {
            const state = JSON.stringify({
              mark: document.querySelector('[data-tool-preview="freehand"]') !== null,
              strokes: new Set([...document.querySelectorAll('svg [data-source-id^="path:"]')].map((path) => path.getAttribute("data-source-id"))).size,
            });
            if (state !== last) { window.inkStates.push(JSON.parse(state)); last = state; }
            requestAnimationFrame(frameOfCanvas);
          };
          requestAnimationFrame(frameOfCanvas);
          window.addEventListener("pointerup", (event) => {
            if (event.pointerType !== "pen") return;
            const lifted = performance.now();
            requestAnimationFrame(() => window.liftTimes.push(performance.now() - lifted));
          }, true);
        })()`);
        const drawn = () =>
          frame.locator("body").evaluate(
            () => new Set([...document.querySelectorAll('svg [data-source-id^="path:"]')].map((path) => path.getAttribute("data-source-id"))).size,
          );
        const STROKES = 30, SAMPLES = 16, COLUMNS = 3, ROWS = STROKES / COLUMNS;
        const width = area.right - area.left, height = area.bottom - area.top;
        for (let stroke = 0; stroke < STROKES; stroke += 1) {
          const left = area.left + width * (0.06 + (0.3 * (stroke % COLUMNS))), top = area.top + height * (0.08 + (0.84 * Math.floor(stroke / COLUMNS)) / ROWS);
          await input.penStroke(
            Array.from({ length: SAMPLES }, (_, i) => ({ x: left + (i * width * 0.22) / (SAMPLES - 1), y: top + Math.sin(i) * height * 0.012 })),
          );
          await expect.poll(drawn, { message: `The canvas did not draw stroke ${stroke + 1}` }).toBe(stroke + 1);
        }
        const { states, lifts } = await frame
          .locator("body")
          .evaluate(() => ({ states: window.inkStates, lifts: window.liftTimes }));
        const gaps = states.filter((state, index) => index > 0 && !state.mark && states[index - 1].mark && state.strokes === states[index - 1].strokes);
        assert.deepEqual(gaps, [], `The ink left the canvas after a lift: ${JSON.stringify(states)}`);
        assert.equal(lifts.length, STROKES, "A lift of the pen was not timed");
        const median = (times: number[]) => [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)];
        const first = median(lifts.slice(0, 5)), last = median(lifts.slice(-5));
        assert.ok(
          last <= 3 * first + 50,
          `The lift of the pen takes ${Math.round(last)} ms after ${STROKES} strokes and ${Math.round(first)} ms at the start: ${lifts.map(Math.round).join(", ")}`,
        );
        const perSample = (await source()).length / (STROKES * SAMPLES);
        assert.ok(perSample <= 200, `A sample takes ${Math.round(perSample)} bytes of the source`);
      },
    );
  }
});
