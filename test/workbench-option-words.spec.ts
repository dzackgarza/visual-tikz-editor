import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  stableCenter,
  storyScreenshot,
  TabletInput,
  waveAcross,
} from "./tablet";
import {
  activeToolMenu,
  chooseShape,
  chooseTool,
  curveRefinement,
  lastPath,
  openSettings,
  openSimplify,
  page,
  setSnapRule,
  settingsDialog,
  snappingRules,
  story,
  toolbarItem,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `shows only labels, values, and button names on option surfaces in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        const texts = (surface: Locator, outside = "option, nav") =>
          surface.evaluate((root, outside) => {
            const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
            const runs: { parent: Element; text: string }[] = [];
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              const parent = node.parentElement!;
              if (parent.closest(outside)) continue;
              const last = runs.at(-1);
              if (last?.parent === parent) last.text += node.textContent;
              else runs.push({ parent, text: node.textContent! });
            }
            return runs.map((run) => run.text.trim()).filter(Boolean);
          }, outside);
        const snap = snappingRules(frame);
        const snapping = frame.getByRole("dialog", { name: "Tool options" });
        await tap(snap);
        await expect(snapping).toBeVisible();
        assert.deepEqual(await texts(snapping), ["Snapping", "Lattice", "Objects", "Alignment", "Angle"]);
        await expect(snapping.locator("[aria-description]")).toHaveCount(0);
        await tap(snap);
        await expect(snapping).toHaveCount(0);
        await setSnapRule(frame, input, "Lattice", true);
        await chooseShape(frame, input, "Circle");
        const shapesMenu = activeToolMenu(frame);
        await tap(toolbarItem(frame, "Shapes"));
        await expect(shapesMenu).toBeVisible();
        assert.deepEqual(await texts(shapesMenu, "option, nav, [role=group]"), [
          "Centre X",
          "Centre Y",
          "Radius",
          "Insert circle",
        ]);
        await tap(toolbarItem(frame, "Shapes"));
        await expect(shapesMenu).toHaveCount(0);
        const settings = settingsDialog();
        await openSettings();
        await tap(settings.getByTestId("settings-category-canvas"));
        assert.deepEqual(await texts(settings), [
          "Settings",
          "Canvas",
          "Grid Size",
          "Grid Opacity",
          "70%",
          "Edit Handle Size",
          "Hold to move a point",
          "450 ms",
          "Smooth surviving points",
          "Zoom Speed",
          "Toolbar Position",
          "Generated Source Indent",
        ]);
        await tap(settings.getByRole("button", { name: "Keyboard shortcuts", exact: true }));
        await settings.getByRole("searchbox", { name: "Find command", exact: true }).fill("Insert: Line");
        const row = settings.getByRole("list", { name: "Commands", exact: true }).getByRole("listitem");
        assert.deepEqual(await texts(settings, "option, nav, li"), [
          "Settings",
          "Keyboard shortcuts",
          "Find command",
          "Record keys",
          "Reset all shortcuts",
        ]);
        assert.deepEqual(await texts(row), ["Insert: Line", "L"]);
        await tap(row.getByRole("button"));
        assert.deepEqual(await texts(row), ["Insert: Line", "Press the new shortcut"]);
        await page.keyboard.press("Escape");
        assert.deepEqual(await texts(row), ["Insert: Line", "L"]);
        await expect(settings).toBeVisible();
        await tap(row.getByRole("button"));
        await page.keyboard.press("Control+Alt+l");
        assert.deepEqual(await texts(row), ["Insert: Line", "Ctrl+Alt+L"]);
        await storyScreenshot(page, `option-surface-text-${tablet.name}`);
        await tap(settings.getByRole("button", { name: "Close settings", exact: true }));
        await chooseTool(frame, input, "Pen");
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        await input.penStroke(waveAcross(viewport, 0.45, 0.4, 160));
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/\\draw/);
        await openSimplify(frame, input, lastPath(frame));
        assert.deepEqual(await texts(curveRefinement(frame)), [
          "Curve refinement",
          "Smoothing",
          "Simplification",
          "Simplify again",
          "Accept",
          "Cancel",
          "Restore original",
        ]);
      },
    );
  }
});
