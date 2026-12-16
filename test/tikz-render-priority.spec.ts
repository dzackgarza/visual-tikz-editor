import { strict as assert } from "assert";
import { spawnSync } from "child_process";
import { existsSync } from "fs";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "fs/promises";
import { randomBytes } from "crypto";
import { tmpdir } from "os";
import path from "path";
import {
  renderTikz,
  type TikzRenderPriority,
  type TikzRenderResult,
} from "@dzack/tikz-render/tikz-render";

const TIKZ_ASSET_DIR = path.join(__dirname, "fixtures", "tikz-data");
const TIKZ_TEMPLATE = path.join(TIKZ_ASSET_DIR, "templates/standalone-tikz.tex");

function toolPresent(tool: string): boolean {
  return spawnSync("which", [tool]).status === 0;
}

function hostToolPath(tool: string): string {
  const found = spawnSync("which", [tool], { encoding: "utf8" });
  assert.strictEqual(found.status, 0, `${tool} is on the PATH of the test process`);
  return found.stdout.trim();
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForFile(file: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!existsSync(file)) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${file}`);
    await delay(25);
  }
}

/**
 * The export path holds the shared renderer with `background` priority while
 * each figure is rendered. A preview requested during that work must overtake
 * already queued export renders: an export of a long document must not keep
 * the interactive preview waiting for every remaining figure.
 */
describe("standalone render priority", function () {
  it("serves a new preview ahead of an already queued background export render", async function () {
    if (!toolPresent("pdflatex") || !toolPresent("pdf2svg") || !toolPresent("pandoc")) {
      this.skip();
      return;
    }

    const root = await mkdtemp(path.join(tmpdir(), "tikz-render-priority-"));
    try {
      const bin = path.join(root, "bin");
      const cacheDir = path.join(root, "cache");
      const slowRequest = path.join(root, "slow-request");
      const converterStarted = path.join(root, "converter-started");
      await mkdir(bin);
      await mkdir(cacheDir);

      const realPandoc = hostToolPath("pandoc");
      const wrapper = path.join(bin, "pandoc");
      await writeFile(
        wrapper,
        [
          "#!/bin/sh",
          "for arg do",
          '  if [ "$arg" = "--version" ]; then',
          `    exec "${realPandoc}" "$@"`,
          "  fi",
          "done",
          `if [ -e "${slowRequest}" ]; then`,
          `  : > "${converterStarted}"`,
          "  sleep 2",
          "fi",
          `exec "${realPandoc}" "$@"`,
          "",
        ].join("\n"),
        { mode: 0o755 },
      );
      await chmod(wrapper, 0o755);
      await writeFile(slowRequest, "");

      const config = {
        tikzAssetDir: TIKZ_ASSET_DIR,
        templatePath: TIKZ_TEMPLATE,
        cacheDir,
        env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}` },
        timeoutMs: 30_000,
      };
      const request = (nonce: string) => ({
        source: `\\begin{tikzcd}\n% ${nonce}\nA \\arrow[r] & B\n\\end{tikzcd}`,
        kind: "raw" as const,
        language: "tikzcd" as const,
        docPath: "",
      });

      const settlement: string[] = [];
      const settle = async (label: string, priority: TikzRenderPriority, nonce: string) => {
        const result: TikzRenderResult = await renderTikz(request(nonce), config, priority);
        assert.ok(result.ok, `${label} rendered successfully: ${JSON.stringify(result)}`);
        settlement.push(label);
      };

      // The first export render holds the one render turn in a converter that
      // is still running. Both later renders are submitted while it is held.
      const held = settle("held-export", "background", randomBytes(8).toString("hex"));
      await waitForFile(converterStarted, 10_000);
      await rm(slowRequest, { force: true });
      const queued = settle("queued-export", "background", randomBytes(8).toString("hex"));
      await delay(50);
      const preview = settle("preview", "preview", randomBytes(8).toString("hex"));

      await Promise.all([held, queued, preview]);

      assert.deepStrictEqual(
        settlement,
        ["held-export", "preview", "queued-export"],
        "a preview requested during a background export overtakes an already queued export figure",
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
