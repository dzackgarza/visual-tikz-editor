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
} from "./tablet";
import { chooseTool, openSettings, page, settingsDialog, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `sets, persists, removes and resets command shortcuts in Settings in ${tablet.name}`,
      async function () {
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        const settings = settingsDialog();
        const openShortcuts = async () => {
          await openSettings();
          await tap(settings.getByRole("button", { name: "Keyboard shortcuts", exact: true }));
          await settings.getByRole("searchbox", { name: "Find command", exact: true }).fill("Insert: Line");
        };
        await chooseTool(frame, input, "Lasso");
        await page.keyboard.press("l");
        await expect.poll(async () => (await editorDebug(page)).tool).toBe("addLine");
        await openShortcuts();
        const row = settings.getByRole("list", { name: "Commands", exact: true }).getByRole("listitem");
        const rowMenu = async (item: string) => {
          await input.longPress(await stableCenter(row.getByRole("button")));
          await tap(settings.getByRole("menu").getByRole("menuitem", { name: item, exact: true }));
        };
        await tap(row.getByRole("button"));
        await page.keyboard.press("Control+Alt+l");
        await expect(row).toContainText("Ctrl+Alt+L");
        await storyScreenshot(page, `keyboard-shortcuts-${tablet.name}`);
        await tap(settings.getByRole("button", { name: "Close settings", exact: true }));
        await chooseTool(frame, input, "Lasso");
        await page.keyboard.press("l");
        assert.equal((await editorDebug(page)).tool, "select", "The replaced shortcut still ran");
        await page.keyboard.press("Control+Alt+l");
        await expect.poll(async () => (await editorDebug(page)).tool).toBe("addLine");
        await page.reload();
        await editorReady(page);
        await chooseTool(frame, input, "Lasso");
        await page.keyboard.press("Control+Alt+l");
        await expect.poll(async () => (await editorDebug(page)).tool).toBe("addLine");
        await openShortcuts();
        await tap(row.getByRole("button"));
        await page.keyboard.press("Control+z");
        await expect(settings.getByRole("alert")).toContainText("Edit: Undo");
        await page.keyboard.press("Escape");
        await expect(row).toContainText("Ctrl+Alt+L");
        await rowMenu("Remove Shortcut");
        await expect(row.locator("kbd")).toHaveCount(0);
        await tap(settings.getByRole("button", { name: "Close settings", exact: true }));
        await chooseTool(frame, input, "Lasso");
        await page.keyboard.press("Control+Alt+l");
        await page.keyboard.press("l");
        assert.equal((await editorDebug(page)).tool, "select", "A removed shortcut still ran");
        await openShortcuts();
        await rowMenu("Reset Shortcut");
        await tap(settings.getByRole("button", { name: "Close settings", exact: true }));
        await chooseTool(frame, input, "Lasso");
        await page.keyboard.press("l");
        await expect.poll(async () => (await editorDebug(page)).tool).toBe("addLine");
      },
    );
  }
});
