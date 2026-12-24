import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  fitDiagram,
  stableCenter,
  strokePoint,
  TabletInput,
} from "./tablet";
import {
  chooseTool,
  documentPanelButton,
  openSettings,
  page,
  settingsDialog,
  story,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `keeps typing native when Settings has a single-letter shortcut in ${tablet.name}`,
      async function () {
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        const settings = settingsDialog();
        await openSettings();
        await tap(settings.getByRole("button", { name: "Keyboard shortcuts", exact: true }));
        const search = settings.getByRole("searchbox", { name: "Find command", exact: true });
        await search.fill("File: Settings");
        await tap(settings.getByRole("list", { name: "Commands", exact: true }).getByRole("button"));
        await page.keyboard.press("q");
        await tap(settings.getByRole("button", { name: "Close settings", exact: true }));
        await expect(settings).toHaveCount(0);
        await page.keyboard.press("q");
        await expect(settings).toBeVisible({ timeout: 30_000 });
        await tap(settings.getByRole("button", { name: "Keyboard shortcuts", exact: true }));
        await search.fill("");
        await search.press("q");
        await expect(search).toHaveValue("q");
        await tap(settings.getByRole("button", { name: "Close settings", exact: true }));
        await chooseTool(frame, input, "Lasso");
        await tap(documentPanelButton("Properties"));
        const mode = frame
          .getByRole("complementary", { name: "Properties", exact: true })
          .locator("select")
          .first();
        await expect(mode).toBeVisible();
        await mode.press("q");
        await expect(settings).toHaveCount(0);
        await mode.press("ArrowDown");
        await expect(mode).toHaveValue("fixed");
        assert.equal(
          (await editorDebug(page)).tool,
          "select",
          "Native select typing switched drawing tools",
        );
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `runs a configured canvas-owned simplification command in ${tablet.name}`,
      async function () {
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        const settings = await openSettings();
        await tap(settings.getByRole("button", { name: "Keyboard shortcuts", exact: true }));
        await settings
          .getByRole("searchbox", { name: "Find command", exact: true })
          .fill("Path: Simplify Path");
        await tap(settings.getByRole("list", { name: "Commands", exact: true }).getByRole("button"));
        await page.keyboard.press("Control+Alt+p");
        await tap(settings.getByRole("button", { name: "Close settings", exact: true }));
        await chooseTool(frame, input, "Pen");
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        await input.penStroke(
          Array.from({ length: 60 }, (_, i) => ({
            x: viewport.x + viewport.width * 0.35 + i * 6,
            y: viewport.y + viewport.height * 0.45 + Math.sin(i / 4) * 30,
          })),
        );
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/\\draw/);
        await chooseTool(frame, input, "Lasso");
        const ids = await frame
          .locator('svg [data-source-id^="path:"]')
          .evaluateAll((nodes) => [
            ...new Set(nodes.map((node) => node.getAttribute("data-source-id")!)),
          ]);
        const curve = frame.locator(`svg [data-source-id="${ids[ids.length - 1]}"]`).first();
        const selectCurve = async () => {
          await fitDiagram(frame, input);
          await input.touch([await strokePoint(page, curve, 0.3)]);
          const whole = frame.getByRole("button", { name: "Done", exact: true });
          if (await whole.isVisible()) {
            await tap(whole);
          }
        };
        await selectCurve();
        const before = (await editorDebug(page)).source;
        const anchors = async () =>
          ((await editorDebug(page)).source.match(/\.\.\s+controls\b|--/g) ?? []).length;
        const count = await anchors();
        await tap(frame.getByRole("button", { name: "Simplify", exact: true }));
        await expect.poll(anchors, { timeout: 30_000 }).toBeLessThan(count);
        const refinement = frame.getByRole("dialog", { name: "Curve refinement" });
        await tap(refinement.getByRole("button", { name: "Cancel", exact: true }));
        await expect.poll(async () => (await editorDebug(page)).source).toBe(before);
        await expect
          .poll(async () => (await editorDebug(page)).selection)
          .toEqual([ids[ids.length - 1]]);
        await expect(frame.getByRole("button", { name: "Simplify", exact: true })).toBeVisible();
        assert.equal(await anchors(), count, "Reaching the keyboard baseline changed the curve");
        await page.keyboard.press("Control+Alt+p");
        await expect(
          refinement,
          "The configured command did not open the curve refinement",
        ).toBeVisible();
        await expect
          .poll(anchors, {
            timeout: 30_000,
            message: "The configured command did not reach the canvas simplifier",
          })
          .toBeLessThan(count);
      },
    );
  }
});
