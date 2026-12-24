import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  pasteCode,
  stableCenter,
  TabletInput,
} from "./tablet";
import {
  chooseShape,
  documentHistory,
  page,
  setSnapRule,
  snapToggle,
  story,
  useWorkbench,
  zoomControl,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `lands drawn points on the lattice by default, under a lock toggle on the rail, in ${tablet.name}`,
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
        const drawLine = async () => {
          const [[origin, xTen], [, yTen]] = [await ends("path:0"), await ends("path:1")];
          const at = (x: number, y: number) => ({
            x:
              frameBox.x +
              origin.x +
              ((xTen.x - origin.x) * x) / 10 +
              ((yTen.x - origin.x) * y) / 10,
            y:
              frameBox.y +
              origin.y +
              ((xTen.y - origin.y) * x) / 10 +
              ((yTen.y - origin.y) * y) / 10,
          });
          await chooseShape(frame, input, "Line");
          const [from, to] = [at(3.5, 2.5), at(6.5, 4.5)];
          await input.penStroke([from, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, to]);
          await expect
            .poll(async () => ((await editorDebug(page)).source.match(/\\draw/g) ?? []).length)
            .toBeGreaterThan(2);
          const lines = (await editorDebug(page)).source
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line.startsWith("\\draw"));
          const added = lines[lines.length - 1];
          await input.touch([
            await stableCenter(documentHistory("Undo")),
          ]);
          await expect
            .poll(async () => ((await editorDebug(page)).source.match(/\\draw/g) ?? []).length)
            .toBe(2);
          return [...added.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
        };
        const locked = await drawLine();
        assert.ok(
          locked.length >= 4 && locked.every(Number.isInteger),
          `A line drawn with default settings leaves the lattice: ${locked}`,
        );
        await setSnapRule(frame, input, "Lattice", false);
        const zoom = zoomControl(frame);
        await input.touch([await stableCenter(zoom)]);
        await input.touch([
          await stableCenter(frame.getByRole("button", { name: "10%", exact: true })),
        ]);
        await input.touch([await stableCenter(zoom)]);
        await expect(zoom).toHaveText("10%");
        const free = await drawLine();
        assert.ok(
          free.some((value) => !Number.isInteger(value)),
          `With the lock off the line still lands on the lattice: ${free}`,
        );
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `commits the locked curve its preview shows, with lattice control points, in ${tablet.name}`,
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
        await expect(snapToggle(frame)).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        await chooseShape(frame, input, "Curve");
        assert.equal((await editorDebug(page)).tool, "addBezier");
        await input.penStroke([at(2, 1), at(5, 1), at(8, 1)]);
        await input.penDown(at(5, 1));
        await input.penMove(at(5.1, 1.6));
        await input.penMove(at(5.1, 2.1));
        const preview = frame.getByTestId("canvas-tool-preview-bezier");
        await expect(preview).toBeAttached();
        const numbers = (d: string) =>
          [...d.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
        const previewed = numbers((await preview.getAttribute("d"))!);
        await input.penUp(at(5.1, 2.1));
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/\.\. controls/);
        const curve = (await editorDebug(page)).source
          .split("\n")
          .map((line) => line.trim())
          .find((line) => line.includes(".. controls"))!;
        assert.ok(
          numbers(curve).every(Number.isInteger),
          `A locked curve has off-lattice points: ${curve}`,
        );
        const committed = numbers(
          (await frame.locator('svg [data-source-id="path:2"]').first().getAttribute("d"))!,
        );
        assert.equal(
          committed.length,
          previewed.length,
          `preview ${previewed} vs committed ${committed}`,
        );
        assert.ok(
          committed.every((value, index) => Math.abs(value - previewed[index]) < 0.05),
          `The preview showed ${previewed}; the editor committed ${committed}`,
        );
      },
    );
  }
});
