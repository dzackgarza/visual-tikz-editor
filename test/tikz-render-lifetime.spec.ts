import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { chromium, expect } from "@playwright/test";
import { createRenderProcessFixture } from "./render-process-fixture";
import { buildWorkbench, editorReady, pasteCode, startWorkbench, WEEKLY } from "./tablet";

// The story waits for the renderer's whole time limit, so the weekly run has it. A push keeps its two
// claims: @dzack/tikz-render stops a converter group at a short limit in its own tests, and
// tikz-live-preview.spec.ts keeps the last good figure when a render fails.
describe("render process lifetime through the standalone page", function () {
  this.timeout(120_000);

  if (!WEEKLY) {
    return;
  }

  before(async function () {
    await buildWorkbench();
  });

  it("retains the last good SVG until the converter group has stopped, including a child whose leader exited", async function () {
    const fixture = await createRenderProcessFixture();
    const { pidFile, modeFile } = fixture;
    const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
    const workbench = await startWorkbench(fixture.env);
    try {
      const page = await browser.newPage({ viewport: { width: 768, height: 1024 } });
      await page.goto(workbench.url);
      await editorReady(page);
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      const valid = "\\begin{tikzpicture}\\draw (0,0) circle (1cm);\\end{tikzpicture}";
      await pasteCode(page, valid);
      await page.getByRole("button", { name: "Preview: right sidebar", exact: true }).click();
      await expect(page.locator(".tikz-view-status")).toContainText("Up to date", { timeout: 40_000 });
      const lastGood = await page.locator(".tikz-compiler-preview-figure").getAttribute("data-svg-path");
      assert.ok(lastGood);
      await writeFile(modeFile, "orphan");
      const changed = valid.replace("1cm", "2cm");
      const response = page.waitForResponse(r => r.url().endsWith("/api/render") && r.request().method() === "POST", { timeout: 40_000 });
      await pasteCode(page, changed);
      await expect.poll(() => existsSync(pidFile)).toBe(true);
      assert.equal(await page.locator(".tikz-compiler-preview-figure").getAttribute("data-svg-path"), lastGood);
      const result = await (await response).json();
      assert.equal(result.kind, "render-timeout", JSON.stringify(result));
      assert.equal(result.timeoutMs, 30_000);
      await fixture.assertStopped();
      await expect(page.locator(".tikz-compiler-preview-error")).toContainText("timed out");
      await expect(page.locator(".tikz-compiler-preview-error")).toContainText("converter stalled");
      assert.equal(await page.locator(".tikz-compiler-preview-figure").getAttribute("data-svg-path"), lastGood);
    } finally {
      await browser.close();
      await workbench.stop();
      await fixture.dispose();
    }
  });
});
