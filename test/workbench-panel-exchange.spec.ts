import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  editorDebug,
  editorFrame,
  emptyCanvasGesture,
  fitDiagram,
  layoutBox,
  stableCenter,
  storyScreenshot,
  strokePoint,
  TABLET_VIEWPORTS,
  TabletInput,
} from "./tablet";
import {
  author,
  chooseTool,
  documentPanelButton,
  drawingToolbar,
  page,
  sidePanel,
  story,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of TABLET_VIEWPORTS) {
    story(
      { viewport: tablet },
      `Properties then Layers: each docks at the canvas edge, narrows the canvas, and stays open through a canvas tap and Escape, in ${tablet.name}`,
      async function () {
        await author(String.raw`\begin{tikzpicture}
\draw (0,0) -- (4,2);
\path[use as bounding box] (-2,-2) rectangle (8,6);
\end{tikzpicture}`);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        const line = frame.locator('svg [data-source-id="path:0"]').first();
        await input.penStroke([await strokePoint(page, line, 0.5)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);
        const source = (await editorDebug(page)).source;
        const canvas = frame.locator('[data-canvas-viewport="true"]');
        const viewport = (await canvas.boundingBox())!;
        const rail = drawingToolbar(frame);
        const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
          Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
          Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

        for (const [title, other] of [
          ["Properties", "Layers"],
          ["Layers", "Properties"],
        ] as const) {
          await tap(documentPanelButton(title));
          const panel = sidePanel(frame, title);
          await expect(panel).toBeVisible();
          await expect(panel.getByRole("heading", { name: title, exact: true })).toBeVisible();
          await expect(panel.getByRole("button", { name: `Close ${title.toLowerCase()}`, exact: true })).toBeVisible();
          await expect(panel.getByRole("tab")).toHaveCount(0);
          const box = (await panel.boundingBox())!;
          if (tablet.name === "landscape") {
            assert.ok(
              box.x > viewport.x + viewport.width / 2 && box.height > box.width,
              `${title} is not a side pane at the trailing edge: ${JSON.stringify(box)}`,
            );
            assert.ok(
              box.x - viewport.x > 0 &&
                box.x - viewport.x < viewport.width &&
                box.x + box.width >= viewport.x + viewport.width - 16,
              `${title} did not narrow the visible canvas from the trailing edge: ${JSON.stringify({ viewport, box })}`,
            );
          } else {
            assert.ok(
              box.width > viewport.width * 0.9 &&
                box.height < viewport.height * 0.55 &&
                box.y > viewport.y + viewport.height / 3,
              `${title} is not a shallow bottom sheet: ${JSON.stringify({ box, viewport })}`,
            );
            assert.ok(
              box.y - viewport.y > 0 &&
                box.y - viewport.y < viewport.height &&
                box.y + box.height <= viewport.y + viewport.height + 16,
              `${title} did not narrow the visible canvas from the bottom: ${JSON.stringify({ viewport, box })}`,
            );
          }
          assert.equal(overlap(box, (await rail.boundingBox())!), 0, `${title} covers the dock`);

          await expect(async () => {
            expect(
              overlap(await layoutBox(panel), await layoutBox(line)),
              `${title} covers the selected line`,
            ).toBe(0);
          }).toPass({ timeout: 5_000 });
          const lineBox = (await line.boundingBox())!;
          const lineCenter = { x: lineBox.x + lineBox.width / 2, y: lineBox.y + lineBox.height / 2 };
          assert.ok(
            lineCenter.x >= viewport.x &&
              lineCenter.y >= viewport.y &&
              lineCenter.x <= viewport.x + viewport.width &&
              lineCenter.y <= viewport.y + viewport.height,
            `${title} pushed the selected line off the canvas: ${JSON.stringify({ lineCenter, viewport, box })}`,
          );
          if (tablet.name === "landscape") {
            assert.ok(
              lineBox.x + lineBox.width <= box.x,
              `${title} left the selected line under the pane: ${JSON.stringify({ lineBox, box })}`,
            );
          } else {
            assert.ok(
              lineBox.y + lineBox.height <= box.y,
              `${title} left the selected line under the sheet: ${JSON.stringify({ lineBox, box })}`,
            );
          }

          const [empty] = await emptyCanvasGesture(frame);
          await input.touch([empty]);
          await expect(panel, `A canvas tap closed ${title}`).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(panel, `Escape closed ${title}`).toBeVisible();
          assert.equal(
            (await editorDebug(page)).source,
            source,
            `The canvas tap beside ${title} changed the source`,
          );

          const otherPanel = sidePanel(frame, other);
          await tap(documentPanelButton(other));
          await expect(otherPanel).toBeVisible();
          await expect(panel, `${other} did not replace ${title}`).toHaveCount(0);
          await expect(documentPanelButton(title)).toHaveAttribute("aria-pressed", "false");
          await expect(documentPanelButton(other)).toHaveAttribute("aria-pressed", "true");
          await tap(documentPanelButton(title));
          await expect(panel, `${title} did not replace ${other}`).toBeVisible();
          await expect(otherPanel).toHaveCount(0);

          await tap(documentPanelButton(title));
          await expect(panel, `A second press did not close ${title}`).toHaveCount(0);
        }

        for (const title of ["Properties", "Layers"] as const) {
          await tap(documentPanelButton(title));
          const panel = sidePanel(frame, title);
          await expect(panel).toBeVisible();
          await tap(panel.getByRole("button", { name: `Close ${title.toLowerCase()}`, exact: true }));
          await expect(panel, `The close button did not close ${title}`).toHaveCount(0);
          await expect(documentPanelButton(title)).toHaveAttribute("aria-pressed", "false");
        }
        await storyScreenshot(page, `docked-panels-${tablet.name}`);
      },
    );
  }
});
