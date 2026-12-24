import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorFrame,
  editorReady,
  pasteCode,
  stableCenter,
  storyScreenshot,
  TabletInput,
} from "./tablet";
import { documentPanelButton, page, sidePanel, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `shows the physical size of one lattice step from the figure's own options in Properties in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        const panel = sidePanel(frame, "Properties");
        const latticeStep = async (options: string) => {
          await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
          await pasteCode(page, String.raw`\begin{tikzpicture}${options}
          \draw (0,0) -- (3,2);
          \end{tikzpicture}`);
          await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
          await expect(frame.locator('svg [data-source-id="path:0"]').first()).toBeAttached();
          await tap(documentPanelButton("Properties"));
          await expect(panel).toBeVisible();
          const step = {
            x: await panel.getByRole("group", { name: "Lattice step X", exact: true }).innerText(),
            y: await panel.getByRole("group", { name: "Lattice step Y", exact: true }).innerText(),
          };
          await tap(panel.getByRole("button", { name: "Close properties", exact: true }));
          await expect(panel).toHaveCount(0);
          return { x: step.x.replace(/\s+/g, " "), y: step.y.replace(/\s+/g, " ") };
        };
        assert.deepEqual(
          await latticeStep(""),
          { x: "X 1 cm", y: "Y 1 cm" },
          "The default lattice step is not one centimetre",
        );
        assert.deepEqual(
          await latticeStep("[x=2cm,y=2cm]"),
          { x: "X 2 cm", y: "Y 2 cm" },
          "The step size does not follow the figure's x and y options",
        );
        assert.deepEqual(
          await latticeStep("[scale=0.5]"),
          { x: "X 0.5 cm", y: "Y 0.5 cm" },
          "The step size does not follow the figure's scale option",
        );
        assert.deepEqual(
          await latticeStep("[x=2cm,y=0.5cm]"),
          { x: "X 2 cm", y: "Y 0.5 cm" },
          "Unequal x and y units are not shown per axis",
        );
        await tap(documentPanelButton("Properties"));
        await expect(panel).toBeVisible();
        await storyScreenshot(page, `lattice-step-size-${tablet.name}`);
      },
    );
  }
});
