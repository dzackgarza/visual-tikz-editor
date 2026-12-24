import { strict as assert } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "@playwright/test";
import {
  barMenuItem,
  chooseFile,
  copyTikz,
  desktopEnv,
  diagramPath,
  execute,
  page,
  saveNextTo,
  url,
  useNativeFiles,
} from "./native-files-story";
import { editorReady, pasteCode } from "./tablet";

describe("standalone native file workflow", function () {
  useNativeFiles("files-view-switch");

  it("saves completed canvas and Quiver edits after an immediate rendered-view switch", async function () {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    for (const provider of ["visual", "quiver"]) {
      await page.request.post(`${url}api/new`, {
        data: provider === "visual" ? "tikzpicture" : "tikzcd",
      });
      await page.goto(url);
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      const authored =
        provider === "visual"
          ? String.raw`\begin{tikzpicture}\draw (0,0) -- (2,1);\end{tikzpicture}`
          : String.raw`\begin{tikzcd}A \arrow[r, "f"] & B\end{tikzcd}`;
      await pasteCode(page, authored);
      const frame = page.frameLocator(
        provider === "visual"
          ? 'iframe[title="TikZ visual editor"]'
          : 'iframe[title="Quiver diagram editor"]',
      );
      await editorReady(page);
      saveNextTo(join(
        await mkdtemp(join(tmpdir(), "workbench-render-save-")),
        `${provider}.tikz`,
      ));
      if (provider === "visual") {
        const bounds = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        await page.mouse.move(bounds.x + bounds.width * 0.35, bounds.y + bounds.height / 2);
        await page.mouse.down();
        await page.mouse.move(
          bounds.x + bounds.width * 0.35 + 100,
          bounds.y + bounds.height / 2 + 25,
          { steps: 12 },
        );
        await page.mouse.up();
        await page.evaluate(() => {
          const buttons = [...document.querySelectorAll("button")];
          buttons
            .find((button) => button.getAttribute("aria-label") === "Preview: right sidebar")!
            .click();
          document.querySelector<HTMLElement>('.document-bar [data-menu="title"] > button')!.click();
        });
      } else {
        await frame.locator(".vertex").nth(1).click();
        await frame.locator(".label-input").evaluate((input: HTMLInputElement) => {
          input.value = "Completed";
          input.dispatchEvent(new Event("input", { bubbles: true }));
          const buttons = [...window.parent.document.querySelectorAll("button")];
          buttons
            .find((button) => button.getAttribute("aria-label") === "Preview: right sidebar")!
            .click();
          window.parent.document.querySelector<HTMLElement>('.document-bar [data-menu="title"] > button')!.click();
        });
      }
      await barMenuItem("Save As…").click();
      await chooseFile("save");
      await expect.poll(() => existsSync(diagramPath)).toBe(true);
      const browserWindow = await execute(
        "xdotool",
        ["search", "--onlyvisible", "--class", "chromium"],
        { env: desktopEnv },
      );
      await execute(
        "xdotool",
        ["windowfocus", "--sync", browserWindow.stdout.trim().split("\n")[0]],
        { env: desktopEnv },
      );
      await page.bringToFront();
      await page.locator(".document-bar").click({ position: { x: 3, y: 3 } });
      const saved = await readFile(diagramPath, "utf8");
      assert.match(saved, provider === "visual" ? /workbench-ink:/ : /Completed/);

      const later = authored.replace(
        provider === "visual" ? "(2,1)" : "B",
        provider === "visual" ? "(8,6)" : "HostAuthored",
      );
      await pasteCode(page, later);
      await copyTikz();
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(later);
      await page.keyboard.press("Control+s");
      await expect.poll(() => readFile(diagramPath, "utf8")).toBe(later);
    }
  });
});
