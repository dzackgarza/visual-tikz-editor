
import { strict as assert } from "node:assert";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { expect } from "@playwright/test";
import { z } from "zod";
import { version } from "../../package.json";

const BINARY = resolve(
  `src-tauri/target/release/bundle/deb/Visual TikZ Editor_${version}_amd64/data/usr/bin/visual-tikz-editor`,
);
const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";
const elementSchema = z.object({ [ELEMENT]: z.string() });
type ElementReference = z.infer<typeof elementSchema>;
type Json = z.infer<ReturnType<typeof z.json>>;

export const KEY = { control: "\uE009", delete: "\uE017", escape: "\uE00C" } as const;

export type Offset = { x: number; y: number };
const pointSchema = z.object({ x: z.number(), y: z.number() });

const PINCH_ENDED = /^touchpad: a pinch of \d+ updates ended$/gm;

let touchpadLibrary: string | undefined;
function buildTouchpad(): string {
  if (touchpadLibrary !== undefined) {
    return touchpadLibrary;
  }
  const library = join(mkdtempSync(join(tmpdir(), "desktop-touchpad-")), "touchpad.so");
  const gtk = execFileSync("pkg-config", ["--cflags", "--libs", "gtk+-3.0"], { encoding: "utf8" }).trim().split(/\s+/);
  execFileSync("cc", ["-shared", "-fPIC", "-Wall", "-Wno-deprecated-declarations", "-o", library, resolve("test/desktop/touchpad.c"), ...gtk], {
    stdio: ["ignore", "inherit", "inherit"],
  });
  touchpadLibrary = library;
  return library;
}

export class DesktopApp {
  private constructor(
        readonly stateDirectory: string,
        readonly pid: number,
    private readonly driver: ChildProcess,
    private readonly origin: string,
    private readonly session: string,
    private readonly end: () => void,
        private readonly touchpadFile: string,
  ) {}

