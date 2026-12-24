import { strict as assert } from "node:assert";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  layoutBox,
  pasteCode,
  storyScreenshot,
  TABLET_VIEWPORTS,
  TabletInput,
} from "./tablet";
import {
  chooseTool,
  documentPath,
  openSettings,
  page,
  serveWorkbench,
  settingsDialog,
  story,
  url,
  useWorkbench,
  workbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  story(
    {
      initialPage: "blank",
      document: String.raw`\begin{tikzpicture}
\draw (0,0) -- (2,1);
\end{tikzpicture}
`,
    },
    "Settings › Appearance follows the system by default, holds Light under a dark system across a restart, is kept in the config directory, and opens over Quiver",
    async function () {
      await page.emulateMedia({ colorScheme: "dark" });
      await page.goto(url);
      await editorReady(page);
      const bar = page.locator(".document-bar");
      await expect(bar.getByRole("button", { name: /\b(theme|appearance|dark|light)\b/iu })).toHaveCount(0);
      const canvas = editorFrame(page).locator("html");
      const views = async (scheme: "light" | "dark") => {
        const dark = scheme === "dark" ? /\bdark\b/u : /^(?![\s\S]*\bdark\b)/u;
        await expect(page.locator(".tikz-standalone")).toHaveClass(dark);
        await expect(canvas).toHaveAttribute("data-color-scheme", scheme);
      };
      const settings = settingsDialog();
      const match = settings.getByRole("checkbox", { name: "Match System Appearance" });
      const resetAppearance = settings.getByRole("button", { name: "Reset Appearance", exact: true });

      await views("dark");
      await page.emulateMedia({ colorScheme: "light" });
      await views("light");
      await page.emulateMedia({ colorScheme: "dark" });
      await views("dark");

      await openSettings();
      for (const category of ["Appearance", "Canvas", "Colors", "Keyboard shortcuts"]) {
        await expect(settings.getByRole("button", { name: category, exact: true })).toBeVisible();
      }
      await settings.getByRole("button", { name: "Appearance", exact: true }).click();
      await expect(match).toBeChecked();
      await expect(resetAppearance).toHaveCount(0);
      await expect(settings.getByRole("radio", { name: "Light", exact: true })).toBeDisabled();
      await match.uncheck();
      await settings.getByRole("radio", { name: "Light", exact: true }).check();
      await expect(resetAppearance).toBeVisible();

      await settings.getByRole("button", { name: "Canvas", exact: true }).click();
      const gridSize = settings.getByRole("combobox", { name: "Grid Size" });
      const resetGrid = settings.getByRole("button", { name: "Reset Grid Size", exact: true });
      await expect(resetGrid).toHaveCount(0);
      await gridSize.selectOption("Coarse");
      await expect(resetGrid).toBeVisible();
      await resetGrid.click();
      await expect(gridSize).toHaveValue("standard");
      await expect(resetGrid).toHaveCount(0);

      await settings.getByRole("button", { name: "Close settings", exact: true }).click();
      await expect(page.locator('iframe[title="Settings"]')).toHaveCount(0);

      await views("light");
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      await expect(page.locator(".tikz-source-editor")).not.toHaveClass(/\bdark\b/u);

      const configHome = workbench.configHome;
      await workbench.stop();
      await serveWorkbench(process.env, configHome, undefined, documentPath);
      await page.goto(url);
      await editorReady(page);
      await views("light");
      assert.deepEqual(await readdir(dirname(documentPath!)), ["figure.tikz"]);
      assert.ok(
        Object.keys(JSON.parse(await readFile(join(configHome, "visual-tikz-editor", "preferences.json"), "utf8"))).length > 0,
      );

      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      await pasteCode(page, String.raw`\begin{tikzcd}A \arrow[r] & B\end{tikzcd}`);
      const quiverFrame = page.locator('iframe[title="Quiver diagram editor"]');
      const quiver = page.frameLocator('iframe[title="Quiver diagram editor"]').locator("body");
      await expect(quiverFrame).toBeVisible();
      await expect(quiver).not.toHaveClass(/\bdark-theme\b/u);
      await openSettings();
      await settings.getByRole("button", { name: "Appearance", exact: true }).click();
      await settings.getByRole("radio", { name: "Dark", exact: true }).check();
      await expect(quiver).toHaveClass(/\bdark-theme\b/u);
      await expect(page.locator(".tikz-standalone")).toHaveClass(/\bdark\b/u);
      await page.emulateMedia({ colorScheme: "light" });
      await resetAppearance.click();
      await expect(match).toBeChecked();
      await expect(quiver).not.toHaveClass(/\bdark-theme\b/u);
      await settings.getByRole("button", { name: "Close settings", exact: true }).click();
      await expect(page.locator('iframe[title="Settings"]')).toHaveCount(0);
      await expect(quiverFrame).toBeVisible();
      await page.emulateMedia({ colorScheme: "dark" });
      await expect(quiver).toHaveClass(/\bdark-theme\b/u);
    },
  );

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `draws the axes distinct from major grid lines, undimmed, in both themes in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const axis = frame.locator('line[class*="gridAxis"]').first();
        const major = frame.locator('line[class*="gridMajor"]').first();
        await expect(axis).toBeAttached();
        const look = (line: typeof axis) =>
          line.evaluate((element) => {
            let opacity = 1;
            for (let node: Element | null = element; node; node = node.parentElement) {
              opacity *= Number(getComputedStyle(node).opacity);
            }
            const rgb = getComputedStyle(element)
              .stroke.match(/[\d.]+/g)!
              .slice(0, 3)
              .map(Number);
            return { rgb, opacity, width: Number(element.getAttribute("stroke-width")) };
          });
        for (const theme of ["light", "dark"] as const) {
          if (theme === "dark") {
            await page.emulateMedia({ colorScheme: "dark" });
            await expect(frame.locator("html")).toHaveAttribute("data-color-scheme", "dark");
          }
          const [a, m] = [await look(axis), await look(major)];
          const distance = Math.hypot(...a.rgb.map((value, index) => value - m.rgb[index]));
          assert.ok(
            distance > 60,
            `${theme}: axis ${a.rgb} and major line ${m.rgb} share a colour`,
          );
          assert.ok(a.opacity >= 0.95, `${theme}: the axis is dimmed to ${a.opacity}`);
          assert.ok(a.width >= m.width + 0.5, `${theme}: axis width ${a.width}, major ${m.width}`);
        }
      },
    );
  }

  story(
    { viewport: TABLET_VIEWPORTS[0] },
    "on the dark canvas, text in the default colour shows in the colour of a line in the default colour",
    async function () {
      await editorReady(page);
      await page.emulateMedia({ colorScheme: "dark" });
      const frame = editorFrame(page);
      await expect(frame.locator("html")).toHaveAttribute("data-color-scheme", "dark");
      const input = await TabletInput.attach(page);
      const source = async () => (await editorDebug(page)).source;
      const canvas = await layoutBox(frame.locator('[data-canvas-viewport="true"]'));
      const at = (x: number, y: number) => ({ x: canvas.x + canvas.width * x, y: canvas.y + canvas.height * y });
      await chooseTool(frame, input, "Pen");
      await input.penStroke([at(0.3, 0.3), at(0.4, 0.35), at(0.5, 0.3)]);
      await expect.poll(source, { message: "The pen drew no stroke" }).toMatch(/\\draw/);
      await chooseTool(frame, input, "Text");
      await input.penStroke([at(0.4, 0.5)]);
      await expect(frame.getByTestId("canvas-text-edit-textarea"), "The new text is not in edit").toBeFocused();
      await page.keyboard.type("x+y");
      await page.keyboard.press("Escape");
      await expect.poll(source).toMatch(/\\node at \([^)]*\) \{x\+y\};/);
      expect(await source(), "The stroke states a colour").toMatch(/\\draw \(/);
      const glyph = frame.locator('svg [data-text-renderer="mathjax"] path').first();
      const stroke = frame.locator("svg path[data-source-id]").first();
      const lineColour = await stroke.evaluate((path) => getComputedStyle(path).stroke);
      expect(lineColour, "The line in the default colour is not light on the dark canvas").toBe("rgb(238, 238, 238)");
      await storyScreenshot(page, "dark-canvas-default-text");
      await expect
        .poll(() => glyph.evaluate((path) => getComputedStyle(path).fill), {
          message: "The text in the default colour does not show in the colour of the line",
        })
        .toBe(lineColour);
    },
  );

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `draws a dark canvas with a black stroke legible on it in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}\draw (0,0) -- (4,0);\end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await editorReady(page);
        await page.emulateMedia({ colorScheme: "dark" });
        const frame = editorFrame(page);
        await expect.poll(async () => {
          const backgrounds = await Promise.all([
            frame.locator('[data-canvas-viewport="true"]').evaluate((element) => getComputedStyle(element).backgroundColor),
            frame.locator('[class*="svgLayer"]').first().evaluate((element) => getComputedStyle(element).backgroundColor),
          ]);
          return backgrounds.map((background) => {
            const channels = background.match(/\d+/g)?.slice(0, 3).map(Number) ?? [];
            return channels.length === 3 && Math.max(...channels) < 90 ? "dark" : background;
          });
        }).toEqual(["dark", "dark"]);
        const drawn = await frame.locator('svg [data-source-id^="path:"]').first().evaluate((element) => getComputedStyle(element).stroke);
        const strokeChannels = drawn.match(/\d+/g)?.slice(0, 3).map(Number) ?? [];
        assert.ok(strokeChannels.length === 3 && Math.min(...strokeChannels) > 180, `A black stroke is not legible: ${drawn}, attribute ${await frame.locator('svg [data-source-id^="path:"]').first().getAttribute("stroke")}`);
        await storyScreenshot(page, `dark-canvas-${tablet.name}`);
      },
    );
  }
});
