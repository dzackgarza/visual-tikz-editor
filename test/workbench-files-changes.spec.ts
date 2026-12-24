import { strict as assert } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "@playwright/test";
import {
  barMenuItem,
  chooseFile,
  copyTikz,
  diagramPath,
  fileMenu,
  page,
  saveNextTo,
  startServer,
  url,
  useNativeFiles,
  workbench,
} from "./native-files-story";
import { pasteCode } from "./tablet";

describe("standalone native file workflow", function () {
  useNativeFiles("files-changes");

  it("keeps both sources intact when an existing file changes on disk before the source editor Save shortcut", async function () {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    saveNextTo(join(await mkdtemp(join(tmpdir(), "workbench-save-conflict-")), "conflict.tikz"));
    await page.request.post(`${url}api/new`, { data: "tikzpicture" });
    await page.goto(url);
    await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
    const original = String.raw`\begin{tikzpicture}\draw (0,0) -- (1,1);\end{tikzpicture}`;
    await pasteCode(page, original);
    await fileMenu().click();
    await barMenuItem("Save As…").click();
    await chooseFile("save");
    await expect.poll(() => existsSync(diagramPath)).toBe(true);
    await expect.poll(() => readFile(diagramPath, "utf8")).toBe(original);
    await expect(page.locator(".tikz-standalone-status")).toContainText("Saved");

    const external = original.replace("(1,1)", "(2,2)");
    const edited = original.replace("(1,1)", "(3,3)");
    await writeFile(diagramPath, external, "utf8");
    await pasteCode(page, edited);
    await page.keyboard.press("Control+s");
    await expect(page.locator(".tikz-standalone-status")).toContainText("The file changed on disk");
    assert.equal(await readFile(diagramPath, "utf8"), external);
    await copyTikz();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(edited);
    await expect(page.locator(".tikz-standalone-status")).toContainText("The file changed on disk");
    await page.goto("about:blank");
    await workbench.stop();
    await startServer();
    await page.goto(url);
    await expect(fileMenu()).toHaveText("conflict.tikz");
    await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
    await expect.poll(() => page.locator(".cm-line").evaluateAll((lines) => lines.map((line) => line.textContent).join("\n"))).toBe(edited);
    await expect(page.locator(".tikz-standalone-status")).toContainText("The file changed on disk");
    assert.equal(await readFile(diagramPath, "utf8"), external);
  });

  it("titles an untitled window Unsaved Document, and a file's window with its name and a leading * while changes are unsaved", async function () {
    saveNextTo(join(await mkdtemp(join(tmpdir(), "workbench-title-")), "figure.tikz"));
    await page.request.post(`${url}api/new`, { data: "tikzpicture" });
    await page.goto(url);
    await expect(page).toHaveTitle("Unsaved Document - Visual TikZ Editor");
    await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
    const original = String.raw`\begin{tikzpicture}\draw (0,0) -- (1,1);\end{tikzpicture}`;
    await pasteCode(page, original);
    await expect(page.locator(".tikz-standalone-status")).toContainText("Recovery saved");
    await expect(page).toHaveTitle("Unsaved Document - Visual TikZ Editor");
    await fileMenu().click();
    await barMenuItem("Save As…").click();
    await chooseFile("save");
    await expect.poll(() => existsSync(diagramPath)).toBe(true);
    await expect.poll(() => readFile(diagramPath, "utf8")).toBe(original);
    await expect(page).toHaveTitle("figure.tikz - Visual TikZ Editor");
    await writeFile(diagramPath, original.replace("(1,1)", "(2,2)"), "utf8");
    await pasteCode(page, original.replace("(1,1)", "(3,3)"));
    await expect(page.locator(".tikz-standalone-status")).toContainText("The file changed on disk");
    await expect(page).toHaveTitle("*figure.tikz - Visual TikZ Editor");
  });

  it("autosaves an existing file and reopens its source and picture after interruption", async function () {
    saveNextTo(join(await mkdtemp(join(tmpdir(), "workbench-autosave-")), "autosaved.tikz"));
    await page.request.post(`${url}api/new`, { data: "tikzpicture" });
    await page.goto(url);
    await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
    const original = String.raw`\begin{tikzpicture}\draw (0,0) -- (1,1);\end{tikzpicture}`;
    const edited = original.replace("(1,1)", "(4,5)");
    await pasteCode(page, original);
    await fileMenu().click();
    await barMenuItem("Save As…").click();
    await chooseFile("save");
    await expect.poll(() => existsSync(diagramPath)).toBe(true);
    await expect.poll(() => readFile(diagramPath, "utf8")).toBe(original);
    await expect(page.locator(".tikz-standalone-status")).toContainText("Saved");
    await pasteCode(page, edited);
    await expect.poll(() => readFile(diagramPath, "utf8")).toBe(edited);
    await expect(page.locator(".tikz-standalone-status")).toHaveText("Saved");

    await page.goto("about:blank");
    await workbench.stop();
    await startServer();
    await page.goto(url);
    await expect(fileMenu()).toHaveText("autosaved.tikz");
    await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
    await expect.poll(() => page.locator(".cm-line").evaluateAll((lines) => lines.map((line) => line.textContent).join("\n"))).toBe(edited);
    await expect(page.frameLocator('iframe[title="TikZ visual editor"]').locator("path[data-source-id]")).toHaveCount(1);
    await expect(page.locator(".tikz-standalone-status")).toHaveText("Saved");
  });
});
