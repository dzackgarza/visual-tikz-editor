import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  fitDiagram,
  pasteCode,
  stableCenter,
  strokePoint,
  TabletInput,
} from "./tablet";
import { chooseTool, openSettings, page, sidePanel, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `uses configured Undo, Delete and previously unassigned Layers shortcuts in ${tablet.name}`,
      async function () {
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const source = String.raw`\begin{tikzpicture}\draw (-4,-2) -- (4,2);\end{tikzpicture}`;
        await pasteCode(page, source);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        await input.touch([
          await strokePoint(page, frame.locator('svg [data-source-id="path:0"]').first(), 0.5),
        ]);
        await page.keyboard.press("Delete");
        await expect.poll(async () => (await editorDebug(page)).source).not.toContain("\\draw");
        await page.keyboard.press("Control+z");
        await expect.poll(async () => (await editorDebug(page)).source).toBe(source);
        const settings = await openSettings();
        await tap(settings.getByRole("button", { name: "Keyboard shortcuts", exact: true }));
        const commandRow = settings.getByRole("list", { name: "Commands", exact: true }).getByRole("button");
        for (const [name, shortcut] of [
          ["Edit: Delete", "Control+Alt+d"],
          ["Edit: Undo", "Control+Alt+u"],
          ["View: Layers Panel", "Control+Alt+j"],
        ]) {
          await settings.getByRole("searchbox", { name: "Find command", exact: true }).fill(name);
          await tap(commandRow);
          await page.keyboard.press(shortcut);
        }
        await tap(settings.getByRole("button", { name: "Close settings", exact: true }));
        await fitDiagram(frame, input);
        await input.touch([
          await strokePoint(page, frame.locator('svg [data-source-id="path:0"]').first(), 0.5),
        ]);
        await page.keyboard.press("Delete");
        assert.equal(
          (await editorDebug(page)).source,
          source,
          "The old canvas Delete binding remained active",
        );
        await page.keyboard.press("Control+Alt+d");
        await expect.poll(async () => (await editorDebug(page)).source).not.toContain("\\draw");
        await page.keyboard.press("Control+z");
        assert.doesNotMatch(
          (await editorDebug(page)).source,
          /\\draw/,
          "The old canvas Undo binding remained active",
        );
        await page.keyboard.press("Control+Alt+u");
        await expect.poll(async () => (await editorDebug(page)).source).toBe(source);
        await page.keyboard.press("Control+Alt+j");
        await expect(sidePanel(frame, "Layers")).toBeVisible();
        await tap(frame.getByRole("button", { name: "Close layers", exact: true }));
        await openSettings();
        await tap(settings.getByRole("button", { name: "Keyboard shortcuts", exact: true }));
        await settings.getByRole("searchbox", { name: "Find command", exact: true }).fill("View: Layers Panel");
        await tap(commandRow);
        await page.keyboard.press("ArrowLeft");
        await tap(settings.getByRole("button", { name: "Close settings", exact: true }));
        await fitDiagram(frame, input);
        await input.touch([
          await strokePoint(page, frame.locator('svg [data-source-id="path:0"]').first(), 0.5),
        ]);
        await page.keyboard.press("Control+Alt+j");
        await expect(sidePanel(frame, "Layers")).toHaveCount(0);
        await page.keyboard.press("ArrowLeft");
        await expect(sidePanel(frame, "Layers")).toBeVisible();
        assert.equal(
          (await editorDebug(page)).source,
          source,
          "The assigned arrow key still nudged the selected line",
        );
      },
    );
  }
});
