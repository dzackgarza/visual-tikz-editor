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
  fileMenu,
  page,
  saveNextTo,
  startServer,
  url,
  useNativeFiles,
  workbench,
} from "./native-files-story";
import { editorReady, pasteCode } from "./tablet";

describe("standalone native file workflow", function () {
  useNativeFiles("files-chooser");

  it("saves through the native chooser and reopens exact authored bytes after restarting", async function () {
    const authored = String.raw`\begin{tikzpicture}
% source survives a real native save and process restart
\draw[blue] (0,0) rectangle (3,2);
\end{tikzpicture}`;
    await page.goto(url);
    await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
    await expect(page.locator(".cm-content")).toBeVisible({ timeout: 30_000 });
    await pasteCode(page, authored);
    await fileMenu().click();
    await barMenuItem("Save As…").click();
    await chooseFile("save");
    await expect.poll(() => existsSync(diagramPath)).toBe(true);
    assert.equal(await readFile(diagramPath, "utf8"), authored);
    await expect(page.locator(".tikz-standalone-status")).toContainText("Saved");
    await page.goto("about:blank");
    await workbench.stop();
    await startServer();
    await page.goto(url);
    await expect(fileMenu()).toHaveText("authored.tikz");
    await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
    assert.equal(
      await page
        .locator(".cm-line")
        .evaluateAll((lines) => lines.map((line) => line.textContent).join("\n")),
      authored,
    );
    await expect(
      page.frameLocator('iframe[title="TikZ visual editor"]').locator("path[data-source-id]"),
    ).toHaveCount(1);
    await editorReady(page);
    const frame = page.frameLocator('iframe[title="TikZ visual editor"]');
    const bounds = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
    await page.mouse.move(bounds.x + bounds.width * 0.35, bounds.y + bounds.height * 0.65);
    await page.mouse.down();
    await page.mouse.move(
      bounds.x + bounds.width * 0.35 + 100,
      bounds.y + bounds.height * 0.65 + 30,
      { steps: 12 },
    );
    await page.mouse.up();
    await page.keyboard.press("Control+s");
    await expect.poll(() => readFile(diagramPath, "utf8")).toContain("workbench-ink:");
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await copyTikz();
    const edited = await readFile(diagramPath, "utf8");
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(edited);
    await expect(page.locator(".tikz-standalone-status")).toContainText("Saved");
    await fileMenu().click();
    await barMenuItem("Open…").click();
    const dialog = await execute(
      "xdotool",
      ["search", "--sync", "--onlyvisible", "--class", "zenity"],
      { env: desktopEnv, timeout: 10000 },
    );
    await execute("xdotool", ["windowfocus", "--sync", dialog.stdout.trim().split("\n").at(-1)!], {
      env: desktopEnv,
    });
    const cancelled = page.waitForResponse((response) => response.url().endsWith("/api/open"));
    await execute("xdotool", ["key", "--clearmodifiers", "Escape"], { env: desktopEnv });
    assert.equal((await cancelled).status(), 204);
    await expect(page.locator(".tikz-standalone-status")).toContainText("Saved");
    assert.equal(await readFile(diagramPath, "utf8"), edited);
    await pasteCode(page, String.raw`\begin{tikzcd}A \arrow[r, "f"] & B\end{tikzcd}`);
    const quiver = page.frameLocator('iframe[title="Quiver diagram editor"]');
    await quiver.locator(".vertex").nth(1).click();
    await quiver.locator(".label-input").fill("C");
    await quiver.locator(".label-input").press("Control+s");
    await expect.poll(() => readFile(diagramPath, "utf8")).toMatch(/\\begin\{tikzcd\}[\s\S]*\bC\b/);
    await copyTikz();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(await readFile(diagramPath, "utf8"));
  });

  it("saves the completed Quiver edit when its Save shortcut arrives before Quiver's change notification", async function () {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const copiesSavedFile = async (): Promise<void> => {
      const saved = await readFile(diagramPath, "utf8");
      await copyTikz();
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(saved);
    };
    saveNextTo(join(await mkdtemp(join(tmpdir(), "workbench-quiver-save-")), "quiver.tikz"));
    await page.request.post(`${url}api/new`, { data: "tikzcd" });
    await page.goto(url);
    await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
    await pasteCode(page, String.raw`\begin{tikzcd}A \arrow[r] & B\end{tikzcd}`);
    const quiver = page.frameLocator('iframe[title="Quiver diagram editor"]');
    await expect(quiver.locator(".vertex")).toHaveCount(2, { timeout: 30_000 });
    await quiver.locator(".vertex").nth(1).click();
    await quiver.locator(".label-input").evaluate((input: HTMLInputElement) => {
      input.value = "Completed";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "s", code: "KeyS", ctrlKey: true, bubbles: true }),
      );
    });
    await chooseFile("save");
    await expect.poll(() => existsSync(diagramPath)).toBe(true);
    const browserWindow = await execute("xdotool", ["search", "--onlyvisible", "--class", "chromium"], {
      env: desktopEnv,
    });
    await execute("xdotool", ["windowfocus", "--sync", browserWindow.stdout.trim().split("\n")[0]], {
      env: desktopEnv,
    });
    await page.bringToFront();
    await page.locator(".document-bar").click({ position: { x: 3, y: 3 } });
    assert.match(await readFile(diagramPath, "utf8"), /Completed/);
    await copiesSavedFile();

    await quiver.locator(".vertex").nth(1).click();
    await quiver.locator(".label-input").fill("Subsequent");
    await quiver.locator(".label-input").press("Control+s");
    await expect.poll(() => readFile(diagramPath, "utf8")).toContain("Subsequent");
    await copiesSavedFile();

    const newer = String.raw`\begin{tikzcd}SourcePane \arrow[r] & Newer\end{tikzcd}`;
    await pasteCode(page, newer);
    await expect(quiver.locator(".vertex").first()).toContainText("SourcePane");
    await quiver.locator(".vertex").nth(1).click();
    await quiver.locator(".label-input").fill("Resumed");
    await quiver.locator(".label-input").press("Control+s");
    await expect.poll(() => readFile(diagramPath, "utf8")).toContain("Resumed");
    assert.match(await readFile(diagramPath, "utf8"), /SourcePane/);
    await copiesSavedFile();
  });
});
