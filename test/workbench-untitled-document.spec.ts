import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { editorReady, layoutBox, pasteCode } from "./tablet";
import {
  barMenu,
  barMenuItem,
  chooseTool,
  documentPath,
  lastPath,
  page,
  story,
  url,
  useWorkbench,
  viewControls,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  story(
    { initialPage: "blank" },
    "opens an untitled tikzpicture at launch, starts each kind from the title menu, and closes Save changes on Escape",
    async function () {
      await page.goto(url);
      await expect(barMenu("title").button).toHaveText("Unsaved Document");
      await expect(page.locator('iframe[title="TikZ visual editor"]')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await editorReady(page);
      const fileMenu = barMenu("title").button;
      await fileMenu.click();
      await barMenuItem("New tikzcd").click();
      await expect(barMenu("title").button).toHaveText("Unsaved Document");
      await expect(page.locator('iframe[title="Quiver diagram editor"]')).toBeVisible({ timeout: 30_000 });
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      const edited = String.raw`\begin{tikzcd}A \arrow[r] & B\end{tikzcd}`;
      await pasteCode(page, edited);
      await fileMenu.click();
      await barMenuItem("New tikzpicture").click();
      const prompt = page.getByRole("dialog", { name: "Save changes?" });
      await expect(prompt).toBeVisible();
      await expect(page.locator(".workspace")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(prompt).toHaveCount(0);
      await expect(fileMenu).toBeFocused();
      await expect(page).toHaveTitle("Unsaved Document - Visual TikZ Editor");
      assert.equal(await page.locator(".cm-content").innerText(), edited);
      await expect(page.locator('iframe[title="Quiver diagram editor"]')).toBeVisible();
    },
  );

  story(
    { initialPage: "blank" },
    "a tikzpicture offers the canvas and no Quiver, and a tikzcd offers Quiver and no canvas",
    async function () {
      await page.goto(url);
      await editorReady(page);
      assert.deepEqual(await viewControls(), ["Code: left sidebar", "Preview: right sidebar", "Canvas: right sidebar"]);
      await barMenu("title").button.click();
      await barMenuItem("New tikzcd").click();
      await expect(page.locator('iframe[title="Quiver diagram editor"]')).toBeVisible({ timeout: 30_000 });
      assert.deepEqual(await viewControls(), ["Code: left sidebar", "Preview: right sidebar", "Quiver: right sidebar"]);
    },
  );

  story(
    {},
    "a source that becomes a tikzcd opens in Quiver and one that becomes a tikzpicture opens in the canvas, and no view tells why another is not there",
    async function () {
      const canvas = page.locator('iframe[title="TikZ visual editor"]');
      const quiver = page.locator('iframe[title="Quiver diagram editor"]');
      const alerts = page.locator(".workspace").getByRole("alert");
      await pasteCode(page, String.raw`\begin{tikzcd}A \arrow[r] & B\end{tikzcd}`);
      await expect(page.frameLocator('iframe[title="Quiver diagram editor"]').locator(".vertex")).toHaveCount(2, {
        timeout: 30_000,
      });
      await expect(quiver).toBeVisible();
      await expect(canvas).toHaveCount(0);
      await expect(alerts).toHaveCount(0);
      await page.screenshot({ path: "test-results/workbench/source-became-tikzcd.png" });
      await pasteCode(page, String.raw`\begin{tikzpicture}\draw (0,0) circle (1cm);\end{tikzpicture}`);
      await expect(
        page.frameLocator('iframe[title="TikZ visual editor"]').locator("circle[data-source-id]"),
      ).toBeInViewport({ timeout: 30_000 });
      await expect(quiver).toHaveCount(0);
      await expect(alerts).toHaveCount(0);
      await page.screenshot({ path: "test-results/workbench/source-became-tikzpicture.png" });
    },
  );

  story(
    { initialPage: "blank", document: "" },
    "a stroke on the canvas of an empty file makes its tikzpicture",
    async function () {
      await page.goto(url);
      const frame = page.frameLocator('iframe[title="TikZ visual editor"]');
      const viewport = frame.locator('[data-canvas-viewport="true"]');
      await expect(viewport, "The canvas did not open on the empty file").toBeVisible({ timeout: 30_000 });
      await editorReady(page);
      await chooseTool(frame, "mouse", "Pen");
      const box = await layoutBox(viewport);
      await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.3);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.55 + 90, box.y + box.height * 0.3 + 25, { steps: 12 });
      await page.mouse.up();
      await expect(lastPath(frame), "The canvas does not show the stroke").toBeInViewport();
      await expect
        .poll(() => readFile(documentPath!, "utf8"), {
          message: "The file is not one tikzpicture that holds the record of one stroke",
        })
        .toMatch(
          /^\\begin\{tikzpicture\}\n% workbench-ink:[^\n]+\n\\begin\{scope\}\n\\draw[^;\n]+;\n\\end\{scope\}\n% workbench-ink-end:[^\n]+\n\\end\{tikzpicture\}$/u,
        );
    },
  );
});