    static async start({ seedState, args = [], env = process.env }: { seedState?: string; args?: string[]; env?: NodeJS.ProcessEnv } = {}): Promise<DesktopApp> {
    assert.ok(existsSync(BINARY), `Build the desktop package first (just package): ${BINARY}`);
    const home = await mkdtemp(join(tmpdir(), "desktop-package-"));
    const stateDirectory = join(home, "state", "visual-tikz-editor");
    if (seedState === undefined) await mkdir(stateDirectory, { recursive: true });
    else await cp(seedState, stateDirectory, { recursive: true });
    const display = spawn("Xvfb", ["-displayfd", "1", "-screen", "0", "1400x1100x24", "-nolisten", "tcp"], {
      stdio: ["ignore", "pipe", "inherit"],
    });
    const displayNumber = await new Promise<string>((resolve) => {
      display.stdout!.once("data", (text) => resolve(String(text).trim()));
    });
    const { WAYLAND_DISPLAY: _wayland, ...inherited } = env;
    const touchpadFile = join(home, "touchpad");
    const port = 4455 + Math.floor(Math.random() * 400);
    const driver = spawn("WebKitWebDriver", [`--port=${port}`, "--host=127.0.0.1"], {
      env: {
        ...inherited,
        DISPLAY: `:${displayNumber}`,
        XDG_SESSION_TYPE: "x11",
        GDK_BACKEND: "x11",
        XDG_STATE_HOME: join(home, "state"),
        XDG_CONFIG_HOME: join(home, "config"),
        XDG_CACHE_HOME: join(home, "cache"),
        XDG_DATA_HOME: join(home, "data"),
        TAURI_WEBVIEW_AUTOMATION: "true",
        LD_PRELOAD: buildTouchpad(),
        TOUCHPAD_FILE: touchpadFile,
      },
      stdio: ["ignore", "inherit", "inherit"],
      detached: true,
    });
    const end = () => {
      process.kill(-driver.pid!, "SIGTERM");
      display.kill();
    };
    process.once("exit", end);
    const origin = `http://127.0.0.1:${port}`;
    let started = false;
    try {
      await expect(async () => {
        await call(origin, "GET", "/status");
      }, "WebKitWebDriver did not start").toPass({ timeout: 10_000 });
      const created = z
        .object({ sessionId: z.string(), capabilities: z.record(z.string(), z.unknown()) })
        .parse(
          await call(origin, "POST", "/session", {
            capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary: BINARY, args } } },
          }),
        );
      let processId = created.capabilities["webkit:processID"];
      if (typeof processId !== "number") {
        await expect(async () => {
          const found = execFileSync("pgrep", ["-f", BINARY], { encoding: "utf8" }).trim();
          assert.match(found, /^\d+$/);
          processId = Number(found);
        }, "the shell process was not discoverable").toPass({ timeout: 15_000 });
      }
      const app = new DesktopApp(
        stateDirectory,
        processId as number,
        driver,
        origin,
        `/session/${created.sessionId}`,
        end,
        touchpadFile,
      );
      await app.command("POST", "/window/rect", { width: 1366, height: 1024 });
      started = true;
      return app;
    } finally {
      if (!started) {
        process.off("exit", end);
        end();
      }
    }
  }

  private command(method: string, path: string, body?: Json): Promise<Json> {
    return call(this.origin, method, `${this.session}${path}`, body);
  }

    async script<T>(schema: z.ZodType<T>, source: string, args: Json[] = []): Promise<T> {
    return schema.parse(await this.command("POST", "/execute/sync", { script: source, args }));
  }

    async enterWindow(): Promise<void> {
    await this.command("POST", "/frame", { id: null });
  }

    async enterEditor(): Promise<void> {
    await this.enterWindow();
    await this.command("POST", "/frame", { id: await this.element('iframe[title="TikZ visual editor"]') });
  }

  private async element(selector: string): Promise<ElementReference> {
    return elementSchema.parse(await this.command("POST", "/element", { using: "css selector", value: selector }));
  }

    async press(name: string): Promise<void> {
    const control = await this.script(
      elementSchema.nullable(),
      `const name = arguments[0];
       return [...document.querySelectorAll('button,[role=button],[role=radio],[role=menuitem]')]
         .filter((control) => control.offsetParent !== null)
         .find((control) => {
           const label = (control.getAttribute('aria-label') ?? control.textContent ?? '').trim();
           return label === name || label.startsWith(name + ':');
         }) ?? null;`,
      [name],
    );
    assert.ok(control, `no visible control is named "${name}"`);
    await this.command("POST", `/element/${control[ELEMENT]}/click`, {});
  }

    async contact(path: Offset[]): Promise<void> {
    const origin = await this.element('[data-canvas-viewport="true"]');
    const [first, ...rest] = path.map(({ x, y }) => ({ origin, x: Math.round(x), y: Math.round(y) }));
    await this.command("POST", "/actions", {
      actions: [
        {
          type: "pointer",
          id: "mouse",
          parameters: { pointerType: "mouse" },
          actions: [
            { type: "pointerMove", duration: 0, ...first },
            { type: "pointerDown", button: 0 },
            ...rest.map((point) => ({ type: "pointerMove", duration: 16, ...point })),
            { type: "pointerUp", button: 0 },
          ],
        },
      ],
    });
    await this.command("DELETE", "/actions");
  }

    async keys(keys: string[], held?: string): Promise<void> {
    const presses = keys.flatMap((value) => [
      { type: "keyDown", value },
      { type: "keyUp", value },
    ]);
    const actions =
      held === undefined ? presses : [{ type: "keyDown", value: held }, ...presses, { type: "keyUp", value: held }];
    await this.command("POST", "/actions", { actions: [{ type: "key", id: "keyboard", actions }] });
    await this.command("DELETE", "/actions");
  }

    async pinch(at: Offset, scales: number[]): Promise<void> {
    const centre = await this.script(
      pointSchema,
      `const box = document.querySelector('[data-canvas-viewport="true"]').getBoundingClientRect();
       return { x: box.x + box.width / 2, y: box.y + box.height / 2 };`,
    );
    await this.enterWindow();
    const frame = await this.script(
      pointSchema,
      `const box = document.querySelector('iframe[title="TikZ visual editor"]').getBoundingClientRect();
       return { x: box.x, y: box.y };`,
    );
    await this.enterEditor();
    const ended = async () => [...(await this.launchLog()).matchAll(PINCH_ENDED)].length;
    const before = await ended();
    await writeFile(this.touchpadFile, `${frame.x + centre.x + at.x} ${frame.y + centre.y + at.y} ${scales.join(" ")}\n`);
    await expect.poll(ended, { message: "the application did not take the pinch" }).toBe(before + 1);
  }

    async launchLog(): Promise<string> {
    const directory = join(this.stateDirectory, "logs");
    const logs = await Promise.all((await readdir(directory)).map((name) => readFile(join(directory, name), "utf8")));
    return logs.join("");
  }

    async screenshot(file: string): Promise<void> {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, Buffer.from(z.string().parse(await this.command("GET", "/screenshot")), "base64"));
  }

    async stop(): Promise<void> {
    const ended = new Promise<void>((resolve) => {
      this.driver.once("exit", () => resolve());
    });
    process.off("exit", this.end);
    this.end();
    await ended;
  }
}

async function call(origin: string, method: string, path: string, body?: Json): Promise<Json> {
  const response = await fetch(`${origin}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const { value } = z.object({ value: z.json() }).parse(await response.json());
  assert.ok(response.ok, `${method} ${path}: ${JSON.stringify(value)}`);
  return value;
}
