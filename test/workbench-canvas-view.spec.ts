import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  type Point,
  settledCenter,
  stableCenter,
  strokePoint,
  TABLET_VIEWPORTS,
  TabletInput,
} from "./tablet";
import {
  canvasFreeArea,
  chooseTool,
  drawingToolbar,
  figurePoint,
  page,
  shownTransform,
  story,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `reaches zoom and canvas aids by touch in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        await expect(frame.locator('[data-canvas-viewport="true"]')).toBeVisible();
        const input = await TabletInput.attach(page);
        const tap = async (locator: ReturnType<typeof frame.getByRole>) => {
          await expect(locator).toBeInViewport({ ratio: 1 });
          const box = (await locator.boundingBox())!;
          await input.touch([{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]);
        };
        const before = await editorDebug(page);
        await tap(frame.getByRole("button", { name: "Zoom and display", exact: true }));
        await tap(frame.getByRole("button", { name: "Rulers", exact: true }));
        await tap(frame.getByRole("button", { name: "200%", exact: true }));
        const after = await editorDebug(page);
        assert.equal(after.canvasAids.rulers, !before.canvasAids.rulers);
        assert.notEqual(after.viewport.scale, before.viewport.scale);
        await expect(frame.getByRole("button", { name: "200%", exact: true })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
      },
    );
  }

  for (const tablet of TABLET_VIEWPORTS) {
    story(
      { viewport: tablet },
      `an empty figure starts at 100 % with the origin centred, and 100 % is a preset, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const zoom = frame.getByRole("button", { name: "Zoom and display", exact: true });
        await expect(zoom).toHaveText("100%");
        const readout = (await zoom.innerText()).trim();
        await settledCenter(frame.locator("text", { hasText: "(0,0)" }).first());
        const area = await canvasFreeArea(frame);
        const origin = await figurePoint(frame, 0, 0);
        assert.ok(
          Math.abs(origin.x - (area.left + area.right) / 2) <= 2 &&
            Math.abs(origin.y - (area.top + area.bottom) / 2) <= 2,
          `The origin ${JSON.stringify(origin)} is not centred in ${JSON.stringify(area)}`,
        );
        const input = await TabletInput.attach(page);
        await input.touch([await stableCenter(zoom)]);
        await input.touch([
          await stableCenter(frame.getByRole("button", { name: "50%", exact: true })),
        ]);
        await expect(zoom).toHaveText("50%");
        const presets = await frame.getByRole("button", { name: /^\d+%$/ }).allInnerTexts();
        assert.ok(
          presets.includes(readout),
          `startup zoom ${readout} is not among the presets ${presets}`,
        );
        await input.touch([
          await stableCenter(frame.getByRole("button", { name: readout, exact: true })),
        ]);
        await expect(zoom).toHaveText(readout);
        await input.touch([await stableCenter(zoom)]);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      {
        viewport: tablet,
        document: String.raw`\begin{tikzpicture}\draw (0,0) circle (1);\draw (3,0) circle (1);\end{tikzpicture}`,
      },
      `a touchpad pinch that the desktop shell reports zooms the figure by its ratio, about its place, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const pinch = (detail: { ratio: number; x: number; y: number }) =>
          page.evaluate((step) => {
            window.dispatchEvent(new CustomEvent("touchpad-pinch", { detail: step }));
          }, detail);
        const scale = async () => Number((await shownTransform(frame)).scale);
        const circle = async () => {
          const box = (await frame.locator("svg [data-source-id]").first().boundingBox())!;
          return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width };
        };
        await settledCenter(frame.locator("svg [data-source-id]").first());
        const opened = { scale: await scale(), circle: await circle() };

        for (const ratio of [1.25, 1.2, 4 / 3]) {
          await pinch({ ratio, x: opened.circle.x, y: opened.circle.y });
        }
        await expect
          .poll(async () => (await scale()) / opened.scale, { message: "The pinch did not zoom the figure to twice its size" })
          .toBeCloseTo(2, 5);
        const zoomed = await circle();
        assert.ok(
          Math.abs(zoomed.width / opened.circle.width - 2) < 0.02,
          `The circle is ${zoomed.width} px wide after the pinch, from ${opened.circle.width} px`,
        );
        assert.ok(
          Math.hypot(zoomed.x - opened.circle.x, zoomed.y - opened.circle.y) <= 1,
          `The place under the pinch moved: ${JSON.stringify({ opened: opened.circle, zoomed })}`,
        );

        const bar = (await page.locator(".document-bar").boundingBox())!;
        await pinch({ ratio: 2, x: bar.x + bar.width / 2, y: bar.y + bar.height / 2 });
        await pinch({ ratio: 0.5, x: zoomed.x, y: zoomed.y });
        await expect
          .poll(async () => (await scale()) / opened.scale, { message: "The pinch did not zoom the figure back" })
          .toBeCloseTo(1, 5);
        assert.equal(await page.evaluate(() => window.visualViewport!.scale), 1);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `a zoom step with a pen stroke selected takes no longer than with nothing selected, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const source = async () => (await editorDebug(page)).source;
        const selection = async () => (await editorDebug(page)).selection.length;
        const area = await canvasFreeArea(frame);
        const point = (fx: number, fy: number) => ({
          x: area.left + (area.right - area.left) * fx,
          y: area.top + (area.bottom - area.top) * fy,
        });
        await chooseTool(frame, input, "Pen");
        for (let stroke = 0; stroke < 8; stroke += 1) {
          const before = await source();
          await input.penStroke(
            Array.from({ length: 16 }, (_, i) => point(0.2 + (i * 0.6) / 15, 0.2 + stroke * 0.07 + Math.sin(i) * 0.01)),
          );
          await expect.poll(source, { message: "A pen stroke changed nothing" }).not.toBe(before);
        }
        const zoomStep = () =>
          frame.locator('[data-canvas-viewport="true"]').evaluate(async (viewport) => {
            const box = viewport.getBoundingClientRect();
            const times: number[] = [];
            for (let step = 0; step < 5; step += 1) {
              const before = document.querySelector<HTMLElement>("[data-canvas-scale]")!.dataset.canvasScale;
              const started = performance.now();
              viewport.dispatchEvent(
                new WheelEvent("wheel", {
                  deltaY: step % 2 === 0 ? -60 : 60,
                  ctrlKey: true,
                  bubbles: true,
                  cancelable: true,
                  clientX: box.left + box.width / 2,
                  clientY: box.top + box.height / 2,
                }),
              );
              while (document.querySelector<HTMLElement>("[data-canvas-scale]")!.dataset.canvasScale === before) {
                await new Promise((resolve) => setTimeout(resolve, 4));
              }
              await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
              times.push(performance.now() - started);
            }
            return times.sort((left, right) => left - right)[2];
          });

        await chooseTool(frame, input, "Lasso");
        await input.penStroke([await strokePoint(page, frame.locator("svg [data-source-id]").last(), 0.5)]);
        await expect.poll(selection, { message: "The pen tap did not select the stroke" }).toBe(1);
        const selected = await zoomStep();
        await input.penStroke([point(0.9, 0.92)]);
        await expect.poll(selection, { message: "The pen tap on the empty canvas kept the selection" }).toBe(0);
        const unselected = await zoomStep();
        assert.ok(
          selected <= 3 * unselected + 50,
          `A zoom step takes ${Math.round(selected)} ms with a stroke selected and ${Math.round(unselected)} ms with nothing selected`,
        );
      },
    );
  }

  for (const tablet of TABLET_VIEWPORTS) {
    story(
      { viewport: tablet },
      `starts with the origin visible and clear of the rail, before and after the code pane opens, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const origin = frame.locator("text", { hasText: "(0,0)" }).first();
        const rail = drawingToolbar(frame);
        for (const moment of ["at startup", "after the code pane opens"]) {
          if (moment !== "at startup") {
            await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
            await expect(page.locator(".cm-content")).toBeVisible();
          }
          const [label, railBox] = [await settledCenter(origin), (await rail.boundingBox())!];
          const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
          assert.ok(
            label.x > viewport.x &&
              label.x < viewport.x + viewport.width &&
              label.y > viewport.y &&
              label.y < viewport.y + viewport.height,
            `origin ${moment} is off the canvas`,
          );
          const underRail =
            label.x >= railBox.x &&
            label.x <= railBox.x + railBox.width &&
            label.y >= railBox.y &&
            label.y <= railBox.y + railBox.height;
          assert.ok(!underRail, `origin ${moment} is under the rail`);
        }
      },
    );
  }

  story(
    { viewport: { width: 1024, height: 768 } },
    "keeps an earlier pen stroke in view when a second stroke is drawn at the smallest zoom",
    async function () {
      const frame = editorFrame(page);
      const input = await TabletInput.attach(page);
      await chooseTool(frame, input, "Pen");
      const box = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
      const stage = frame.locator("[data-canvas-scale]");
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.keyboard.down("Control");
      let scale = await stage.getAttribute("data-canvas-scale");
      for (;;) {
        await page.mouse.wheel(0, 240);
        await editorReady(page);
        const next = await stage.getAttribute("data-canvas-scale");
        if (next === scale) break;
        scale = next;
      }
      await page.keyboard.up("Control");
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
      assert.equal((await editorDebug(page)).source.match(/% workbench-ink-end:/g)?.length, 2);
      const paintedWidths = await strokes.evaluateAll((paths) =>
        paths.map((path) => {
          const matrix = (path as SVGGraphicsElement).getScreenCTM()!;
          return parseFloat(getComputedStyle(path).strokeWidth) * Math.hypot(matrix.a, matrix.b);
        }),
      );
      for (const width of paintedWidths) {
        assert.ok(width >= 0.99, `a stroke is painted ${width} px wide`);
      }
    },
  );
});
