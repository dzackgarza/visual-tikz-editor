import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  emptyCanvasGesture,
  fitDiagram,
  stableCenter,
  TabletInput,
} from "./tablet";
import {
  author,
  canvasSettled,
  chooseShape,
  chooseTool,
  drawingToolbar,
  figureAxes,
  page,
  presetValues,
  story,
  toolbarItem,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  this.timeout(240_000);
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `a colour preset colours the tool and the selection, and no word names the target; each tool shows its own presets, in ${tablet.name}`,
      async function () {
        await author(String.raw`\begin{tikzpicture}
\draw (0,0) -- (10,0);
\draw (0,0) -- (0,10);
\draw (2,2) rectangle (5,4);
\path[use as bounding box] (-2,-2) rectangle (12,12);
\end{tikzpicture}`);
        const frame = editorFrame(page);
        const rectangle = frame.locator('svg [data-source-id="path:2"]').first();
        await expect(rectangle).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const at = await figureAxes(frame);
        const toolbar = drawingToolbar(frame);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        const source = async () => (await editorDebug(page)).source;
        const selection = async () => [...(await editorDebug(page)).selection].sort();
        const preset = (name: string) => toolbar.getByRole("button", { name, exact: true });
        const selectRectangle = async () => {
          const box = (await rectangle.boundingBox())!;
          const pad = 12;
          await input.penStroke([
            { x: box.x - pad, y: box.y - pad },
            { x: box.x + box.width + pad, y: box.y - pad },
            { x: box.x + box.width + pad, y: box.y + box.height + pad },
            { x: box.x - pad, y: box.y + box.height + pad },
            { x: box.x - pad, y: box.y - pad },
          ]);
        };
        const clearSelection = async () => {
          await chooseTool(frame, input, "Lasso");
          const [empty] = await emptyCanvasGesture(frame);
          await input.touch([empty]);
          await expect.poll(selection).toEqual([]);
        };
        const noWords = async (when: string) => {
          assert.equal((await toolbar.innerText()).trim(), "", `The drawing toolbar shows words ${when}`);
          await expect(toolbar.getByRole("textbox")).toHaveCount(0);
          const names = await toolbar
            .getByRole("button", { name: /^Colour \d+: / })
            .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label") ?? ""));
          for (const name of names) {
            assert.ok(
              !/New strokes|Selected stroke|Selected fill|\bfill\b/i.test(name),
              `A colour button's accessible name names a target ${when}: ${name}`,
            );
          }
        };

        await chooseTool(frame, input, "Lasso");
        assert.deepEqual(await presetValues(frame), ["black", "blue", "red"], "The Lasso's presets");
        await chooseTool(frame, input, "Fill");
        assert.deepEqual(await presetValues(frame), ["yellow!30", "blue!20", "red!20"], "The Fill's presets");

        await chooseTool(frame, input, "Lasso");
        await noWords("with nothing selected");
        await selectRectangle();
        await expect.poll(selection).toEqual(["path:2"]);
        await noWords("with a selection");
        await chooseShape(frame, input, "Line");
        await expect.poll(selection).toEqual(["path:2"]);
        await tap(preset("Colour 3: red"));
        await expect
          .poll(source, { message: "A preset did not colour the selected rectangle's stroke" })
          .toMatch(/\\draw\[(draw=)?red\] \(2,2\) rectangle \(5,4\);/);
        await expect(preset("Colour 3: red")).toHaveAttribute("aria-pressed", "true");
        await expect(preset("Colour 1: black")).toHaveAttribute("aria-pressed", "false");
        await clearSelection();
        await chooseTool(frame, input, "Shapes");
        await expect(preset("Colour 3: red")).toHaveAttribute("aria-pressed", "true");
        const [from, to] = [at(1, 8), at(6, 8)];
        await input.penStroke(
          Array.from({ length: 8 }, (_, i) => ({ x: from.x + ((to.x - from.x) * i) / 7, y: from.y })),
        );
        await expect
          .poll(source, { message: "The line drawn after recolouring the selection is not red" })
          .toMatch(/\\draw\[(draw=)?red\] \([-\d.]+,[-\d.]+\) -- \([-\d.]+,[-\d.]+\);/);

        await clearSelection();
        await chooseTool(frame, input, "Shapes");
        const written = await source();
        await tap(preset("Colour 2: blue"));
        await expect(preset("Colour 2: blue")).toHaveAttribute("aria-pressed", "true");
        await canvasSettled(frame);
        assert.equal(await source(), written, "A preset chosen with nothing selected changed the source");
        const [from2, to2] = [at(1, 9), at(6, 9)];
        await input.penStroke(
          Array.from({ length: 8 }, (_, i) => ({ x: from2.x + ((to2.x - from2.x) * i) / 7, y: from2.y })),
        );
        await expect
          .poll(source, { message: "The line drawn after the preset is not blue" })
          .toMatch(/\\draw\[(draw=)?blue\] \([-\d.]+,[-\d.]+\) -- \([-\d.]+,[-\d.]+\);/);

        await chooseTool(frame, input, "Lasso");
        assert.deepEqual(await presetValues(frame), ["black", "blue", "red"], "The Lasso lost its presets");
        assert.deepEqual(
          await preset("Colour 1: black").evaluate((button) => button.getAttribute("aria-pressed")),
          "true",
          "The Lasso's choice changed with the Shapes tool's",
        );
        await chooseTool(frame, input, "Fill");
        assert.deepEqual(await presetValues(frame), ["yellow!30", "blue!20", "red!20"], "The Fill lost its presets");
        await expect(preset("Colour 1: yellow!30")).toHaveAttribute("aria-pressed", "true");
        await chooseTool(frame, input, "Lasso");
        await selectRectangle();
        await expect.poll(selection).toEqual(["path:2"]);
        await chooseTool(frame, input, "Fill");
        await tap(preset("Colour 2: blue!20"));
        await expect
          .poll(source, { message: "A Fill preset did not fill the selected rectangle" })
          .toMatch(/\\draw\[[^\]]*\bfill=blue!20\b[^\]]*\] \(2,2\) rectangle \(5,4\);/);
        await expect(preset("Colour 2: blue!20")).toHaveAttribute("aria-pressed", "true");

        await chooseTool(frame, input, "Pen");
        const presets = toolbar.getByRole("button", { name: /^Colour \d+: / });
        const options = frame.getByRole("dialog", { name: "Colour options", exact: true });
        const add = toolbarItem(frame, "Add colour");
        for (let count = 3; count < 12; count++) {
          await tap(add);
          await expect(presets).toHaveCount(count + 1);
          await expect(options).toBeVisible();
          await tap(presets.nth(count));
          await expect(options).toHaveCount(0);
        }
        await expect(add, "Add colour is available at 12 presets").toBeDisabled();
        for (const name of ["Lasso", "Pen", "Eraser", "Shapes", "Text", "Fill", "Add colour"]) {
          await expect(toolbarItem(frame, name), `${name} is out of view at 12 presets`).toBeInViewport({ ratio: 1 });
        }
        await tap(presets.nth(4));
        await expect(presets.nth(4)).toHaveAttribute("aria-pressed", "true");
        assert.deepEqual(
          await presets.evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-pressed"))),
          Array.from({ length: 12 }, (_, i) => String(i === 4)),
          "Another preset than the chosen one is pressed",
        );
      },
    );
  }
});
