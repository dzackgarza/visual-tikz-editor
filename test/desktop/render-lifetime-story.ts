import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { z } from "zod";
import { createRenderProcessFixture } from "../render-process-fixture";
import { DesktopApp } from "./package";

export function renderLifetimeStories(modes: ("orphan" | "resist" | "finite")[]): void {
  describe("render process lifetime in the packaged desktop", function () {
    this.timeout(120_000);

    for (const mode of modes) {
      it("supervises a " + mode + " converter group through Render", async function () {
        const fixture = await createRenderProcessFixture();
        let app: DesktopApp | undefined;
        try {
          const file = join(fixture.home, "figure.tikz");
          await writeFile(file, "\\begin{tikzpicture}\n\\draw (0,0) circle (1cm);\n\\end{tikzpicture}\n");
          app = await DesktopApp.start({ args: [file], env: fixture.env });
          await app.enterWindow();
          const window = app;
          const status = () => window.script(z.string(), 'return document.querySelector(".tikz-view-status")?.textContent ?? "";');
          const error = () => window.script(z.string(), 'return document.querySelector(".tikz-compiler-preview-error")?.textContent ?? "";');
          const svg = () => window.script(z.string().nullable(), 'return document.querySelector(".tikz-compiler-preview-figure")?.getAttribute("data-svg-path") ?? null;');
          await expect.poll(() => window.script(z.boolean(), 'return !!document.querySelector(\'[aria-label="Preview: right sidebar"]\');'), { timeout: 40_000 }).toBe(true);
          await app.press("Preview: right sidebar");
          await expect.poll(status, { timeout: 40_000 }).toContain("Up to date");
          const lastGood = await svg();
          assert.ok(lastGood);
          await writeFile(fixture.modeFile, mode);
          await app.press("Rebuild TikZ preview");
          await expect.poll(() => existsSync(fixture.pidFile)).toBe(true);
          assert.equal(await svg(), lastGood);
          if (mode === "finite") {
            await expect.poll(status, { timeout: 40_000 }).toContain("Up to date");
            assert.ok(existsSync(fixture.finished), "reported success before finite child completed");
            assert.equal(await error(), "");
          } else {
            await expect.poll(error, { timeout: 40_000 }).toContain("timed out");
            assert.match(await error(), /converter stalled/);
            assert.equal(await svg(), lastGood);
          }
          await fixture.assertStopped();
        } finally {
          await app?.stop();
          await fixture.dispose();
        }
      });
    }
  });
}
