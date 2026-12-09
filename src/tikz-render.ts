
import { spawn } from "child_process";
import { createHash } from "crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { TEX_COMMAND_DECLARATION_RE } from "./tex-command-declarations";

const TIKZ_FILTER_PATH = "filters/tikzcd.lua";

export const TIKZ_RENDER_PROTOCOL = 3;
const TIKZ_RENDER_PROTOCOL_RE = /^(?:local|--) ZETTLR_TIKZ_RENDER_PROTOCOL[ \t]*=[ \t]*(\d+)[ \t]*\r?$/m;

function hasTikzFilter(dataDir: string): boolean {
  return existsSync(path.join(dataDir, TIKZ_FILTER_PATH));
}

export function tikzRenderProtocolVersion(dataDir: string): number | undefined {
  const filterPath = path.join(dataDir, "filters", "tikzcd.lua");
  if (!existsSync(filterPath)) {
    return undefined;
  }
  const match = TIKZ_RENDER_PROTOCOL_RE.exec(readFileSync(filterPath, "utf8"));
  return match === null ? undefined : Number(match[1]);
}

function assertSupportedTikzDataDir(dataDir: string, label: string): void {
  if (!hasTikzFilter(dataDir)) {
    throw new Error(`${label} ${dataDir} is missing ` + TIKZ_FILTER_PATH);
  }
  const protocol = tikzRenderProtocolVersion(dataDir);
  if (protocol !== TIKZ_RENDER_PROTOCOL) {
    throw new Error(
      `${label} ${dataDir} uses TikZ renderer protocol ${protocol === undefined ? "unknown" : protocol}, ` +
        `but the TikZ workbench requires protocol ${TIKZ_RENDER_PROTOCOL}. Update the TikZ filter files in that directory.`,
    );
  }
}

export function resolveTikzDataDir(configuredDir: string, homeDir: string): string {
  if (configuredDir !== "") {
    assertSupportedTikzDataDir(configuredDir, "Configured TikZ data directory");
    return configuredDir;
  }

  const userPandocDir = path.join(homeDir, ".pandoc");
  if (hasTikzFilter(userPandocDir)) {
    assertSupportedTikzDataDir(userPandocDir, "Shared Pandoc data tree");
    return userPandocDir;
  }

  throw new Error(
    `TikZ rendering requires the shared Pandoc data tree ${userPandocDir} to contain ` +
      TIKZ_FILTER_PATH +
      "; the workbench does not substitute a private filter copy for missing shared Pandoc configuration.",
  );
}

export function resolveTikzTemplatePath(homeDir: string): string {
  const templatePath = path.join(homeDir, ".pandoc", "templates", "standalone-tikz.tex");
  if (!existsSync(templatePath)) {
    throw new Error(
      `TikZ live preview requires the owned template ${templatePath}; ` +
        "create/restore ~/.pandoc/templates/standalone-tikz.tex so packages and user macros have one source of truth.",
    );
  }
  return templatePath;
}

const TEX_INPUT_RE = /\\(?:input|include)\s*\{([^}]+)\}/gu;
const TEX_PACKAGE_RE = /\\(?:usepackage|RequirePackage)(?:\[[^\]]*\])?\s*\{([^}]+)\}/gu;
const QUIVER_SIMPLE_COMMAND_RE =
  /^\\(?:newcommand|renewcommand|providecommand)\*?\s*(?:\{\s*)?\\([A-Za-z@]+)\s*\}?\s*(?:\[(\d+)\])?\s*\{(.*)\}\s*$/u;
const QUIVER_SIMPLE_OPERATOR_RE =
  /^\\DeclareMathOperator(\*?)\s*(?:\{\s*)?\\([A-Za-z@]+)\s*\}?\s*\{(.*)\}\s*$/u;

function localTexFileIndex(root: string): string[] {
  const result: string[] = [];
  if (!existsSync(root)) {
    return result;
  }
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(absolute);
      } else if (entry.isFile() && /\.(?:tex|sty|cls)$/iu.test(entry.name)) {
        result.push(absolute);
      }
    }
  };
  visit(root);
  return result;
}

