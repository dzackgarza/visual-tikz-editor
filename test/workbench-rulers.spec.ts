import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorFrame,
  editorReady,
  fitDiagram,
  pasteCode,
  stableCenter,
  TabletInput,
} from "./tablet";
import { page, story, useWorkbench, zoomControl } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `labels both rulers in whole centimetres at Inkscape's step and subdivision for every zoom, under the tooltip "cm", in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}[x=2cm,y=2cm]
        \draw (0,0) -- (5,0);
        \draw (0,0) -- (0,5);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:1"]').first()).toBeAttached();
        const input = await TabletInput.attach(page);
        const axes = () =>
          Promise.all(
            ["path:0", "path:1"].map((id) =>
              frame
                .locator(`svg [data-source-id="${id}"]`)
                .first()
                .evaluate((path: SVGGeometryElement) => {
                  const m = path.getScreenCTM()!;
                  const [start, end] = [0, path.getTotalLength()].map((length) => {
                    const p = path.getPointAtLength(length);
                    return { x: p.x * m.a + p.y * m.c + m.e, y: p.x * m.b + p.y * m.d + m.f };
                  });
                  return { origin: start, perCm: { x: (end.x - start.x) / 10, y: (end.y - start.y) / 10 } };
                }),
            ),
          );
        const ruler = (testId: string, axis: "x" | "y") =>
          frame.getByTestId(testId).evaluate((svg: SVGSVGElement, along) => {
            const box = svg.getBoundingClientRect();
            const label = svg.querySelector("text");
            return {
              lengthPx: along === "x" ? box.width : box.height,
              fontPx: label ? parseFloat(getComputedStyle(label).fontSize) : NaN,
              ticks: [...svg.querySelectorAll(":scope > g")].map((group) => {
                const m = (group as SVGGElement).getScreenCTM()!;
                return { position: along === "x" ? m.e : m.f, label: group.querySelector("text")?.textContent ?? null };
              }),
            };
          }, axis);
        const inkscapeStep = (lengthPx: number, perCm: number, fontPx: number) => {
          const metric = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];
          const digits = String(Math.ceil(lengthPx / perCm)).length + 1;
          const minimum = digits * Math.trunc(fontPx * 0.75) * 2;
          const step = metric.find((entry) => entry * perCm > minimum) ?? metric[metric.length - 1];
          const divide = [100, 50, 10, 5, 1].find((entry) => step * perCm >= 5 * entry)!;
          return { step, divide };
        };
        const ruleBroken = (
          axis: "x" | "y",
          origin: { x: number; y: number },
          perCm: number,
          { lengthPx, fontPx, ticks }: { lengthPx: number; fontPx: number; ticks: { position: number; label: string | null }[] },
        ) => {
          const labelled = ticks.filter((tick) => tick.label !== null);
          if (labelled.length === 0) return "no label";
          const { step, divide } = inkscapeStep(lengthPx, Math.abs(perCm), fontPx);
          const context = JSON.stringify({ step, divide, lengthPx, perCm, fontPx });
          for (const tick of labelled) {
            const value = Number(tick.label);
            if (!Number.isInteger(value)) return `label ${tick.label} is not whole centimetres`;
            if (Math.abs(tick.position - (origin[axis] + value * perCm)) > 2) return `label ${value} is not at its centimetre (${context})`;
            if (value % step !== 0) return `label ${value} is not a multiple of Inkscape's step (${context})`;
          }
          const stepPx = Math.abs(perCm * step);
          const spacing = stepPx / divide;
          const unlabelled = ticks.find((tick) => {
            const offset = (tick.position - origin[axis]) / stepPx;
            return tick.label === null && Math.abs(offset - Math.round(offset)) * stepPx < spacing / 2;
          });
          if (unlabelled) return `the tick at ${unlabelled.position} px is on Inkscape's step but has no label (${context})`;
          const positions = ticks.map((tick) => tick.position).sort((a, b) => a - b);
          const uneven = positions.slice(1).find((position, index) => Math.abs(position - positions[index] - spacing) > 0.5);
          if (uneven !== undefined) return `ticks are not ${spacing.toFixed(2)} px apart, Inkscape's subdivision (${context}): ${positions}`;
          return null;
        };
        const zoom = zoomControl(frame);
        const levels =["10%", "20%", "100%", "1000%", "Fit diagram"];
        for (const level of levels) {
          await input.touch([await stableCenter(zoom)]);
          await input.touch([await stableCenter(frame.getByRole("button", { name: level, exact: true }))]);
          await input.touch([await stableCenter(zoom)]);
          await expect
            .poll(async () => {
              const [[x, y], top, left] = await Promise.all([
                axes(),
                ruler("canvas-top-ruler", "x"),
                ruler("canvas-left-ruler", "y"),
              ]);
              const broken =
                ruleBroken("x", x.origin, x.perCm.x, top) ?? ruleBroken("y", y.origin, y.perCm.y, left);
              return broken === null ? "readable" : `${level}: ${broken}`;
            })
            .toBe("readable");
        }
        for (const testId of ["canvas-top-ruler", "canvas-left-ruler"]) {
          await expect(frame.getByTitle("cm", { exact: true }).getByTestId(testId)).toHaveCount(1);
        }
        const corner = frame.locator('[class*="rulerCorner"]');
        await expect(corner).toHaveText("");
        await expect(corner).not.toHaveAttribute("title");
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `labels the rulers in centimetres when the figure scales its lattice in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}[x=2cm,y=2cm]
        \draw (0,0) -- (10,0);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const axis = frame.locator('svg [data-source-id="path:0"]').first();
        await expect(axis).toBeAttached();
        await fitDiagram(frame, await TabletInput.attach(page));
        const centimetre = () =>
          axis.evaluate((path: SVGGeometryElement) => {
            const m = path.getScreenCTM()!;
            const start = path.getPointAtLength(0);
            const end = path.getPointAtLength(path.getTotalLength());
            const origin = start.x * m.a + start.y * m.c + m.e;
            return { origin, unit: (end.x * m.a + end.y * m.c + m.e - origin) / 20 };
          });
        const labels = () =>
          frame
            .getByTestId("canvas-top-ruler")
            .locator("text")
            .evaluateAll((texts) =>
              texts.map((text) => ({
                label: Number(text.textContent),
                x: text.parentElement!.getBoundingClientRect().left,
              })),
            );
        await expect
          .poll(async () => {
            const [{ origin, unit }, entries] = await Promise.all([centimetre(), labels()]);
            const misplaced = entries.filter(
              (entry) => Math.abs(entry.x - (origin + entry.label * unit)) > 2,
            );
            return entries.length >= 3 && misplaced.length === 0
              ? "aligned"
              : JSON.stringify({ entries, origin, unit, misplaced });
          })
          .toBe("aligned");
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `creates, hides, and deletes a ruler guide by finger from one Ruler guides control in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
        \draw (0,0) -- (10,0);
        \draw (0,0) -- (0,10);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:1"]').first()).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const frameBox = (await page.locator('iframe[title="TikZ visual editor"]').boundingBox())!;
        const ends = async (id: string) =>
          frame
            .locator(`svg [data-source-id="${id}"]`)
            .first()
            .evaluate((path: SVGGeometryElement) => {
              const m = path.getScreenCTM()!;
              return [0, path.getTotalLength()].map((length) => {
                const p = path.getPointAtLength(length);
                return { x: p.x * m.a + p.y * m.c + m.e, y: p.x * m.b + p.y * m.d + m.f };
              });
            });
        const [[origin, xTen], [, yTen]] = [await ends("path:0"), await ends("path:1")];
        const at = (x: number, y: number) => ({
          x:
            frameBox.x + origin.x + ((xTen.x - origin.x) * x) / 10 + ((yTen.x - origin.x) * y) / 10,
          y:
            frameBox.y + origin.y + ((xTen.y - origin.y) * x) / 10 + ((yTen.y - origin.y) * y) / 10,
        });
        const ruler = (await frame.getByTestId("canvas-top-ruler").boundingBox())!;
        const guides = frame.locator('[class*="guideOverlay"] line');
        const guideAtThree = async () =>
          (
            await guides.evaluateAll((lines) => lines.map((line) => line.getBoundingClientRect().y))
          ).some((y) => Math.abs(frameBox.y + y - at(3, 3).y) < 4);
        const from = { x: at(3, 3).x, y: ruler.y + ruler.height / 2 };
        const to = at(3, 3);
        await input.touch(
          Array.from({ length: 13 }, (_, i) => ({
            x: from.x,
            y: from.y + ((to.y - from.y) * i) / 12,
          })),
        );
        await expect
          .poll(guideAtThree, { message: "No guide at y = 3 after a finger drag from the ruler" })
          .toBe(true);
        const zoom = frame.getByRole("button", { name: "Zoom and display", exact: true });
        await input.touch([await stableCenter(zoom)]);
        const control = frame.getByRole("button", { name: "Ruler guides", exact: true });
        await expect(control).toHaveAttribute("aria-pressed", "true");
        await input.touch([await stableCenter(control)]);
        await expect.poll(guideAtThree).toBe(false);
        await input.touch([await stableCenter(control)]);
        await expect.poll(guideAtThree).toBe(true);
        await input.touch([await stableCenter(zoom)]);
        await input.touch(
          Array.from({ length: 13 }, (_, i) => ({
            x: to.x + 40,
            y: to.y + ((from.y - to.y) * i) / 12,
          })),
        );
        await expect
          .poll(guideAtThree, { message: "The guide survives being dragged onto its ruler" })
          .toBe(false);
      },
    );
  }
});
