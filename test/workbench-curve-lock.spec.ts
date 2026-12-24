import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  emptyCanvasGesture,
  fitDiagram,
  pasteCode,
  settledCenter,
  stableCenter,
  storyScreenshot,
  strokePoint,
  TabletInput,
} from "./tablet";
import { chooseTool, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    for (const contact of ["touch", "pen"] as const) {
      story(
        { viewport: tablet },
        `highlights, locks, and keeps a curve selected by ${contact} in ${tablet.name}`,
        async function () {
          await editorReady(page);
          await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
          await pasteCode(page, String.raw`\begin{tikzpicture}
          \draw (2,-2) .. controls (5,6) and (9,-6) .. (12,2);
          \draw (-6,14) -- (-2,18);
          \end{tikzpicture}`);
          await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
          const frame = editorFrame(page);
          await expect(frame.locator('svg [data-source-id="path:1"]').first()).toBeVisible();
          const input = await TabletInput.attach(page);
          await fitDiagram(frame, input);
          const frameBox = (await page
            .locator('iframe[title="TikZ visual editor"]')
            .boundingBox())!;
          const tap = async (point: { x: number; y: number }) =>
            contact === "touch" ? input.touch([point]) : input.penStroke([point]);
          const onCurve = async (fraction: number) => {
            const point = await frame
              .locator('svg [data-source-id="path:0"]')
              .first()
              .evaluate((path: SVGGeometryElement, at) => {
                const p = path.getPointAtLength(path.getTotalLength() * at);
                const m = path.getScreenCTM()!;
                return { x: p.x * m.a + p.y * m.c + m.e, y: p.x * m.b + p.y * m.d + m.f };
              }, fraction);
            return { x: frameBox.x + point.x, y: frameBox.y + point.y };
          };
          await chooseTool(frame, input, "Lasso");
          await tap(await onCurve(0.3));
          await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);
          await expect(frame.locator('[data-selection-highlight="path:0"]')).toBeVisible();
          const lock = frame.getByRole("button", { name: "Lock", exact: true });
          await expect(lock).toHaveAttribute("aria-pressed", "false");
          await storyScreenshot(page, `curve-selected-${contact}-${tablet.name}`);
          await input.touch([await stableCenter(lock)]);
          await expect(lock).toHaveAttribute("aria-pressed", "true");
          await storyScreenshot(page, `curve-locked-${contact}-${tablet.name}`);
          await tap((await emptyCanvasGesture(frame))[0]);
          await tap(
            await strokePoint(page, frame.locator('svg [data-source-id="path:1"]').first(), 0.99),
          );
          await expect(lock).toHaveAttribute("aria-pressed", "true");
          assert.deepEqual(
            (await editorDebug(page)).selection,
            ["path:0"],
            "A locked curve stays selected",
          );
          const anchor = frame
            .locator('[data-handle-kind="move-handle"][data-source-id="path:0"]')
            .first();
          await tap(await settledCenter(anchor));
          await expect(lock).toHaveAttribute("aria-pressed", "true");
          assert.deepEqual((await editorDebug(page)).selection, ["path:0"]);
          const before = (await editorDebug(page)).viewport;
          await input.touch(await emptyCanvasGesture(frame));
          assert.notDeepEqual(
            (await editorDebug(page)).viewport,
            before,
            "Finger pan still works on a locked curve",
          );
          await expect(lock).toHaveAttribute("aria-pressed", "true");
          assert.deepEqual((await editorDebug(page)).selection, ["path:0"]);
          await input.touch([await stableCenter(lock)]);
          await expect(lock).toHaveAttribute("aria-pressed", "false");
          await tap(
            await strokePoint(page, frame.locator('svg [data-source-id="path:1"]').first(), 0.99),
          );
          await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:1"]);
          await tap((await emptyCanvasGesture(frame))[0]);
          await expect.poll(async () => (await editorDebug(page)).selection).toEqual([]);
        },
      );
    }
  }
});
