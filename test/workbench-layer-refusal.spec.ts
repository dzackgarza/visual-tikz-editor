import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  pasteCode,
  stableCenter,
  TabletInput,
} from "./tablet";
import { documentPanelButton, page, sidePanel, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `refuses to move a coordinate into a layer drawn after the line that uses it in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
        \coordinate (a) at (-10,-14);
        \draw (a) -- (-4,-16);
        \begin{scope}[name=Front]
        \end{scope}
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        await expect(frame.locator("svg [data-source-id]").first()).toBeAttached();
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => {
          await input.touch([await stableCenter(locator)]);
        };
        const source = async () => (await editorDebug(page)).source;
        await tap(
          documentPanelButton("Layers"),
        );
        const panel = sidePanel(frame, "Layers");
        const front = panel.getByRole("button", { name: "Front layer", exact: true });
        // The first tap on the layer selects it and the second opens its menu, which still acts
        // on the selection that the first tap replaced.
        const moveSelectionToFront = async () => {
          await tap(front);
          await tap(front);
          await tap(
            panel
              .getByRole("menu", { name: "Actions for Front", exact: true })
              .getByRole("menuitem", { name: "Move selection here", exact: true }),
          );
        };
        const before = await source();
        await tap(panel.getByRole("button", { name: "Coordinate", exact: true }));
        await expect.poll(async () => (await editorDebug(page)).selection.length).toBe(1);
        await moveSelectionToFront();
        await expect(frame.getByTestId("canvas-warning-message")).toContainText("out of order");
        assert.equal(await source(), before, "The coordinate moved after the line that uses it");
        await tap(panel.getByRole("button", { name: "Line", exact: true }));
        await moveSelectionToFront();
        await expect
          .poll(source)
          .toMatch(/\\begin\{scope\}\[name=Front\]\s*\\draw \(a\) -- \(-4,-16\);\s*\\end\{scope\}/);
        await tap(panel.getByRole("button", { name: "Close layers", exact: true }));
      },
    );
  }
});
