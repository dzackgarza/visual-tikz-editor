import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  type Box,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  layoutBox,
  pasteCode,
  stableCenter,
  storyScreenshot,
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
        \draw (6,-8) grid (9,-5);
        \path[use as bounding box] (-10,-10) rectangle (10,10);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        // A line of a grid has no area, so Playwright calls it hidden: the grid's box is that of all its lines.
        const gridBox = async (): Promise<Box> => {
          const inside = await frame
            .locator('svg [data-source-id="path:1"]')
            .evaluateAll((lines) => {
              const boxes = lines.map((line) => line.getBoundingClientRect());
              return {
                left: Math.min(...boxes.map((box) => box.left)),
                top: Math.min(...boxes.map((box) => box.top)),
                right: Math.max(...boxes.map((box) => box.right)),
                bottom: Math.max(...boxes.map((box) => box.bottom)),
              };
            });
          const origin = await layoutBox(page.locator('iframe[title="TikZ visual editor"]'));
          return {
            x: origin.x + inside.left,
            y: origin.y + inside.top,
            width: inside.right - inside.left,
            height: inside.bottom - inside.top,
          };
        };
        const settledGridBox = async (): Promise<Box> => {
          let settled!: Box;
          await expect(async () => {
            const earlier = await gridBox();
            await page.waitForTimeout(100);
            settled = await gridBox();
            expect(settled).toEqual(earlier);
            expect(settled.width * settled.height, "The grid is not drawn").toBeGreaterThan(0);
          }).toPass({ timeout: 5_000 });
          return settled;
        };
        await settledGridBox();
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => {
          await input.touch([await stableCenter(locator)]);
        };
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        const drawn = await settledGridBox();
        await input.penStroke([{ x: drawn.x, y: drawn.y + drawn.height * 0.1 }]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:1"]);
        await tap(documentPanelButton("Properties"));
        const panel = frame.getByRole("complementary", { name: "Properties", exact: true });
        await tap(panel.getByRole("spinbutton", { name: "Step", exact: true }));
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
          const box = await gridBox();
          expect(box.y + box.height, "The keyboard covers the selected grid").toBeLessThanOrEqual(
            keyboardTop,
          );
        }).toPass({ timeout: 5_000 });
        assert.ok(
          (await gridBox()).y >= viewport.y,
          "The selected grid left the top of the canvas",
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
          .getByRole("spinbutton", { name: "Step", exact: true })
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
            overlap(await layoutBox(panel), await gridBox()),
            "The raised panel covers the selected grid",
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
