import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  pasteCode,
  stableCenter,
  storyScreenshot,
  TabletInput,
} from "./tablet";
import { chooseTool, documentPanelButton, page, sidePanel, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  story(
    { document: String.raw`\begin{tikzpicture}
\begin{scope}[name=Hidden]
\draw (0,0) -- (1,1);
\end{scope}
\end{tikzpicture}` },
    `shows the eye and lock on hover or when hidden or locked with a mouse`,
    async function () {
      await editorReady(page);
      await documentPanelButton("Layers").click();
      const panel = sidePanel(editorFrame(page), "Layers");
      const row = panel.locator('[data-objects-row="layer"]');
      const opacity = () => row.evaluate((el) => ({
        eye: getComputedStyle(el.querySelector('[data-row-affordance="visibility"]')!).opacity,
        lock: getComputedStyle(el.querySelector('[data-row-affordance="lock"]')!).opacity,
      }));
      assert.deepEqual(await opacity(), { eye: "0", lock: "0" });
      await row.hover();
      await expect.poll(opacity).toEqual({ eye: "1", lock: "1" });
      await page.mouse.move(0, 0);
      await expect.poll(opacity).toEqual({ eye: "0", lock: "0" });
      await row.getByRole("button", { name: "Hide Hidden", exact: true }).click();
      await row.evaluate((el) => (el.querySelector('[data-row-affordance="visibility"]') as HTMLElement).blur());
      await page.mouse.move(0, 0);
      await expect.poll(() => row.evaluate((el) => getComputedStyle(el.querySelector('[data-row-affordance="visibility"]')!).opacity)).toBe("1");
      await expect.poll(() => row.evaluate((el) => getComputedStyle(el.querySelector('[data-row-affordance="lock"]')!).opacity)).toBe("0");
      await row.getByRole("button", { name: "Lock Hidden", exact: true }).click();
      await row.evaluate((el) => (el.querySelector('[data-row-affordance="lock"]') as HTMLElement).blur());
      await page.mouse.move(0, 0);
      await expect.poll(() => row.evaluate((el) => ({
        eye: getComputedStyle(el.querySelector('[data-row-affordance="visibility"]')!).opacity,
        lock: getComputedStyle(el.querySelector('[data-row-affordance="lock"]')!).opacity,
      }))).toEqual({ eye: "1", lock: "1" });
    },
  );

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `reorders layers one step from the header and to both ends through More › Reorder in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
\begin{scope}[name=Bottom]
\draw (0,0) circle (0.4cm);
\end{scope}
\begin{scope}[name=Middle]
\draw (2,0) circle (0.4cm);
\end{scope}
\begin{scope}[name=Top]
\draw (4,0) circle (0.4cm);
\end{scope}
\end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        await chooseTool(frame, input, "Lasso");
        await tap(documentPanelButton("Layers"));
        const panel = sidePanel(frame, "Layers");
        const header = panel.getByRole("toolbar", { name: "Layers header", exact: true });
        const layers = () =>
          panel.locator('[data-objects-row="layer"]').evaluateAll((rows) =>
            rows.map((row) => row.getAttribute("data-layer-name")),
          );
        const pen = async (locator: Locator) => input.penStroke([await stableCenter(locator)]);
        const strip = frame.getByRole("toolbar", { name: "Selection", exact: true });
        const reorder = async (name: string) => {
          await pen(strip.getByRole("button", { name: "More", exact: true }));
          await pen(frame.getByRole("menuitem", { name: /^Reorder/ }));
          await pen(frame.getByRole("menuitem", { name, exact: true }));
        };
        await expect.poll(layers).toEqual(["Top", "Middle", "Bottom"]);
        await tap(panel.getByRole("button", { name: "Bottom layer", exact: true }));
        await expect.poll(async () => (await editorDebug(page)).selection.length).toBe(1);

        await tap(header.getByRole("button", { name: "Raise one step", exact: true }));
        await expect.poll(layers).toEqual(["Top", "Bottom", "Middle"]);
        await tap(header.getByRole("button", { name: "Lower one step", exact: true }));
        await expect.poll(layers).toEqual(["Top", "Middle", "Bottom"]);

        await reorder("Bring to Front");
        await expect.poll(layers).toEqual(["Bottom", "Top", "Middle"]);
        await reorder("Send to Back");
        await expect.poll(layers).toEqual(["Top", "Middle", "Bottom"]);
        await storyScreenshot(page, `layers-header-order-${tablet.name}`);
      },
    );
  }
});
