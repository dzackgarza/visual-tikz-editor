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
import { chooseTool, documentPanelButton, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of TABLET_VIEWPORTS) {
    story(
      { viewport: tablet },
      `keeps the selected object and Properties above the on-screen keyboard in ${tablet.name}`,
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
        const corner = frame.locator('svg [data-source-id="path:1"]').first();
        await expect(corner).toBeVisible();
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => {
          await input.touch([await stableCenter(locator)]);
        };
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([await strokePoint(page, corner, 0.1)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:1"]);
        await tap(documentPanelButton("Properties"));
        const panel = frame.getByRole("complementary", { name: "Properties", exact: true });
        await tap(panel.getByRole("spinbutton", { name: "X shift", exact: true }));
        const scale = (await editorDebug(page)).viewport.scale;
        const keyboardTop = Math.round(tablet.height * 0.58);
        const reportVisibleHeight = (height: number) =>
          page.evaluate((visible) => {
            Object.defineProperty(window.visualViewport!, "height", {
              configurable: true,
              value: visible,
            });
            window.visualViewport!.dispatchEvent(new Event("resize"));
          }, height);
        await reportVisibleHeight(keyboardTop);
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        await expect(async () => {
          const box = await layoutBox(corner);
          expect(box.y + box.height, "The keyboard covers the selected rectangle").toBeLessThanOrEqual(
            keyboardTop,
          );
        }).toPass({ timeout: 5_000 });
        assert.ok(
          (await corner.boundingBox())!.y >= viewport.y,
          "The selected rectangle left the top of the canvas",
        );
        const panelBottom = async () => {
          const box = await layoutBox(panel);
          return box.y + box.height;
        };
        if (tablet.name === "portrait") {
          await expect(async () => {
            expect(await panelBottom(), "The keyboard covers the bottom sheet").toBeLessThanOrEqual(
              keyboardTop,
            );
          }).toPass({ timeout: 5_000 });
        }
        const field = (await panel
          .getByRole("spinbutton", { name: "X shift", exact: true })
          .boundingBox())!;
        assert.ok(
          field.y + field.height <= keyboardTop,
          "The keyboard covers the focused Properties field",
        );
        const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
          Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
          Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
        await expect(async () => {
          expect(
            overlap(await layoutBox(panel), await layoutBox(corner)),
            "The raised panel covers the selected rectangle",
          ).toBe(0);
        }).toPass({ timeout: 5_000 });
        const control = frame.getByRole("toolbar", { name: "Selection", exact: true });
        assert.equal(
          overlap((await control.boundingBox())!, (await panel.boundingBox())!),
          0,
          "The selection control covers the raised panel",
        );
        assert.equal(
          (await editorDebug(page)).viewport.scale,
          scale,
          "The keyboard changed the zoom",
        );
        await storyScreenshot(page, `properties-keyboard-${tablet.name}`);
        await reportVisibleHeight(tablet.height);
        if (tablet.name === "portrait") {
          await expect(async () => {
            expect(
              await panelBottom(),
              "The bottom sheet stays raised after the keyboard closes",
            ).toBeGreaterThan(keyboardTop);
          }).toPass({ timeout: 5_000 });
        }
      },
    );
  }
});
