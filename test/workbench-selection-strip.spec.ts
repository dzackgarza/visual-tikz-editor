import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  editorDebug,
  editorFrame,
  editorReady,
  emptyCanvasGesture,
  fitDiagram,
  pasteCode,
  stableCenter,
  storyScreenshot,
  strokePoint,
  TABLET_VIEWPORTS,
  TabletInput,
} from "./tablet";
import { chooseTool, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of TABLET_VIEWPORTS) {
    story(
      { viewport: tablet },
      `keeps the selection strip off a neighbouring line when no place holds all its actions in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const authored = String.raw`\begin{tikzpicture}
\draw (2,-4) -- (12,14);
\draw (8,-6) circle (3cm);
\end{tikzpicture}`;
        await pasteCode(page, authored);
        const frame = editorFrame(page);
        await expect(frame.locator("[data-source-id]")).toHaveCount(2);
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        const circle = frame.locator("circle[data-source-id]").first();
        const line = frame.locator("path[data-source-id]").first();
        const circleId = await circle.getAttribute("data-source-id");
        const lineId = await line.getAttribute("data-source-id");
        await input.touch([await strokePoint(page, circle, 0.5)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual([circleId]);
        await editorReady(page);
        const strip = frame.getByRole("toolbar", { name: "Selection", exact: true });
        const stripBox = (await strip.boundingBox())!;
        const covered = [];
        for (const fraction of [0.1, 0.25, 0.4, 0.55, 0.7, 0.85]) {
          const point = await strokePoint(page, line, fraction);
          if (
            point.x >= stripBox.x &&
            point.x <= stripBox.x + stripBox.width &&
            point.y >= stripBox.y &&
            point.y <= stripBox.y + stripBox.height
          ) {
            covered.push(fraction);
          }
        }
        await page.screenshot({
          path: `test-results/workbench/selection-strip-beside-neighbour-${tablet.name}.png`,
        });
        assert.deepEqual(covered, [], "The selection strip covers these fractions of the line");
        const lock = strip.getByRole("button", { name: "Lock", exact: true });
        await expect(lock).toBeInViewport({ ratio: 1 });
        await input.touch([await stableCenter(lock)]);
        await expect(lock).toHaveAttribute("aria-pressed", "true");
        await input.touch([await stableCenter(lock)]);
        await expect(lock).toHaveAttribute("aria-pressed", "false");
        await input.penStroke([
          await strokePoint(page, line, 0.25),
          await strokePoint(page, line, 0.25),
        ]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual([lineId]);
        assert.equal((await editorDebug(page)).source, authored);
      },
    );
  }

  for (const tablet of TABLET_VIEWPORTS) {
    story(
      { viewport: tablet },
      `places a selected curve's control off the curve and clear of the rail in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}\draw (-6,-3) .. controls (-2,4) and (2,-4) .. (6,3);\end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const curve = frame.locator("[data-source-id]").first();
        await expect(curve).toBeVisible();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        const intersects = (
          a: { x: number; y: number; width: number; height: number },
          b: typeof a,
        ) =>
          Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) &&
          Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y);
        for (const contact of ["touch", "pen"] as const) {
          const frameBox = (await page
            .locator('iframe[title="TikZ visual editor"]')
            .boundingBox())!;
          const stroke = (
            await curve.evaluate((path: SVGGeometryElement) =>
              Array.from({ length: 101 }, (_, index) => {
                const at = path.getPointAtLength((path.getTotalLength() * index) / 100);
                const matrix = path.getScreenCTM()!;
                return {
                  x: at.x * matrix.a + at.y * matrix.c + matrix.e,
                  y: at.x * matrix.b + at.y * matrix.d + matrix.f,
                };
              }),
            )
          ).map((point) => ({ x: frameBox.x + point.x, y: frameBox.y + point.y }));
          const tapAt = stroke[20]!;
          if (contact === "touch") {
            await input.touch([tapAt]);
          } else {
            await input.penStroke([tapAt]);
          }
          const control = frame.getByRole("toolbar", { name: "Selection", exact: true });
          await expect(control).toBeVisible();
          await storyScreenshot(page, `curve-control-placed-${contact}-${tablet.name}`);
          const controlBox = (await control.boundingBox())!;
          const covered = stroke.filter(
            (point) =>
              point.x >= controlBox.x &&
              point.x <= controlBox.x + controlBox.width &&
              point.y >= controlBox.y &&
              point.y <= controlBox.y + controlBox.height,
          );
          assert.deepEqual(covered, [], `${contact}: the curve control covers the curve`);
          assert.ok(
            !intersects(controlBox, (await frame.locator("[data-diagram-tools]").boundingBox())!),
            `${contact}: the curve control covers the rail`,
          );
          await input.touch([(await emptyCanvasGesture(frame, [{ x: 0, y: 0 }]))[0]]);
          await expect.poll(async () => (await editorDebug(page)).selection).toEqual([]);
        }
      },
    );
  }
});
