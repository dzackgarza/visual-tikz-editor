import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  editorDebug,
  editorFrame,
  editorReady,
  stableCenter,
  storyScreenshot,
  TABLET_VIEWPORTS,
  TabletInput,
  waveAcross,
} from "./tablet";
import {
  chooseTool,
  curveRefinement,
  documentPanelButton,
  drawingToolbar,
  lastPath,
  openSimplify,
  page,
  story,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of TABLET_VIEWPORTS) {
    story(
      { viewport: tablet },
      `keeps panels and the curve refinement clear of the drawing rail in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const rail = drawingToolbar(frame);
        const overlap = async (locator: ReturnType<typeof frame.locator>) => {
          const [a, b] = [(await rail.boundingBox())!, (await locator.boundingBox())!];
          return (
            Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
            Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
          );
        };
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        await chooseTool(frame, input, "Pen");
        await input.penStroke(waveAcross(viewport, 0.45, 0.4, 120));
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/\\draw/);
        await openSimplify(frame, input, lastPath(frame));
        const result = curveRefinement(frame);
        assert.equal(await overlap(result), 0, "The curve refinement covers the rail");
        await input.touch([
          await stableCenter(result.getByRole("button", { name: "Cancel", exact: true })),
        ]);
        await input.touch([
          await stableCenter(documentPanelButton("Properties")),
        ]);
        const panel = frame.getByRole("complementary", { name: "Properties", exact: true });
        await expect(panel).toBeVisible();
        assert.equal(await overlap(panel), 0, "The properties panel covers the rail");
        await storyScreenshot(page, `placement-${tablet.name}`);
      },
    );
  }
});
