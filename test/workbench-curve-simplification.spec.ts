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
  stableCenter,
  strokePoint,
  TabletInput,
  waveAcross,
} from "./tablet";
import {
  chooseTool,
  lastPath,
  page,
  simplifyStroke,
  story,
  toolbarItem,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `selects a simplified stroke itself, not the envelope that keeps its original, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        await input.penStroke(waveAcross(viewport, 0.45, 0.4, 160));
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/\\draw/);
        await simplifyStroke(frame, input, lastPath(frame));
        await input.touch([(await emptyCanvasGesture(frame, [{ x: 0, y: 0 }]))[0]]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual([]);
        const ids = await frame
          .locator('svg [data-source-id^="path:"]')
          .evaluateAll((nodes) => [
            ...new Set(nodes.map((node) => node.getAttribute("data-source-id")!)),
          ]);
        const fitted = ids[ids.length - 1];
        await input.touch([
          await strokePoint(page, frame.locator(`svg [data-source-id="${fitted}"]`).first(), 0.5),
        ]);
        await expect
          .poll(async () => (await editorDebug(page)).selection, {
            message: "Tapping the simplified stroke selected its recovery envelope",
          })
          .toEqual([fitted]);
        await expect(frame.getByRole("button", { name: "Lock", exact: true })).toBeVisible();
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `keeps an original stroke as an editable curve whose points are counted in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        await input.penStroke(waveAcross(viewport, 0.45, 0.4, 120));
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/\\draw/);
        await expect(frame.locator("svg [data-source-id]").first()).toBeAttached();
        const drawn = await frame
          .locator("svg [data-source-id]")
          .evaluateAll((nodes) => [
            ...new Set(nodes.map((node) => node.getAttribute("data-source-id"))),
          ]);
        assert.equal(drawn.length, 1);
        const box = (await frame.locator(`svg [data-source-id="${drawn[0]}"]`).first().boundingBox())!;
        const pad = 24;
        await input.touch([
          await stableCenter(frame.getByRole("button", { name: "Lasso", exact: true })),
        ]);
        await input.penStroke([
          { x: box.x - pad, y: box.y - pad },
          { x: box.x + box.width + pad, y: box.y - pad },
          { x: box.x + box.width + pad, y: box.y + box.height + pad },
          { x: box.x - pad, y: box.y + box.height + pad },
          { x: box.x - pad, y: box.y - pad + 1 },
        ]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual([drawn[0]]);
        await chooseTool(frame, input, "Lasso");
        const anchors = frame.locator(
          `rect[data-handle-kind="move-handle"][data-source-id="${drawn[0]}"]`,
        );
        await expect(anchors.first()).toBeVisible();
        const count = await anchors.count();
        assert.equal(
          count,
          ((await editorDebug(page)).source.match(/--|\.\. controls/g) ?? []).length + 1,
        );
      },
    );

    story(
      { viewport: tablet },
      `reaches edit commands by pen from the selection control in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
        \draw (4,-2) circle (2cm);
        \draw (10,-4) rectangle (14,0);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:1"]').first()).toBeVisible();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const penTap = async (point: { x: number; y: number }) => input.penStroke([point]);
        await penTap(
          await stableCenter(toolbarItem(frame, "Lasso")),
        );
        await penTap(
          await strokePoint(page, frame.locator('svg [data-source-id="path:0"]').first(), 0.5),
        );
        await penTap(
          await stableCenter(frame.getByRole("button", { name: "More", exact: true })),
        );
        const menu = frame.getByRole("menu").first();
        for (const name of ["Cut", "Copy", "Paste", "Delete"]) {
          await expect(menu.getByRole("menuitem", { name, exact: true })).toBeVisible();
        }
        await penTap(await stableCenter(menu.getByRole("menuitem", { name: "Copy", exact: true })));
        await expect(menu).toHaveCount(0);
        const strip = frame.getByRole("toolbar", { name: "Selection", exact: true });
        await penTap(await stableCenter(strip.getByRole("button", { name: "Duplicate", exact: true })));
        const circles = async () => [...(await editorDebug(page)).source.matchAll(/circle/g)].length;
        await expect.poll(circles).toBe(2);
        await penTap(await stableCenter(strip.getByRole("button", { name: "More", exact: true })));
        await penTap(await stableCenter(menu.getByRole("menuitem", { name: "Delete", exact: true })));
        await expect.poll(circles).toBe(1);
      },
    );
  }
});