function resolveLocalTexReference(
  reference: string,
  extension: ".tex" | ".sty",
  currentDirectory: string,
  roots: string[],
  index: string[],
): string[] {
  const normalized = reference.trim();
  if (normalized === "" || normalized.includes("$")) {
    return [];
  }
  const withExtension = path.extname(normalized) === "" ? `${normalized}${extension}` : normalized;
  const direct = [
    path.resolve(currentDirectory, withExtension),
    ...roots.map((root) => path.resolve(root, withExtension)),
  ].filter((candidate) => existsSync(candidate) && statSync(candidate).isFile());
  if (direct.length > 0) {
    return [...new Set(direct)];
  }

  const suffix = withExtension.replaceAll("\\", "/").replace(/^\.\//u, "");
  const basename = path.basename(withExtension);
  return index.filter((candidate) => {
    const unix = candidate.replaceAll("\\", "/");
    return unix.endsWith(`/${suffix}`) || path.basename(candidate) === basename;
  });
}

interface TikzTemplateSource {
  filePath: string;
  source: string;
}

function tikzTemplateSources(templatePath: string): TikzTemplateSource[] {
  const pandocRoot = path.dirname(path.dirname(templatePath));
  const stylesRoot = path.join(pandocRoot, "styles");
  const templatesRoot = path.dirname(templatePath);
  const roots = [stylesRoot, templatesRoot];
  const index = [...localTexFileIndex(stylesRoot), ...localTexFileIndex(templatesRoot)];
  const queue = [templatePath];
  const visited = new Set<string>();
  const sources: TikzTemplateSource[] = [];

  while (queue.length > 0) {
    const filePath = queue.shift()!;
    const resolvedFile = path.resolve(filePath);
    if (visited.has(resolvedFile) || !existsSync(resolvedFile)) {
      continue;
    }
    visited.add(resolvedFile);
    const source = readFileSync(resolvedFile, "utf8");
    sources.push({ filePath: resolvedFile, source });

    for (const match of source.matchAll(TEX_INPUT_RE)) {
      queue.push(
        ...resolveLocalTexReference(match[1], ".tex", path.dirname(resolvedFile), roots, index),
      );
    }
    for (const match of source.matchAll(TEX_PACKAGE_RE)) {
      for (const packageName of match[1]
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean)) {
        queue.push(
          ...resolveLocalTexReference(
            packageName,
            ".sty",
            path.dirname(resolvedFile),
            roots,
            index,
          ),
        );
      }
    }
  }

  return sources;
}

export function tikzTemplateDependencyHash(templatePath: string): string {
  const pandocRoot = path.dirname(path.dirname(templatePath));
  const sources = tikzTemplateSources(templatePath)
    .map(({ filePath, source }) => ({
      relativePath: path.relative(pandocRoot, filePath).replaceAll(path.sep, "/"),
      source,
    }))
    .sort((a, b) => a.relativePath.localeCompare(b.relativePath));

  const hash = createHash("sha1");
  for (const entry of sources) {
    hash.update(entry.relativePath);
    hash.update("\0");
    hash.update(entry.source);
    hash.update("\0");
  }
  return hash.digest("hex");
}

export function tikzTemplateCommands(templatePath: string): string[] {
  const commands = new Set<string>();
  for (const { source } of tikzTemplateSources(templatePath)) {
    for (const match of source.matchAll(TEX_COMMAND_DECLARATION_RE)) {
      const name = match[1] ?? match[2] ?? match[3];
      if (name !== undefined) {
        commands.add(`\\${name}`);
      }
    }
  }

  return [...commands].sort((a, b) => a.localeCompare(b));
}

export interface TikzTemplateCompletion {
  label: string;
  argumentCount?: number;
  declaration?: string;
  sourceFile?: string;
}

