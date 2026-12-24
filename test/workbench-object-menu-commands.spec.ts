import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  pasteCode,
  stableCenter,
  TabletInput,
} from "./tablet";
import { chooseTool, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `groups two selected strokes from the object menu into one scope in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}\draw (0,0) circle (1cm);\draw (3,0) -- (5,1);\end{tikzpicture}`);
        const frame = editorFrame(page);
        await expect(frame.locator("[data-source-id]")).toHaveCount(2);
        const input = await TabletInput.attach(page);
        await chooseTool(frame, input, "Lasso");
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        const selection = async () => [...(await editorDebug(page)).selection].sort();
        await frame.locator('[data-canvas-viewport="true"]').click({ position: { x: viewport.width * 0.5, y: viewport.height * 0.5 } });
        await page.keyboard.press("Control+A");
        await expect.poll(selection).toEqual(["path:0", "path:1"]);
        const menu = frame.getByRole("toolbar", { name: "Selection", exact: true });
        await expect(menu).toBeVisible();
        const groupBtn = menu.getByRole("button", { name: "Group", exact: true });
        await expect(groupBtn).toBeVisible();
        await input.touch([await stableCenter(groupBtn)]);
        await expect.poll(async () => (await editorDebug(page)).source, {
          message: "Group did not wrap the selected strokes in a scope",
        }).toMatch(/\\begin\{scope\}[\s\S]*\\draw \(0,0\) circle \(1cm\);[\s\S]*\\draw \(3,0\) -- \(5,1\);[\s\S]*\\end\{scope\}/);
        const source = (await editorDebug(page)).source;
        const scopeMatches = source.match(/\\begin\{scope\}/g) ?? [];
        assert.equal(scopeMatches.length, 1, `Expected one scope, got ${scopeMatches.length}: ${source}`);
        await expect.poll(selection, { message: "Grouping did not select the new scope" }).toHaveLength(1);
        await expect.poll(async () => (await editorDebug(page)).selection[0]).toMatch(/^scope:/);
        await expect(menu).toBeVisible();
        const groupMenu = await (async () => {
          for (const control of await menu.getByRole("button").all()) {
            await expect(control).toBeEnabled();
          }
          return (await menu.ariaSnapshot())
            .split("\n")
            .slice(1)
            .map((line) => line.trim().replace(/^- /, "").replace(/ \[[^\]]*\]$/, "").replace(/:$/, ""))
            .filter((entry) => entry !== "separator");
        })();
        assert.ok(groupMenu.includes('button "Ungroup"'), `Object menu of a group lacks Ungroup: ${groupMenu.join(", ")}`);
        await input.touch([await stableCenter(menu.getByRole("button", { name: "Ungroup", exact: true }))]);
        await expect.poll(async () => (await editorDebug(page)).source, {
          message: "Ungroup did not unwrap the scope",
        }).not.toMatch(/\\begin\{scope\}/);
        await expect.poll(selection, { message: "Ungroup did not select the former children" }).toEqual(["path:0", "path:1"]);
      },
    );

    story(
      { viewport: tablet },
      `opens the canvas context menu without Undo or Redo in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}\draw (0,0) circle (1cm);\end{tikzpicture}`);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        await chooseTool(frame, input, "Lasso");
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        await page.mouse.click(viewport.x + viewport.width * 0.85, viewport.y + viewport.height * 0.2, { button: "right" });
        const menu = frame.getByRole("menu").first();
        await expect(menu).toBeVisible();
        const items = (await menu.ariaSnapshot())
          .split("\n")
          .slice(1)
          .map((line) => line.trim().replace(/^- /, "").replace(/ \[[^\]]*\]$/, "").replace(/:$/, ""))
          .filter((entry) => entry !== "separator");
        assert.ok(!items.some((entry) => /"Undo"/.test(entry)), `Canvas context menu still has Undo: ${items.join(", ")}`);
        assert.ok(!items.some((entry) => /"Redo"/.test(entry)), `Canvas context menu still has Redo: ${items.join(", ")}`);
        await expect(menu.getByRole("menuitem", { name: "Select All", exact: true })).toBeVisible();
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `selects every element from the empty-canvas long press in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}\draw (0,0) circle (1cm);\draw (3,0) -- (5,1);\end{tikzpicture}`);
        const frame = editorFrame(page);
        await expect(frame.locator("[data-source-id]")).toHaveCount(2);
        const input = await TabletInput.attach(page);
        await chooseTool(frame, input, "Lasso");
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        await input.longPress({
          x: viewport.x + viewport.width * 0.85,
          y: viewport.y + viewport.height * 0.2,
        });
        const menu = frame.getByRole("menu").first();
        await expect(menu.getByRole("menuitem", { name: "Paste", exact: true })).toBeVisible();
        await input.touch([
          await stableCenter(menu.getByRole("menuitem", { name: "Select All", exact: true })),
        ]);
        const debug = await editorDebug(page);
        assert.deepEqual(
          [...debug.selection].sort(),
          [...new Set(debug.scene!.elements.map((element) => element.sourceRef.sourceId))].sort(),
        );
        assert.equal(debug.selection.length, 2);
      },
    );
  }
});
