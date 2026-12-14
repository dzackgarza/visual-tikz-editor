import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, expect } from "@playwright/test";
import { buildWorkbench, editorReady, pasteCode, startWorkbench } from "./tablet";

describe("render process lifetime through the standalone page", function () {
  this.timeout(120_000);

  before(async function () {
    await buildWorkbench();
  });

  it("retains the last good SVG until the converter group has stopped, including a child whose leader exited", async function () {
    const home = await mkdtemp(path.join(tmpdir(), "tikz-render-lifetime-"));
    const bin = path.join(home, "bin");
    const pidFile = path.join(home, "child.pid");
    const scratchFile = path.join(home, "scratch");
    const modeFile = path.join(home, "hang");
    await cp(path.resolve("test/fixtures/tikz-data"), path.join(home, ".pandoc"), { recursive: true });
    await mkdir(bin);
    for (const tool of ["pdflatex", "pdf2svg"]) {
      await writeFile(path.join(bin, tool), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    }
    await writeFile(path.join(bin, "pandoc"), [
      "#!/bin/sh",
      'if [ "$1" = "--version" ]; then exit 0; fi',
      'cat >/dev/null',
      'if [ -f "$HOME/hang" ]; then',
      '  echo "$TMPDIR" > "$HOME/scratch"',
      '  echo "$$" > "$HOME/group.pid"',
      "  trap '' TERM",
      '  sleep 120 </dev/null >/dev/null 2>&1 3>&- &',
      '  echo "$!" > "$HOME/child.pid"',
      '  echo "converter stalled" >&2',
      'fi',
      "printf '%s\\n' '<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"20\" height=\"20\"><circle cx=\"10\" cy=\"10\" r=\"5\"/></svg>'",
    ].join("\n") + "\n", { mode: 0o755 });
    const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
    const workbench = await startWorkbench({ ...process.env, HOME: home, XDG_CACHE_HOME: path.join(home, "cache"), PATH: bin + ":" + process.env.PATH });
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
      await writeFile(modeFile, "");
      const changed = valid.replace("1cm", "2cm");
      const response = page.waitForResponse(r => r.url().endsWith("/api/render") && r.request().method() === "POST", { timeout: 40_000 });
      await pasteCode(page, changed);
      await expect.poll(() => existsSync(pidFile)).toBe(true);
      assert.equal(await page.locator(".tikz-compiler-preview-figure").getAttribute("data-svg-path"), lastGood);
      const result = await (await response).json();
      assert.equal(result.kind, "render-timeout", JSON.stringify(result));
      assert.equal(result.timeoutMs, 30_000);
      const pid = Number(await readFile(pidFile, "utf8"));
      if (existsSync("/proc/" + pid + "/stat")) {
        const stat = await readFile("/proc/" + pid + "/stat", "utf8");
        assert.match(stat.slice(stat.lastIndexOf(")") + 2), /^[ZX]/);
      }
      const scratch = (await readFile(scratchFile, "utf8")).trim();
      assert.ok(scratch && !existsSync(scratch));
      await expect(page.locator(".tikz-compiler-preview-error")).toContainText("timed out");
      await expect(page.locator(".tikz-compiler-preview-error")).toContainText("converter stalled");
      assert.equal(await page.locator(".tikz-compiler-preview-figure").getAttribute("data-svg-path"), lastGood);
    } finally {
      if (existsSync(pidFile)) {
        try { process.kill(Number(await readFile(pidFile, "utf8")), "SIGKILL"); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
      }
      await browser.close();
      await workbench.stop();
      await rm(home, { recursive: true, force: true });
    }
  });
});
