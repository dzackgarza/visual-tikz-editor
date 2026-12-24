import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  pasteCode,
  stableCenter,
  strokePoint,
  TabletInput,
} from "./tablet";
import {
  chooseTool,
  context,
  copyTikz,
  documentHistory,
  documentPanelButton,
  page,
  sidePanel,
  story,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `carries one session through a saved style, a second line given the style, a new layer, a line moved into it, and the whole history in ${tablet.name}`,
      async function () {
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        const authored = String.raw`\begin{tikzpicture}
% a comment the editor must keep
\draw[red,line width=2pt] (0,0) -- (4,0);
\draw (0,2) -- (4,2);
\end{tikzpicture}`;
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, authored);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        const source = async () => (await editorDebug(page)).source;
        const steps: string[] = [authored];
        const last = () => steps[steps.length - 1];
        const step = async (message: string) => {
          await expect.poll(source, { message }).not.toBe(last());
          steps.push(await source());
        };
        await expect.poll(source).toBe(authored);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        const style = sidePanel(frame, "Properties");

        await input.penStroke([
          await strokePoint(page, frame.locator('svg [data-source-id="path:0"]').first(), 0.3),
        ]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);
        await tap(documentPanelButton("Properties"));
        await style.getByLabel("Style name", { exact: true }).fill("accent line");
        await tap(style.getByRole("button", { name: "Save style" }));
        await step("The style is not in the source");
        assert.match(last(), /accent line\/\.style=\{red,\s*line width=2pt\}/);
        assert.match(last(), /\\draw\[accent line\] \(0,0\) -- \(4,0\)/);

        await input.penStroke([
          await strokePoint(page, frame.locator('svg [data-source-id="path:1"]').first(), 0.3),
        ]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:1"]);
        await tap(style.getByRole("button", { name: "Apply accent line" }));
        await step("The second line did not take the style");
        assert.match(last(), /\\draw\[accent line\] \(0,2\) -- \(4,2\)/);

        await tap(documentPanelButton("Layers"));
        const panel = sidePanel(frame, "Layers");
        await tap(panel.getByRole("button", { name: "New layer", exact: true }));
        await step("The layer is not in the source");
        assert.match(last(), /\\begin\{scope\}\[name=Layer 1\]/);
        await tap(panel.getByRole("button", { name: "Line", exact: true }).first());
        await expect.poll(async () => (await editorDebug(page)).selection.length).toBe(1);
        const layerRow = panel.locator('[data-objects-row="layer"][data-layer-name="Layer 1"]');
        await tap(layerRow.getByRole("button", { name: "Layer 1 layer", exact: true }));
        await tap(layerRow.getByRole("button", { name: "Layer 1 layer", exact: true }));
        await tap(panel.getByRole("menu", { name: "Actions for Layer 1", exact: true }).getByRole("menuitem", { name: "Move selection here", exact: true }));
        await step("The line did not move into the layer");
        const final = last();
        assert.match(
          final,
          /\\begin\{scope\}\[name=Layer 1\]\s*\\draw\[accent line\] \(0,2\) -- \(4,2\);\s*\\end\{scope\}/,
        );
        assert.ok(final.includes("% a comment the editor must keep"), final);
        assert.equal(final.match(/\\draw/g)!.length, 2, `The session changed the number of lines:\n${final}`);
        const finalPicture = await frame.locator("svg [data-source-id]").count();

        for (const earlier of steps.slice(0, -1).reverse()) {
          await tap(documentHistory("Undo"));
          await expect.poll(source, { message: "Undo did not restore the step before" }).toBe(earlier);
        }
        for (const later of steps.slice(1)) {
          await tap(documentHistory("Redo"));
          await expect.poll(source, { message: "Redo did not restore the step after" }).toBe(later);
        }
        await expect(frame.locator("svg [data-source-id]")).toHaveCount(finalPicture);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await copyTikz();
        await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(final);
      },
    );
  }
});
