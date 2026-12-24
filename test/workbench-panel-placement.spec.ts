import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  layoutBox,
  pasteCode,
  stableCenter,
  storyScreenshot,
  strokePoint,
  TABLET_VIEWPORTS,
  TabletInput,
} from "./tablet";
import {
  chooseTool,
  documentPanelButton,
  drawingToolbar,
  page,
  story,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of TABLET_VIEWPORTS) {
    story(
      { viewport: tablet },
      `opens Properties as a side panel in landscape and a bottom sheet in portrait, clear of the selected object, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
        \draw (-1,-1) rectangle (1,1);
        \draw (6,-8) rectangle (9,-5);
        \path[use as bounding box] (-10,-10) rectangle (10,10);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const corner = frame.locator('svg [data-source-id="path:0"]').first();
        await expect(corner).toBeVisible();
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => {
          await input.touch([await stableCenter(locator)]);
        };
        await fitDiagram(frame, input);
        const rail = drawingToolbar(frame);
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([await strokePoint(page, corner, 0.5)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);
        await tap(documentPanelButton("Properties"));
        const panel = frame.getByRole("complementary", { name: "Properties", exact: true });
        await expect(panel).toBeVisible();
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
          Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
          Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
        const clearOfSubject = async (what: string) => {
          await expect(async () => {
            expect(
              overlap(await layoutBox(panel), await layoutBox(corner)),
              `${what} covers the selected rectangle`,
            ).toBe(0);
          }).toPass({ timeout: 5_000 });
          const box = (await corner.boundingBox())!;
          assert.ok(
            box.x >= viewport.x &&
              box.y >= viewport.y &&
              box.x + box.width <= viewport.x + viewport.width &&
              box.y + box.height <= viewport.y + viewport.height,
            `${what} pushed the selected rectangle off the canvas`,
          );
          assert.equal(
            overlap((await rail.boundingBox())!, box),
            0,
            `The rail covers the selected rectangle beside ${what}`,
          );
        };
        const box = (await panel.boundingBox())!;
        if (tablet.name === "landscape") {
          assert.ok(
            box.x > viewport.x + viewport.width / 2 && box.height > box.width,
            `Properties is not a side panel: ${JSON.stringify(box)}`,
          );
          await clearOfSubject("the side panel");
        } else {
          assert.ok(
            box.width > viewport.width * 0.9 &&
              box.height < viewport.height * 0.55 &&
              box.y > viewport.y + viewport.height / 3,
            `Properties is not a shallow bottom sheet: ${JSON.stringify({ box, viewport })}`,
          );
          assert.equal(
            overlap(box, (await rail.boundingBox())!),
            0,
            "The bottom sheet covers the dock",
          );
          await clearOfSubject("the bottom sheet");
          const grabber = panel.getByRole("button", { name: "Resize properties", exact: true });
          await expect(grabber).toBeVisible();
          await expect(grabber).toHaveAttribute("aria-expanded", "false");
          const grab = await stableCenter(grabber);
          await page.mouse.move(grab.x, grab.y);
          await page.mouse.down();
          for (const y of [grab.y - 40, grab.y - 120, grab.y - 220]) {
            await page.mouse.move(grab.x, y);
          }
          await page.mouse.up();
          await expect(grabber).toHaveAttribute("aria-expanded", "true");
          await expect(async () => {
            expect((await layoutBox(panel)).height).toBeGreaterThan(viewport.height * 0.55);
          }).toPass({ timeout: 5_000 });
          await expect(async () => {
            const b = await layoutBox(corner);
            const panelBox = await layoutBox(panel);
            expect(overlap(panelBox, b), "The large-detent sheet covers the selected rectangle").toBe(0);
            assert.ok(
              b.x >= viewport.x - 10 && b.x + b.width <= viewport.x + viewport.width + 10 && b.y + b.height <= viewport.y + viewport.height + 10 && b.y >= viewport.y - 10,
              `The large-detent sheet pushed the selected rectangle off the canvas: ${JSON.stringify({ box: b, viewport })}`,
            );
          }).toPass({ timeout: 5_000 });
          const sourceBefore = (await editorDebug(page)).source;
          const xField = panel.getByRole("spinbutton", { name: "X shift", exact: true });
          await tap(xField);
          await page.keyboard.type("1");
          await page.keyboard.press("Enter");
          await expect.poll(async () => (await editorDebug(page)).source).not.toBe(sourceBefore);
          await expect(grabber).toBeVisible();
          await tap(grabber);
          await expect(grabber).toHaveAttribute("aria-expanded", "false");
          await expect(async () => {
            expect((await layoutBox(panel)).height).toBeLessThan(viewport.height * 0.6);
          }).toPass({ timeout: 5_000 });
          await tap(documentPanelButton("Layers"));
          const layers = frame.getByRole("complementary", { name: "Layers", exact: true });
          await expect(layers).toBeVisible();
          await expect(panel).toHaveCount(0);
          const sourceAfterEdit = (await editorDebug(page)).source;
          const layerGrab = await stableCenter(layers.getByRole("button", { name: "Resize layers", exact: true }));
          await input.touch([
            { x: layerGrab.x, y: layerGrab.y },
            { x: layerGrab.x, y: layerGrab.y + 60 },
            { x: layerGrab.x, y: layerGrab.y + 160 },
            { x: layerGrab.x, y: layerGrab.y + 280 },
          ]);
          await expect(layers).toHaveCount(0);
          assert.equal((await editorDebug(page)).source, sourceAfterEdit, "Swiping the sheet closed changed the canvas");
        }
        await storyScreenshot(page, `properties-space-${tablet.name}`);
      },
    );
  }
});
