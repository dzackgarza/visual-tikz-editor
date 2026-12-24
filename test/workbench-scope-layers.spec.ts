import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  layoutBox,
  pasteCode,
  stableCenter,
  storyScreenshot,
  strokePoint,
  TabletInput,
} from "./tablet";
import {
  chooseTool,
  documentHistory,
  documentPanelButton,
  page,
  sidePanel,
  story,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  this.timeout(240_000);
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `creates, renames, fills, hides, locks, orders and deletes TikZ scope layers by touch in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}\draw (-14,-18) -- (-2,-12);\end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        await expect(frame.locator("svg [data-source-id]")).toHaveCount(1);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => {
          await input.touch([await stableCenter(locator)]);
        };
        const source = async () => (await editorDebug(page)).source;
        await tap(documentPanelButton("Layers"));
        const panel = sidePanel(frame, "Layers");
        const layers = () =>
          panel
            .getByRole("group", { name: / layer$/ })
            .evaluateAll((groups) =>
              groups.map((group) => group.getAttribute("aria-label")!.replace(/ layer$/, "")),
            );
        await tap(panel.getByRole("button", { name: "New layer", exact: true }));
        await tap(panel.getByRole("button", { name: "New layer", exact: true }));
        await expect
          .poll(source)
          .toMatch(
            /\\begin\{scope\}\[name=Layer 1\][^]*\\end\{scope\}[^]*\\begin\{scope\}\[name=Layer 2\]/,
          );
        await expect.poll(layers).toEqual(["Layer 2", "Layer 1"]);
        for (const button of await panel
          .getByRole("group", { name: / layer$/ })
          .getByRole("button")
          .all()) {
          const box = (await button.boundingBox())!;
          assert.ok(
            box.width >= 44 && box.height >= 44,
            `${await button.getAttribute("aria-label")} is ${box.width}x${box.height} px, under a fingertip`,
          );
        }
        const layer1Row = panel.locator('[data-objects-row="layer"][data-layer-name="Layer 1"]');
        await tap(layer1Row.getByRole("button", { name: "Layer 1 layer", exact: true }));
        await tap(layer1Row.getByRole("button", { name: "Layer 1 layer", exact: true }));
        await tap(panel.getByRole("menu", { name: "Actions for Layer 1", exact: true }).getByRole("menuitem", { name: "Rename", exact: true }));
        await panel.getByRole("textbox", { name: "Layer name" }).fill("Ground");
        await page.keyboard.press("Enter");
        await expect.poll(source).toMatch(/\\begin\{scope\}\[name=Ground\]/);
        await tap(panel.getByRole("button", { name: "Line", exact: true }));
        await expect.poll(async () => (await editorDebug(page)).selection.length).toBe(1);
        const groundRow = panel.locator('[data-objects-row="layer"][data-layer-name="Ground"]');
        await tap(groundRow.getByRole("button", { name: "Ground layer", exact: true }));
        await tap(groundRow.getByRole("button", { name: "Ground layer", exact: true }));
        await tap(panel.getByRole("menu", { name: "Actions for Ground", exact: true }).getByRole("menuitem", { name: "Move selection here", exact: true }));
        await expect
          .poll(source)
          .toMatch(
            /\\begin\{scope\}\[name=Ground\]\s*\\draw \(-14,-18\) -- \(-2,-12\);\s*\\end\{scope\}/,
          );
        assert.equal((await source()).match(/\\draw/g)!.length, 1);
        await expect(async () => {
          const child = await layoutBox(panel.getByRole("button", { name: "Line", exact: true }));
          const parent = await layoutBox(
            panel.getByRole("button", { name: "Ground layer", exact: true }),
          );
          expect(child.x, "The layer child is indented to the right of its parent").toBeGreaterThan(
            parent.x,
          );
        }).toPass({ timeout: 5_000 });
        const line = frame.locator("svg [data-source-id]").first();
        const layered = await source();
        await tap(panel.getByRole("button", { name: "Hide Ground", exact: true }));
        await expect(frame.locator("svg [data-source-id]")).toHaveCount(0);
        assert.equal(await source(), layered);
        await tap(panel.getByRole("button", { name: "Show Ground", exact: true }));
        await expect(frame.locator("svg [data-source-id]")).toHaveCount(1);
        assert.equal(await source(), layered);
        await chooseTool(frame, input, "Lasso");
        await fitDiagram(frame, input);
        const drag = async () => {
          const from = await strokePoint(page, line, 0.5);
          await input.penDown(from);
          for (let step = 1; step <= 12; step++) {
            await input.penMove({ x: from.x + step * 5, y: from.y - step * 3 });
          }
          await input.penUp({ x: from.x + 60, y: from.y - 36 });
        };
        await drag();
        await expect
          .poll(source, "The pen did not drag an unlocked line")
          .not.toMatch(/\\draw \(-14,-18\) -- \(-2,-12\);/);
        assert.match(
          await source(),
          /\\begin\{scope\}\[name=Ground\]\s*\\draw/,
          "The drag moved the layer instead of its line",
        );
        const aside = (await panel.boundingBox())!;
        for (const control of [
          frame.getByRole("button", { name: "Lock", exact: true }),
          frame.getByRole("button", { name: "Edit Points", exact: true }),
        ]) {
          const box = (await control.boundingBox())!;
          assert.ok(
            box.x + box.width <= aside.x ||
              box.x >= aside.x + aside.width ||
              box.y + box.height <= aside.y ||
              box.y >= aside.y + aside.height,
            `${control} at ${JSON.stringify(box)} covers the Layers panel at ${JSON.stringify(aside)}`,
          );
        }
        await tap(documentHistory("Undo"));
        await expect.poll(source).toMatch(/\\draw \(-14,-18\) -- \(-2,-12\);/);
        await tap(panel.getByRole("button", { name: "Lock Ground", exact: true }));
        await expect(
          panel.getByRole("button", { name: "Unlock Ground", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        await drag();
        assert.match(
          await source(),
          /\\draw \(-14,-18\) -- \(-2,-12\);/,
          "A locked layer's line moved",
        );
        await tap(panel.getByRole("button", { name: "Unlock Ground", exact: true }));
        const groundRow2 = panel.locator('[data-objects-row="layer"][data-layer-name="Ground"]');
        await tap(groundRow2.getByRole("button", { name: "Ground layer", exact: true }));
        await tap(groundRow2.getByRole("button", { name: "Ground layer", exact: true }));
        await tap(panel.getByRole("menu", { name: "Actions for Ground", exact: true }).getByRole("menuitem", { name: "Raise", exact: true }));
        await expect.poll(layers).toEqual(["Ground", "Layer 2"]);
        assert.match(await source(), /\[name=Layer 2\][^]*\[name=Ground\]/);
        const layer2Row = panel.locator('[data-objects-row="layer"][data-layer-name="Layer 2"]');
        await tap(layer2Row.getByRole("button", { name: "Layer 2 layer", exact: true }));
        await tap(layer2Row.getByRole("button", { name: "Layer 2 layer", exact: true }));
        await tap(panel.getByRole("menu", { name: "Actions for Layer 2", exact: true }).getByRole("menuitem", { name: "Delete", exact: true }));
        await expect.poll(source).not.toMatch(/Layer 2/);
        await expect.poll(layers).toEqual(["Ground"]);
        await storyScreenshot(page, `layers-${tablet.name}`);
        await tap(panel.getByRole("button", { name: "Close layers", exact: true }));
      },
    );
  }
});
