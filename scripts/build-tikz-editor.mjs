#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fork = path.join(root, "vendor", "tikz-editor", "fork");
const output = path.join(root, "vendor", "tikz-editor", "src");
const stamp = path.join(root, "vendor", "tikz-editor", ".built");
const embed = path.join(root, "vendor", "tikz-editor", "embed");

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function run(command, args) {
  execFileSync(command, args, { cwd: fork, stdio: "inherit" });
}

git(["submodule", "update", "--init", "vendor/tikz-editor/fork"], root);
await rm(embed, { force: true });
await symlink(path.join("fork", "apps", "zettlr-embed"), embed);
const commit = git(["rev-parse", "HEAD"], fork);
const clean = git(["status", "--porcelain"], fork) === "";
const built = existsSync(stamp) && existsSync(output) ? (await readFile(stamp, "utf8")).trim() : "";

if (clean && built === commit) {
  console.log(`The TikZ Editor bundle of ${commit} is current.`);
} else {
  run("bun", ["install", "--frozen-lockfile"]);
  run("bun", ["run", "build:workbench"]);
  await rm(stamp, { force: true });
  await rm(output, { recursive: true, force: true });
  await cp(path.join(fork, "apps", "zettlr-embed", "dist"), output, { recursive: true });
  if (clean) await writeFile(stamp, `${commit}\n`);
  console.log(`Built the TikZ Editor bundle of ${commit}${clean ? "" : " with uncommitted changes"}.`);
}