function declarationArgumentCount(line: string, label: string): number | undefined {
  if (/\\DeclareMathOperator\*?/u.test(line) || /\\let\s*/u.test(line)) {
    return 0;
  }

  const newCommand =
    /\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand)\*?[^\n]*?\[(\d+)\]/u.exec(
      line,
    );
  if (newCommand !== null) {
    return Number(newCommand[1]);
  }

  if (/\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand)\*?/u.test(line)) {
    return 0;
  }

  if (/\\(?:def|gdef|edef|xdef)\s*/u.test(line)) {
    const commandAt = line.indexOf(label);
    const afterName = commandAt === -1 ? line : line.slice(commandAt + label.length);
    const parameterPrefix = afterName.split("{", 1)[0];
    const params = [...parameterPrefix.matchAll(/#([1-9])/gu)].map((match) => Number(match[1]));
    return params.length === 0 ? 0 : Math.max(...params);
  }

  return undefined;
}

export function tikzTemplateCompletions(templatePath: string): TikzTemplateCompletion[] {
  const completions = new Map<string, TikzTemplateCompletion>();
  for (const { filePath, source } of tikzTemplateSources(templatePath)) {
    for (const match of source.matchAll(TEX_COMMAND_DECLARATION_RE)) {
      const name = match[1] ?? match[2] ?? match[3];
      if (name === undefined) {
        continue;
      }
      const label = `\\${name}`;
      const index = match.index;
      const lineStart = source.lastIndexOf("\n", Math.max(0, index - 1)) + 1;
      const nextNewline = source.indexOf("\n", index);
      const lineEnd = nextNewline === -1 ? source.length : nextNewline;
      const declaration = source.slice(lineStart, lineEnd).trim();
      completions.set(label, {
        label,
        argumentCount: declarationArgumentCount(declaration, label),
        declaration: declaration === "" ? undefined : declaration,
        sourceFile: filePath,
      });
    }
  }
  return [...completions.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export function tikzTemplateQuiverMacros(templatePath: string): Record<string, string> {
  const macros: Record<string, string> = {};
  for (const { source } of tikzTemplateSources(templatePath)) {
    for (const rawLine of source.split(/\r?\n/u)) {
      const line = rawLine.trim();
      if (line === "" || line.startsWith("%")) {
        continue;
      }

      const command = QUIVER_SIMPLE_COMMAND_RE.exec(line);
      if (command !== null) {
        macros[`\\${command[1]}`] = command[3];
        continue;
      }

      const operator = QUIVER_SIMPLE_OPERATOR_RE.exec(line);
      if (operator !== null) {
        macros[`\\${operator[2]}`] = `\\operatorname${operator[1]}{${operator[3]}}`;
      }
    }
  }
  return macros;
}

export type TikzCompletionIPCResponse = ReturnType<typeof tikzTemplateCompletions>;

export interface TikzRenderRequest {
  source: string;
  kind: "raw" | "fence";
  language: "tikz" | "tikzcd";
  docPath: string;
  cachePolicy?: "use" | "refresh";
}

export interface TikzRenderConfig {
  tikzAssetDir: string;
  templatePath: string;
  cacheDir: string;
  figuresSourceDir?: string;
  env: NodeJS.ProcessEnv;
}

export interface TikzCompileError {
  line: number;
  message: string;
  sourceLine: string;
}

export function latexBaseFontSizePt(latexSource: string): number {
  const documentClass = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{[^}]+\}/.exec(latexSource);
  if (documentClass === null) {
    return 10;
  }
  const pointSize = documentClass[1]
    ?.split(",")
    .map((option) => option.trim())
    .find((option) => /^\d+(?:\.\d+)?pt$/.test(option));
  if (pointSize === undefined) {
    return 10;
  }
  const parsed = Number(pointSize.slice(0, -2));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 10;
}

function requestBaseFontSizePt(request: TikzRenderRequest, config: TikzRenderConfig): number {
  const isFullDocument =
    request.kind === "fence" &&
    request.language === "tikz" &&
    /\\documentclass/.test(request.source) &&
    /\\begin\s*\{document\}/.test(request.source);
  const latexSource = isFullDocument ? request.source : readFileSync(config.templatePath, "utf8");
  return latexBaseFontSizePt(latexSource);
}

export type TikzRenderResult =
  | {
      ok: true;
      html: string;
      svg: string;
      svgPath: string;
      texFontSizePt: number;
    }
  | { ok: false; kind: "missing-tools"; missing: string[] }
  | { ok: false; kind: "toolchain-probe-failed"; tool: string; code: string }
  | { ok: false; kind: "compile-error"; errors: TikzCompileError[]; log: string }
  | { ok: false; kind: "pandoc-error"; log: string }
  | { ok: false; kind: "render-terminated"; signal: NodeJS.Signals; log: string };

type PandocProcessOutcome =
  | { ended: "exit"; code: number; stdout: string; stderr: string }
  | { ended: "signal"; signal: NodeJS.Signals; stdout: string; stderr: string };

const REQUIRED_TOOLS = ["pandoc", "pdflatex", "pdf2svg"];

const ERROR_MARKER_RE = /^\[tikzcd-figure-error\] (\d+)\|([^|]*)\|(.*)$/;

type ToolProbe =
  | { status: "available" }
  | { status: "absent" }
  | { status: "probe-failed"; code: string };

async function probeTool(tool: string, env: NodeJS.ProcessEnv): Promise<ToolProbe> {
  return await new Promise<ToolProbe>((resolve, reject) => {
    const probe = spawn(tool, ["--version"], { env, stdio: "ignore" });
    probe.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === undefined) {
        reject(
          new Error(
            `tikz-render: probing ${tool} emitted a child-process error carrying no errno code ` +
              `(message=${error.message}). Node reports a failure to spawn as a SystemError whose code ` +
              'names the cause; the probe classifies ENOENT as "not installed" and every other code as a ' +
              "failed probe, and cannot classify an error with no code at all.",
          ),
        );
        return;
      }
      resolve(
        error.code === "ENOENT"
          ? { status: "absent" }
          : { status: "probe-failed", code: error.code },
      );
    });
    probe.once("spawn", () => {
      probe.kill();
      resolve({ status: "available" });
    });
  });
}

