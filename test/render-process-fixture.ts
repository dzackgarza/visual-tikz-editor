import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export async function createRenderProcessFixture() {
  const home = await mkdtemp(path.join(tmpdir(), "tikz-render-lifetime-"));
  const bin = path.join(home, "bin");
  const pidFile = path.join(home, "child.pid");
  const scratchFile = path.join(home, "scratch");
  const modeFile = path.join(home, "mode");
  await cp(path.resolve("test/fixtures/tikz-data"), path.join(home, ".pandoc"), { recursive: true });
  await mkdir(bin);
  for (const tool of ["pdflatex", "pdf2svg"]) {
    await writeFile(path.join(bin, tool), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  }
  await writeFile(path.join(bin, "pandoc"), [
    "#!/bin/sh",
    'if [ "$1" = "--version" ]; then exit 0; fi',
    'cat >/dev/null',
    'if [ -f "$HOME/mode" ]; then',
    '  echo "$TMPDIR" > "$HOME/scratch"',
    '  echo "$$" > "$HOME/group.pid"',
    '  mode=$(cat "$HOME/mode")',
    '  if [ "$mode" = finite ]; then',
    '    (sleep 2; echo done > "$HOME/finished") </dev/null >/dev/null 2>&1 3>&- &',
    '  else',
    "    trap '' TERM",
    '    sleep 120 </dev/null >/dev/null 2>&1 3>&- &',
    '  fi',
    '  echo "$!" > "$HOME/child.pid"',
    '  if [ "$mode" != finite ]; then echo "converter stalled" >&2; fi',
    '  if [ "$mode" = resist ]; then wait; fi',
    'fi',
    "printf '%s\\n' '<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"20\" height=\"20\"><circle cx=\"10\" cy=\"10\" r=\"5\"/></svg>'",
  ].join("\n") + "\n", { mode: 0o755 });
  const env = { ...process.env, HOME: home, XDG_CACHE_HOME: path.join(home, "cache"), PATH: bin + ":" + process.env.PATH };
  const finished = path.join(home, "finished");
  async function assertStopped() {
    const pid = Number(await readFile(pidFile, "utf8"));
    if (existsSync("/proc/" + pid + "/stat")) {
      const stat = await readFile("/proc/" + pid + "/stat", "utf8");
      assert.match(stat.slice(stat.lastIndexOf(")") + 2), /^[ZX]/);
    }
    const scratch = (await readFile(scratchFile, "utf8")).trim();
    assert.ok(scratch && !existsSync(scratch));
  }
  async function dispose() {
    if (existsSync(pidFile)) {
      try { process.kill(Number(await readFile(pidFile, "utf8")), "SIGKILL"); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
    }
    await rm(home, { recursive: true, force: true });
  }
  return { home, env, pidFile, modeFile, finished, assertStopped, dispose };
}
