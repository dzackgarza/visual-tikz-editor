import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MCR } from "monocart-coverage-reports";

const repoRoot = process.cwd();
const distRoot = path.join(repoRoot, "standalone", "dist");

const nodeCoverageDir = await mkdtemp(path.join(tmpdir(), "tikz-workbench-v8-node-"));
const browserCoverageDir = await mkdtemp(path.join(tmpdir(), "tikz-workbench-v8-browser-"));

// The logic tests give no coverage of this repository, and a shard of the stories leaves them to the CI part "logic".
const logic =
  process.env.QC_TEST_SHARD === undefined
    ? spawnSync("bun", ["run", "test:logic"], { stdio: "inherit" })
    : { status: 0 };
const suite =
  logic.status === 0
    ? spawnSync("bun", ["run", "test:browser"], {
        stdio: "inherit",
        env: {
          ...process.env,
          NODE_V8_COVERAGE: nodeCoverageDir,
          NODE_OPTIONS: "--enable-source-maps",
          TIKZ_WORKBENCH_V8_COVERAGE: browserCoverageDir,
        },
      })
    : logic;

async function megabytes(directory) {
  const files = await readdir(directory);
  const sizes = await Promise.all(files.map(async (file) => (await stat(path.join(directory, file))).size));
  return `${files.length} files, ${Math.round(sizes.reduce((sum, size) => sum + size, 0) / 1e6)} MB`;
}
console.log(`Coverage input: Node ${await megabytes(nodeCoverageDir)}; browser ${await megabytes(browserCoverageDir)}`);

function repoRelative(source) {
  const absolute = source.startsWith("file:") ? fileURLToPath(source) : source;
  return path.isAbsolute(absolute) ? path.relative(repoRoot, absolute) : absolute;
}

const report = MCR({
  name: "tikz-workbench",
  outputDir: "coverage",
  reports: ["console-summary"],
  lcov: true,
  clean: true,
  baseDir: repoRoot,
  entryFilter(entry) {
    const url = new URL(entry.url);
    if (url.protocol === "file:") {
      const file = fileURLToPath(url);
      return file.startsWith(`${repoRoot}${path.sep}`) && !file.includes(`${path.sep}node_modules${path.sep}`);
    }
    return url.pathname.startsWith("/assets/") && url.pathname.endsWith(".js");
  },
  async sourceMapResolver(url) {
    const mapPath = path.join(distRoot, new URL(url).pathname);
    const map = JSON.parse(await readFile(mapPath, "utf8"));
    map.sources = map.sources.map((source) =>
      path.relative(repoRoot, path.resolve(path.dirname(mapPath), source)),
    );
    return map;
  },
  sourcePath: repoRelative,
  sourceFilter(sourcePath) {
    return /^(src|standalone)\//u.test(repoRelative(sourcePath));
  },
});

await report.addFromDir(nodeCoverageDir);
for (const file of await readdir(browserCoverageDir)) {
  await report.add(JSON.parse(await readFile(path.join(browserCoverageDir, file), "utf8")));
}
await report.generate();
process.exit(suite.status ?? 1);