const availableTools = new Map<string, Promise<ToolProbe>>();

async function probeToolOnce(tool: string, env: NodeJS.ProcessEnv): Promise<ToolProbe> {
  if (env.PATH === undefined) {
    throw new Error(
      `tikz-render: the render environment has no PATH, so ${tool} cannot be found in it.`,
    );
  }
  const key = `${env.PATH}\0${tool}`;
  const known = availableTools.get(key);
  if (known !== undefined) {
    return await known;
  }
  const probe = probeTool(tool, env);
  availableTools.set(key, probe);
  try {
    const result = await probe;
    if (result.status !== "available") {
      availableTools.delete(key);
    }
    return result;
  } catch (error) {
    availableTools.delete(key);
    throw error;
  }
}

function assertExitedWithCode(
  code: number | null,
  signal: NodeJS.Signals | null,
): asserts code is number {
  if (code === null) {
    throw new Error(
      "tikz-render: the pandoc child process closed carrying neither an exit code nor a signal " +
        `(code=${String(code)}, signal=${String(signal)}). Node's child_process 'close' event ` +
        "guarantees exactly one of the two is non-null; the outcome handling in " +
        "packages/tikz-workbench/tikz-render.ts is written against that guarantee.",
    );
  }
}

export async function renderTikz(
  request: TikzRenderRequest,
  config: TikzRenderConfig,
): Promise<TikzRenderResult> {
  const env = config.env;
  const texFontSizePt = requestBaseFontSizePt(request, config);
  const renderContextHash = tikzTemplateDependencyHash(config.templatePath);

  const missing: string[] = [];
  for (const tool of REQUIRED_TOOLS) {
    const probe = await probeToolOnce(tool, env);
    if (probe.status === "probe-failed") {
      return { ok: false, kind: "toolchain-probe-failed", tool, code: probe.code };
    }
    if (probe.status === "absent") {
      missing.push(tool);
    }
  }
  if (missing.length > 0) {
    return { ok: false, kind: "missing-tools", missing };
  }

  await mkdir(config.cacheDir, { recursive: true });

  const markdown =
    request.kind === "raw"
      ? `${request.source.trim()}\n`
      : request.language === "tikzcd"
        ? `\\begin{tikzcd}\n${request.source}\n\\end{tikzcd}\n`
        : `\`\`\`tikz\n${request.source}\n\`\`\`\n`;

  const filterPath = path.join(config.tikzAssetDir, TIKZ_FILTER_PATH);
  const renderEnv: NodeJS.ProcessEnv = {
    ...env,
    PANDOC_DIR: config.tikzAssetDir,
    FIGURE_TEMPLATE_FILE: config.templatePath,
    FIGURE_STYLES_DIR: path.join(path.dirname(path.dirname(config.templatePath)), "styles"),
    FIGURES_SOURCE_DIR:
      config.figuresSourceDir ??
      env.FIGURES_SOURCE_DIR ??
      path.join(path.dirname(path.dirname(config.templatePath)), "figures"),
    SVG_DIR: config.cacheDir,
    FIGURES_DIR: config.cacheDir,
    PANDOC_DOC_PATH: request.docPath,
    TIKZ_RENDER_CONTEXT_HASH: renderContextHash,
    TIKZ_FORCE_REBUILD: request.cachePolicy === "refresh" ? "1" : "0",
  };

  const outcome = await new Promise<PandocProcessOutcome>((resolve, reject) => {
    const proc = spawn("pandoc", ["-f", "markdown", "-t", "html", "--lua-filter", filterPath], {
      env: renderEnv,
    });
    let out = "";
    let err = "";
    const timeoutMs = 30000;
    const timer = setTimeout(() => {
      proc.kill("SIGTERM");
      setTimeout(() => {
        if (!proc.killed) {
          proc.kill("SIGKILL");
        }
      }, 2000).unref();
    }, timeoutMs);
    proc.stdout.on("data", (chunk) => {
      out += String(chunk);
    });
    proc.stderr.on("data", (chunk) => {
      err += String(chunk);
    });
    proc.once("error", (spawnError: Error) => {
      clearTimeout(timer);
      reject(spawnError);
    });
    proc.once("close", (exitCode, signal) => {
      clearTimeout(timer);
      if (signal !== null) {
        resolve({ ended: "signal", signal, stdout: out, stderr: err });
        return;
      }
      assertExitedWithCode(exitCode, signal);
      resolve({ ended: "exit", code: exitCode, stdout: out, stderr: err });
    });
    proc.stdin.end(markdown);
  });

  if (outcome.ended === "signal") {
    return { ok: false, kind: "render-terminated", signal: outcome.signal, log: outcome.stderr };
  }

  const errors: TikzCompileError[] = [];
  for (const line of outcome.stderr.split("\n")) {
    const match = ERROR_MARKER_RE.exec(line);
    if (match !== null) {
      const reportedLine = Number(match[1]);
      const line =
        request.kind === "fence" && request.language === "tikzcd"
          ? Math.max(1, reportedLine - 1)
          : reportedLine;
      errors.push({ line, message: match[2], sourceLine: match[3] });
    }
  }

  if (errors.length > 0) {
    return { ok: false, kind: "compile-error", errors, log: outcome.stderr };
  }

  if (outcome.code !== 0) {
    return { ok: false, kind: "pandoc-error", log: outcome.stderr };
  }

  const svgMarkup = outcome.stdout.match(/<svg[\s\S]*?<\/svg>/)?.[0];
  if (svgMarkup === undefined) {
    return { ok: false, kind: "compile-error", errors: [], log: outcome.stderr };
  }

  const requestHash = createHash("sha1")
    .update(
      `${request.kind}\0${request.language}\0${request.docPath}\0${request.source}\0${renderContextHash}\0${svgMarkup}`,
    )
    .digest("hex");
  const svgPath = path.join(config.cacheDir, `lightbox-${requestHash}.svg`);
  await writeFile(svgPath, `<?xml version="1.0" encoding="UTF-8"?>\n${svgMarkup}\n`);

  return { ok: true, html: outcome.stdout, svg: svgMarkup, svgPath, texFontSizePt };
}
