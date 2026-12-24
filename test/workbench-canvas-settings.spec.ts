import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import { BEHAVIOUR_VIEWPORTS, editorFrame, editorReady, stableCenter, TabletInput } from "./tablet";
import {
  openSettings,
  page,
  setSnapRule,
  snappingRules,
  story,
  useWorkbench,
  zoomControl,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `offers only settings that act in the embedded editor in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: ReturnType<typeof frame.getByRole>) => {
          await input.touch([await stableCenter(locator)]);
        };
        const dialog = await openSettings();
        assert.deepEqual(await dialog.locator("nav button").allInnerTexts(), [
          "Appearance",
          "Canvas",
          "Colors",
          "Keyboard shortcuts",
        ]);
        await tap(dialog.getByTestId("settings-category-canvas"));
        const labels = await dialog
          .locator('label[for^="setting-"]')
          .evaluateAll((nodes) => nodes.map((node) => node.childNodes[0].textContent!.trim()));
        assert.deepEqual(labels, [
          "Grid Size",
          "Grid Opacity",
          "Edit Handle Size",
          "Hold to move a point",
          "Smooth surviving points",
          "Zoom Speed",
          "Toolbar Position",
          "Generated Source Indent",
        ]);
        await dialog.getByLabel("Toolbar Position", { exact: true }).selectOption("right");
        await expect(frame.locator("[data-diagram-tools]")).toHaveAttribute("data-dock", "right");
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `persists canvas aids and grid controls after reload in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        await tap(zoomControl(frame));
        const popup = frame.getByRole("dialog", { name: "Tool options" });
        for (const aid of ["Grid", "Rulers", "Ruler guides"]) {
          const control = popup.getByRole("button", { name: aid, exact: true });
          await tap(control);
          await expect(control).toHaveAttribute("aria-pressed", "false");
        }
        await tap(zoomControl(frame));
        const settings = await openSettings();
        await tap(settings.getByRole("button", { name: "Canvas", exact: true }));
        await settings.getByLabel("Grid Size", { exact: true }).selectOption("coarse");
        await settings.getByLabel("Grid Opacity", { exact: true }).fill("42");
        await settings.getByLabel("Edit Handle Size", { exact: true }).selectOption("11");
        await tap(settings.getByRole("button", { name: "Close settings", exact: true }));
        await setSnapRule(frame, input, "Lattice", false);
        await setSnapRule(frame, input, "Objects", false);
        await setSnapRule(frame, input, "Alignment", false);
        await setSnapRule(frame, input, "Angle", true);
        await page.reload();
        await editorReady(page);
        const reopened = editorFrame(page);
        const reopenedRules = snappingRules(reopened);
        await tap(reopenedRules);
        const snapPopup = reopened.getByRole("dialog", { name: "Tool options" });
        for (const rule of ["Lattice", "Objects", "Alignment"]) {
          await expect(snapPopup.getByRole("button", { name: rule, exact: true })).toHaveAttribute("aria-pressed", "false");
        }
        await expect(snapPopup.getByRole("button", { name: "Angle", exact: true })).toHaveAttribute("aria-pressed", "true");
        await tap(reopenedRules);
        await tap(zoomControl(reopened));
        const reopenedPopup = reopened.getByRole("dialog", { name: "Tool options" });
        for (const aid of ["Grid", "Rulers", "Ruler guides"]) {
          await expect(reopenedPopup.getByRole("button", { name: aid, exact: true })).toHaveAttribute("aria-pressed", "false");
        }
        await tap(zoomControl(reopened));
        const reopenedSettings = await openSettings();
        await tap(reopenedSettings.getByRole("button", { name: "Canvas", exact: true }));
        await expect(reopenedSettings.getByLabel("Grid Size", { exact: true })).toHaveValue("coarse");
        await expect(reopenedSettings.getByLabel("Grid Opacity", { exact: true })).toHaveValue("42");
        await expect(reopenedSettings.getByLabel("Edit Handle Size", { exact: true })).toHaveValue("11");
      },
    );
  }
});
