import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  dockGripPoint,
  editorFrame,
  editorReady,
  layoutBox,
  stableCenter,
  TABLET_VIEWPORTS,
  TabletInput,
} from "./tablet";
import { drawingToolbar, page, story, toolbarItem, url, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of TABLET_VIEWPORTS) {
    story(
      { viewport: tablet },
      `moves the dock by a drag from its grip to each screen edge, and by no other drag, with drop zones that hold no words, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const rail = drawingToolbar(frame);
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        const gripPoint = () => dockGripPoint(rail);
        const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) =>
          input.touch(
            Array.from({ length: 13 }, (_, i) => ({
              x: from.x + ((to.x - from.x) * i) / 12,
              y: from.y + ((to.y - from.y) * i) / 12,
            })),
          );
        const storedDock = async () => {
          const response = await page.request.get(`${url}api/preferences`);
          assert.equal(response.status(), 200);
          const saved = ((await response.json()) as Record<string, string>)["tikz-editor:settings"];
          return saved
            ? (JSON.parse(saved) as { settings: { toolbar: { dock: string } } }).settings.toolbar.dock
            : null;
        };
        const clearOfRulers = async () => {
          const railBox = (await rail.boundingBox())!;
          for (const ruler of ["canvas-top-ruler", "canvas-left-ruler"]) {
            const box = (await frame.getByTestId(ruler).boundingBox())!;
            const overlapX =
              Math.min(railBox.x + railBox.width, box.x + box.width) - Math.max(railBox.x, box.x);
            const overlapY =
              Math.min(railBox.y + railBox.height, box.y + box.height) - Math.max(railBox.y, box.y);
            assert.ok(overlapX <= 0 || overlapY <= 0, `The rail covers ${ruler}`);
          }
        };
        const edges = {
          right: { x: viewport.x + viewport.width - 10, y: viewport.y + viewport.height / 2 },
          top: { x: viewport.x + viewport.width / 2, y: viewport.y + 10 },
          left: { x: viewport.x + 10, y: viewport.y + viewport.height / 2 },
          bottom: { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height - 10 },
        };
        await expect(rail).toHaveAttribute("data-dock", "bottom");
        await drag(await stableCenter(toolbarItem(frame, "Lasso")), edges.right);
        await expect(rail).toHaveAttribute("data-dock", "bottom");
        const railBox = await layoutBox(rail);
        await drag({ x: railBox.x + railBox.width / 2, y: railBox.y + 3 }, edges.right);
        await expect(rail).toHaveAttribute("data-dock", "bottom");
        for (const [dock, target] of Object.entries(edges)) {
          await drag(await gripPoint(), target);
          await expect(rail).toHaveAttribute("data-dock", dock);
          await expect.poll(storedDock).toBe(dock);
          await clearOfRulers();
        }
        const from = await gripPoint();
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(viewport.x + viewport.width / 2, viewport.y + viewport.height / 2, { steps: 6 });
        const zones = frame.locator("[data-dock-target]");
        await expect(zones).toHaveCount(4);
        assert.deepEqual(
          (await zones.allTextContents()).map((text) => text.trim()),
          ["", "", "", ""],
        );
        await page.mouse.move(edges.right.x, edges.right.y, { steps: 6 });
        await page.mouse.up();
        await expect(rail).toHaveAttribute("data-dock", "right");
        await expect(zones).toHaveCount(0);
      },
    );
  }
});
