import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  pasteCode,
  TabletInput,
} from "./tablet";
import { chooseShape, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `reads a drawn line's end as the coordinates the source gets, with no unit word, in a scaled and an unscaled figure in ${tablet.name}`,
      async function () {
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const drawLine = async (options: string, from: [number, number], to: [number, number]) => {
          await editorReady(page);
          await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
          await pasteCode(page, String.raw`\begin{tikzpicture}${options}
          \draw (0,0) -- (5,0);
          \draw (0,0) -- (0,5);
          \end{tikzpicture}`);
          await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
          await expect(frame.locator('svg [data-source-id="path:1"]').first()).toBeAttached();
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
          const [[origin, xFive], [, yFive]] = [await ends("path:0"), await ends("path:1")];
          const at = ([x, y]: [number, number]) => ({
            x: frameBox.x + origin.x + ((xFive.x - origin.x) * x) / 5 + ((yFive.x - origin.x) * y) / 5,
            y: frameBox.y + origin.y + ((xFive.y - origin.y) * x) / 5 + ((yFive.y - origin.y) * y) / 5,
          });
          await chooseShape(frame, input, "Line");
          const [start, end] = [at(from), at(to)];
          await input.penDown(start);
          for (let i = 1; i <= 10; i++) {
            await input.penMove({
              x: start.x + ((end.x - start.x) * i) / 10,
              y: start.y + ((end.y - start.y) * i) / 10,
            });
          }
          const tooltip = frame.getByTestId("canvas-drag-tooltip");
          await expect(tooltip).toBeVisible();
          const rows = await tooltip
            .getByTestId("canvas-drag-tooltip-row")
            .evaluateAll((elements) => elements.map((row) => row.textContent ?? ""));
          await input.penUp(end);
          const draws = (await editorDebug(page)).source
            .split("\n")
            .filter((line) => line.trim().startsWith("\\draw"));
          return { rows, line: draws[draws.length - 1] };
        };
        const scaled = await drawLine("[x=2cm,y=2cm]", [3, 2], [1, 1]);
        assert.match(scaled.line, /-- \(1,\s*1\)/, `The line does not end at (1,1): ${scaled.line}`);
        assert.deepEqual(scaled.rows, ["X:1", "Y:1"], "The readout does not show the end's coordinates");
        const plain = await drawLine("", [1, 1], [4, 3]);
        const written = /-- \((-?[\d.]+),\s*(-?[\d.]+)\)/.exec(plain.line);
        assert.ok(written, `The line has no end coordinate: ${plain.line}`);
        assert.deepEqual(plain.rows, [`X:${written[1]}`, `Y:${written[2]}`], "The readout differs from the source");
        for (const row of [...scaled.rows, ...plain.rows]) {
          assert.doesNotMatch(row, /units|cm|pt|px/, `The readout names a unit for a figure coordinate: ${row}`);
        }
      },
    );

    story(
      { viewport: tablet },
      `reads a drawn rectangle's size in figure coordinates when the figure scales its lattice in ${tablet.name}`,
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
        const [[origin, xFive], [, yFive]] = [await ends("path:0"), await ends("path:1")];
        const at = (x: number, y: number) => ({
          x:
            frameBox.x + origin.x + ((xFive.x - origin.x) * x) / 5 + ((yFive.x - origin.x) * y) / 5,
          y:
            frameBox.y + origin.y + ((xFive.y - origin.y) * x) / 5 + ((yFive.y - origin.y) * y) / 5,
        });
        await chooseShape(frame, input, "Rectangle");
        const [from, to] = [at(1, 1), at(3, 2)];
        await input.penDown(from);
        for (let i = 1; i <= 10; i++) {
          await input.penMove({
            x: from.x + ((to.x - from.x) * i) / 10,
            y: from.y + ((to.y - from.y) * i) / 10,
          });
        }
        const tooltip = frame.getByTestId("canvas-drag-tooltip");
        await expect(tooltip).toBeVisible();
        const rows = await tooltip
          .getByTestId("canvas-drag-tooltip-row")
          .evaluateAll((elements) => elements.map((row) => row.textContent ?? ""));
        await input.penUp(to);
        assert.deepEqual(rows, ["Width:2", "Height:1"], "The drag readout does not state the size");
      },
    );
  }
});
