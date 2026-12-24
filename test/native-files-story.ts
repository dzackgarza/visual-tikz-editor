import { type ChildProcess, execFile, spawn } from "node:child_process";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { type Browser, chromium, type Page } from "@playwright/test";
import { buildWorkbench, startPageCoverage, startWorkbench, stopPageCoverage, type Workbench } from "./tablet";

export const execute = promisify(execFile);

let displayServer: ChildProcess;
let sessionBus: ChildProcess;
export let workbench: Workbench;
let browser: Browser;
export let page: Page;
export let desktopEnv: Record<string, string>;
let persistentHome: string;
export let diagramPath: string;
export let url: string;

export function saveNextTo(path: string): void {
  diagramPath = path;
}

export async function startServer(): Promise<void> {
  workbench = await startWorkbench(desktopEnv, persistentHome);
  url = workbench.url;
}

export const fileMenu = () => page.locator('.document-bar [data-menu="title"] > button');
export const barMenuItem = (name: string) =>
  page.locator(".document-bar").getByRole("menuitem", { name, exact: true });
export const shareMenu = () => page.locator(".document-bar").getByRole("button", { name: "Share and Export", exact: true });
export const copyTikz = async (): Promise<void> => {
  await shareMenu().click();
  await barMenuItem("Copy TikZ").click();
};

export async function chooseFile(name: string): Promise<void> {
  const { stdout } = await execute(
    "xdotool",
    ["search", "--sync", "--onlyvisible", "--class", "zenity"],
    { env: desktopEnv, timeout: 10000 },
  );
  const id = stdout.trim().split("\n").at(-1)!;
  await execute("xdotool", ["windowfocus", "--sync", id], { env: desktopEnv });
  await execute(
    "import",
    ["-window", "root", `test-results/workbench/native-${name}-dialog.png`],
    { env: desktopEnv },
  );
  await execute("xdotool", ["key", "--clearmodifiers", "ctrl+l"], { env: desktopEnv });
  await execute("xdotool", ["key", "--clearmodifiers", "ctrl+a"], { env: desktopEnv });
  await execute("xdotool", ["type", "--clearmodifiers", "--delay", "1", diagramPath], {
    env: desktopEnv,
  });
  await new Promise((resolve) => setTimeout(resolve, 300));
  await execute("xdotool", ["key", "--clearmodifiers", "shift+End", "Delete"], {
    env: desktopEnv,
  });
  await execute(
    "import",
    ["-window", "root", `test-results/workbench/native-${name}-typed.png`],
    { env: desktopEnv },
  );
  await execute("xdotool", ["key", "--clearmodifiers", "Return"], { env: desktopEnv });
  if (name === "open") {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await execute("xdotool", ["key", "--clearmodifiers", "Return"], { env: desktopEnv });
  }
}

export function useNativeFiles(name: string): void {
  before(async function () {
    displayServer = spawn(
      "Xvfb",
      ["-displayfd", "1", "-screen", "0", "1280x1024x24", "-nolisten", "tcp", "-ac"],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    const display = await new Promise<string>((resolve, reject) => {
      displayServer.once("error", reject);
      displayServer.once("exit", (code) => reject(new Error(`Display exited: ${code}`)));
      displayServer.stdout!.once("data", (data) => resolve(`:${String(data).trim()}`));
    });
    desktopEnv = Object.fromEntries(
      Object.entries({
        ...process.env,
        DISPLAY: display,
        WAYLAND_DISPLAY: undefined,
        XDG_SESSION_TYPE: "x11",
        GDK_BACKEND: "x11",
        GSK_RENDERER: "cairo",
        GDK_DEBUG: "no-portals",
      }).filter((entry): entry is [string, string] => entry[1] !== undefined),
    );
    sessionBus = spawn("dbus-daemon", ["--session", "--nofork", "--print-address=1"], {
      env: desktopEnv,
      stdio: ["ignore", "pipe", "inherit"],
    });
    desktopEnv.DBUS_SESSION_BUS_ADDRESS = await new Promise<string>((resolve, reject) => {
      sessionBus.once("error", reject);
      sessionBus.stdout!.once("data", (data) => resolve(String(data).trim()));
    });
    diagramPath = join(await mkdtemp(join(tmpdir(), "workbench-native-")), "authored.tikz");
    persistentHome = await mkdtemp(join(tmpdir(), "workbench-native-state-"));
    await mkdir("test-results/workbench", { recursive: true });
    await buildWorkbench();
    await startServer();
    browser = await chromium.launch({ headless: false, env: desktopEnv });
    page = await browser.newPage();
    await startPageCoverage(page);
    await page.context().tracing.start({ screenshots: true, snapshots: true, sources: true });
  });

  after(async function () {
    if (page !== undefined) {
      await execute("import", ["-window", "root", `test-results/workbench/native-${name}-final.png`], {
        env: desktopEnv,
      });
      await page.context().tracing.stop({ path: `test-results/workbench/native-${name}.zip` });
      await stopPageCoverage(page);
    }
    await browser?.close();
    await workbench?.stop();
    sessionBus?.kill("SIGTERM");
    displayServer?.kill("SIGTERM");
  });
}
