import { strict as assert } from "node:assert";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Browser,
  type BrowserContext,
  chromium,
  expect,
  type FrameLocator,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  buildWorkbench,
  editorDebug,
  editorFrame,
  editorReady,
  emptyCanvasGesture,
  layoutBox,
  pasteCode,
  type Point,
  stableCenter,
  startPageCoverage,
  startWorkbench,
  stopPageCoverage,
  storyScreenshot,
  strokePoint,
  BEHAVIOUR_VIEWPORTS,
  TabletInput,
  type Workbench,
} from "./tablet";

type CanvasProtocol = {
  session: { sessionId: string; revision: number } | null;
  snapshots: Record<string, unknown>;
  shellMenuReports: number;
};

type PenChannels = { time: number; pressure: number; tiltX: number; tiltY: number };

declare global {
  interface Window {
    canvasProtocol: CanvasProtocol;
    receivedPen: PenChannels[];
    inkStates: { mark: boolean; strokes: number }[];
    liftTimes: number[];
  }
}

function recordCanvasProtocol(): void {
  if (window !== window.top) {
    return;
  }
  const protocol: CanvasProtocol = { session: null, snapshots: {}, shellMenuReports: 0 };
  window.canvasProtocol = protocol;
  window.addEventListener("message", (event) => {
    const canvas = document.querySelector<HTMLIFrameElement>('iframe[title="TikZ visual editor"]');
    if (canvas === null || event.source !== canvas.contentWindow || typeof event.data !== "string") {
      return;
    }
    const message = JSON.parse(event.data);
    if (message.event === "loaded") {
      protocol.session = { sessionId: message.sessionId, revision: message.revision };
    }
    if (message.event === "snapshot") {
      protocol.snapshots[message.requestId] = message;
    }
    if (message.event === "reply" && message.action === "host-popover" && message.status === "ok") {
      protocol.shellMenuReports += 1;
    }
  });
}

export const circleFigure = String.raw`\begin{tikzpicture}
\draw[blue] (0,0) circle (1cm);
\end{tikzpicture}`;

export let workbench: Workbench;
let browser: Browser;
export let context: BrowserContext;
export let page: Page;
let built: Promise<void> | undefined;
export let url: string;
export let documentPath: string | undefined;

type StorySetup = {
  viewport?: { width: number; height: number };
  initialPage?: "blank";
  resources?: string;
  document?: string;
};

const storySetups = new Map<string, StorySetup>();

export function story(setup: StorySetup, title: string, run: Mocha.AsyncFunc): void {
  storySetups.set(title, setup);
  it(title, run);
}

export const drawingToolbar = (frame: FrameLocator) => frame.locator("[data-diagram-tools]");

export const toolbarItem = (frame: FrameLocator, name: string) =>
  drawingToolbar(frame).getByRole("button", { name, exact: true });

export const activeToolMenu = (frame: FrameLocator) => frame.getByRole("dialog", { name: "Active Tool Menu" });

const documentBarButton = (name: string) =>
  page.locator(".document-bar").getByRole("button", { name, exact: true });

export const barMenu = (name: "title" | "share" | "more") => {
  const root = page.locator(`.document-bar [data-menu="${name}"]`);
  return { button: root.locator(":scope > button"), list: root.getByRole("menu") };
};

export const barMenuItem = (name: string) =>
  page.locator(".document-bar").getByRole("menuitem", { name, exact: true });

export const copyTikz = async () => {
  await barMenu("share").button.click();
  await barMenuItem("Copy TikZ").click();
};

export const documentHistory = (name: "Undo" | "Redo") => documentBarButton(name);

export const documentPanelButton = (name: "Layers" | "Properties") => documentBarButton(name);

export const sidePanel = (frame: FrameLocator, name: "Layers" | "Properties") =>
  frame.getByRole("complementary", { name, exact: true });

const canvasControls = (frame: FrameLocator) => frame.locator("[data-canvas-corner]");

export const snapToggle = (frame: FrameLocator) =>
  canvasControls(frame).getByRole("button", { name: "Snap", exact: true });

export const snappingRules = (frame: FrameLocator) =>
  canvasControls(frame).getByRole("button", { name: "Snapping rules", exact: true });

/** Turn a canvas aid on or off in the menu of the empty canvas, which the Lasso's long press opens. */
export async function toggleCanvasAid(
  frame: FrameLocator,
  input: TabletInput,
  aid: "Grid" | "Rulers" | "Ruler Guides" | "Output Bounds",
): Promise<void> {
  await chooseTool(frame, input, "Lasso");
  const menu = frame.getByTestId("canvas-context-menu");
  await input.longPress((await emptyCanvasGesture(frame, [{ x: 0, y: 0 }]))[0]);
  await input.touch([await stableCenter(menu.getByRole("menuitemcheckbox", { name: aid }))]);
  await expect(menu).toHaveCount(0);
}

export type DrawingTool = "Lasso" | "Pen" | "Eraser" | "Shapes" | "Text" | "Fill";

export async function chooseTool(
  frame: FrameLocator,
  input: TabletInput | "mouse",
  name: DrawingTool,
): Promise<void> {
  const tool = toolbarItem(frame, name);
  if ((await tool.getAttribute("aria-pressed")) !== "true") {
    await (input === "mouse" ? tool.click() : input.touch([await stableCenter(tool)]));
  }
  await expect(tool).toHaveAttribute("aria-pressed", "true");
}

export async function chooseShape(frame: FrameLocator, input: TabletInput, construction: string): Promise<void> {
  const shapes = toolbarItem(frame, "Shapes");
  const menu = activeToolMenu(frame);
  await chooseTool(frame, input, "Shapes");
  await input.touch([await stableCenter(shapes)]);
  await expect(menu).toBeVisible();
  await input.touch([await stableCenter(menu.getByRole("option", { name: construction, exact: true }))]);
  await expect(menu).toHaveCount(0);
}

export async function expectToolOptions(
  menu: Locator,
  name: DrawingTool,
): Promise<void> {
  const labels = async (locator: Locator) =>
    locator.evaluateAll((nodes) =>
      nodes.map((node) => (node as HTMLElement).innerText.split("\n").at(-1)!.trim()),
    );
  if (name === "Lasso") {
    assert.deepEqual(
      await labels(menu.getByRole("listbox", { name: "Selection shape", exact: true }).getByRole("option")),
      ["Freehand", "Ellipse", "Rectangle"],
      "The Lasso's options are not Freehand, Ellipse, and Rectangle",
    );
  } else if (name === "Pen") {
    await expect(menu.getByRole("slider", { name: "Width", exact: true }), "The Pen has no width").toBeVisible();
    await expect(menu.getByRole("slider", { name: "Opacity", exact: true }), "The Pen has no opacity").toBeVisible();
    await expect(menu.getByRole("slider", { name: "Smoothing", exact: true }), "The Pen has no smoothing").toBeVisible();
    await expect(menu.getByRole("slider", { name: "Simplification", exact: true }), "The Pen has no simplification").toBeVisible();
    await expect(menu.getByRole("checkbox", { name: "Keep original stroke", exact: true }), "The Pen has no Keep original stroke").toBeVisible();
  } else if (name === "Eraser") {
    assert.deepEqual(
      await labels(menu.getByRole("listbox", { name: "Erase", exact: true }).getByRole("option")),
      ["Partial", "Whole stroke"],
      "The Eraser's options are not Partial and Whole stroke",
    );
    await expect(menu.getByRole("slider", { name: "Size", exact: true }), "The Eraser has no size").toBeVisible();
  } else if (name === "Shapes") {
    for (const family of ["Lines and arrows", "Curves", "Circles and arcs", "Shapes", "Diagrams"]) {
      await expect(
        menu.getByRole("group", { name: family, exact: true }),
        `The construction picker has no ${family} family`,
      ).toBeVisible();
    }
    await expect(menu.getByRole("option", { name: "Line", exact: true })).toBeVisible();
  } else if (name === "Fill") {
    await expect(
      menu.getByRole("group", { name: "Colour 1", exact: true }),
      "The Fill tool has no colour options",
    ).toBeVisible();
    await expect(
      menu.getByRole("textbox", { name: "Exact xcolor", exact: true }),
      "The Fill tool's colour options have no exact xcolor field",
    ).toBeVisible();
  } else {
    assert.deepEqual(
      await labels(menu.getByRole("option")),
      ["Text", "Equation"],
      "The Text tool's options are not Text and Equation",
    );
  }
}

export const curveRefinement = (frame: FrameLocator) => frame.getByRole("dialog", { name: "Curve refinement" });

export async function openSimplify(frame: FrameLocator, input: TabletInput, stroke: Locator): Promise<void> {
  await chooseTool(frame, input, "Lasso");
  await input.touch([await strokePoint(page, stroke, 0.3)]);
  await expect.poll(async () => (await editorDebug(page)).selection.length).toBe(1);
  const done = frame.getByRole("button", { name: "Done", exact: true });
  if (await done.isVisible()) await input.touch([await stableCenter(done)]);
  await input.touch([await stableCenter(frame.getByRole("button", { name: "Simplify", exact: true }))]);
  await expect(curveRefinement(frame)).toBeVisible();
}

export async function simplifyStroke(frame: FrameLocator, input: TabletInput, stroke: Locator): Promise<void> {
  await openSimplify(frame, input, stroke);
  await input.touch([
    await stableCenter(curveRefinement(frame).getByRole("button", { name: "Accept", exact: true })),
  ]);
  await expect(curveRefinement(frame)).toHaveCount(0);
}

export const lastPath = (frame: FrameLocator) => frame.locator('svg [data-source-id^="path:"]').last();

export const drawCoordinates = (draw: string): Point[] =>
  [...draw.matchAll(/\((-?[\d.]+)(pt)?,\s*(-?[\d.]+)(pt)?\)/g)].map((match) => ({
    x: Number(match[1]) / (match[2] ? 72.27 / 2.54 : 1),
    y: Number(match[3]) / (match[4] ? 72.27 / 2.54 : 1),
  }));

export const settingsFrame = () => page.frameLocator('iframe[title="Settings"]');

export const settingsDialog = () => settingsFrame().getByRole("dialog", { name: "Settings" });

export async function openSettings(): Promise<Locator> {
  await barMenu("more").button.click();
  await barMenuItem("Settings…").click();
  const settings = settingsDialog();
  await expect(settings).toBeVisible({ timeout: 30_000 });
  return settings;
}

export type SnapRule = "Lattice" | "Objects" | "Alignment" | "Angle";

export async function setSnapRule(
  frame: FrameLocator,
  input: TabletInput,
  rule: SnapRule,
  on: boolean,
): Promise<void> {
  const trigger = snappingRules(frame);
  await input.touch([await stableCenter(trigger)]);
  const popup = frame.getByRole("dialog", { name: "Tool options" });
  const toggle = popup.getByRole("button", { name: rule, exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-pressed")) !== String(on)) {
    await input.touch([await stableCenter(toggle)]);
  }
  await expect(toggle).toHaveAttribute("aria-pressed", String(on));
  await input.touch([await stableCenter(trigger)]);
  await expect(popup).toHaveCount(0);
}

export async function setPenSimplification(frame: FrameLocator, input: TabletInput, value: string): Promise<void> {
  await chooseTool(frame, input, "Pen");
  const pen = toolbarItem(frame, "Pen");
  const menu = activeToolMenu(frame);
  await input.touch([await stableCenter(pen)]);
  await expect(menu).toBeVisible();
  const slider = menu.getByRole("slider", { name: "Simplification", exact: true });
  await slider.fill(value);
  await expect(slider).toHaveValue(value);
  await input.touch([await stableCenter(pen)]);
  await expect(menu).toHaveCount(0);
}

export async function placeOnCanvas(frame: FrameLocator, content: Locator): Promise<Record<"x" | "y" | "width" | "height", number>> {
  const canvas = await layoutBox(frame.locator('[data-canvas-viewport="true"]'));
  const box = await layoutBox(content);
  return {
    x: box.x - (canvas.x + canvas.width / 2),
    y: box.y - (canvas.y + canvas.height / 2),
    width: box.width,
    height: box.height,
  };
}

export async function shellMenuChange(change: () => Promise<void>): Promise<void> {
  const reports = () => page.evaluate(() => window.canvasProtocol.shellMenuReports);
  const before = await reports();
  await change();
  await expect
    .poll(reports, { message: "The canvas frame did not get the report that a shell menu opened or closed" })
    .toBeGreaterThan(before);
}

export const storedSource = async (): Promise<string> =>
  (await page.request.get(`${url}api/document`)).text();

export async function paintedGeometry(svg: string): Promise<string[][]> {
  return page.evaluate(
    (markup) =>
      [
        ...new DOMParser()
          .parseFromString(markup, "image/svg+xml")
          .querySelectorAll(
            "path[data-source-id],circle[data-source-id],ellipse[data-source-id],rect[data-source-id]",
          ),
      ].map((element) =>
        ["d", "cx", "cy", "r", "x", "y", "width", "height", "stroke", "fill"].map(
          (attribute) => element.getAttribute(attribute) ?? "",
        ),
      ),
    svg,
  );
}

export const recordedDrawing = (source: string): string =>
  /\\begin\{scope\}\n([\s\S]*?)\n\\end\{scope\}/.exec(source)![1];

export async function author(source: string): Promise<void> {
  await editorReady(page);
  const code = page.getByRole("button", { name: "Code: left sidebar", exact: true });
  const closed = (await code.getAttribute("aria-pressed")) === "false";
  if (closed) {
    await code.click();
  }
  await pasteCode(page, source);
  await expect.poll(async () => (await editorDebug(page)).source).toBe(source);
  if (closed) {
    await code.click();
  }
  await editorReady(page);
}

export const viewControls = () =>
  page.locator(".view-rail button").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));

export const touchpadPinch = (step: { ratio: number; x: number; y: number }) =>
  page.evaluate((detail) => {
    window.dispatchEvent(new CustomEvent("touchpad-pinch", { detail }));
  }, step);

export async function figureAxes(frame: FrameLocator): Promise<(x: number, y: number) => Point> {
  const frameBox = await layoutBox(page.locator('iframe[title="TikZ visual editor"]'));
  const ends = async (id: string) =>
    frame
      .locator(`svg [data-source-id="${id}"]`)
      .first()
      .evaluate((path: SVGGeometryElement) => {
        const m = path.getScreenCTM()!;
        return [0, path.getTotalLength()].map((length) => {
          const p = path.getPointAtLength(length);
          return { x: p.x * m.a + p.y * m.c + m.e, y: p.x * m.b + p.y * m.d + m.f };
        });
      });
  const [[origin, xTen], [, yTen]] = [await ends("path:0"), await ends("path:1")];
  return (x, y) => ({
    x: frameBox.x + origin.x + ((xTen.x - origin.x) * x) / 10 + ((yTen.x - origin.x) * y) / 10,
    y: frameBox.y + origin.y + ((xTen.y - origin.y) * x) / 10 + ((yTen.y - origin.y) * y) / 10,
  });
}

export const axesFigure = String.raw`\begin{tikzpicture}
\draw (0,0) -- (10,0);
\draw (0,0) -- (0,10);
\draw (2,4) circle (1);
\draw (6,4) circle (1);
\draw (2,7) -- (6,7);
\path[use as bounding box] (-2,-2) rectangle (12,12);
\end{tikzpicture}`;

export async function pointOutside(menu: Locator, points: Point[]): Promise<Point> {
  const box = await layoutBox(menu);
  const clear = 80;
  const free = points.find(
    (point) =>
      point.x < box.x - clear ||
      point.x > box.x + box.width + clear ||
      point.y < box.y - clear ||
      point.y > box.y + box.height + clear,
  );
  assert.ok(free, "The menu covers every empty point of the figure");
  return free;
}

export const textFigure = String.raw`\begin{tikzpicture}
\draw (0,0) -- (10,0);
\draw (0,0) -- (0,10);
\node at (2,7) {plain};
\node[draw] at (6,7) {boxed};
\draw (2,4) -- (6,4);
\path[use as bounding box] (-2,-2) rectangle (12,12);
\end{tikzpicture}`;

export async function ariaEntries(surface: Locator): Promise<string[]> {
  return (await surface.ariaSnapshot())
    .split("\n")
    .slice(1)
    .map((line) => line.trim().replace(/^- /, "").replace(/ \[[^\]]*\]$/, "").replace(/:$/, ""))
    .filter((entry) => entry !== "separator");
}

export const canvasSettled = (frame: FrameLocator) =>
  frame
    .locator("body")
    .evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

export async function presetValues(frame: FrameLocator): Promise<string[]> {
  const names = await drawingToolbar(frame)
    .getByRole("button", { name: /^Colour \d+: / })
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label") ?? ""));
  return names.map((name) => {
    const value = /^Colour \d+: (.+)$/.exec(name)?.[1];
    assert.ok(value, `A preset is named ${name}`);
    return value;
  });
}

export function toolPressStories(tools: readonly DrawingTool[]): void {
  for (const name of tools) {
    for (const tablet of BEHAVIOUR_VIEWPORTS) {
      story(
        { viewport: tablet },
        `the first press of ${name} activates it with no popover, the second opens its options, and the third closes them, in ${tablet.name}`,
        async function () {
          await editorReady(page);
          const frame = editorFrame(page);
          const input = await TabletInput.attach(page);
          const menu = activeToolMenu(frame);
          const tool = toolbarItem(frame, name);
          await chooseTool(frame, input, name === "Lasso" ? "Pen" : "Lasso");
          await expect(tool, `${name} was already active`).toHaveAttribute("aria-pressed", "false");
          const tooltip = frame.getByRole("tooltip");
          const hoverTool = async () => {
            const box = (await tool.boundingBox())!;
            await input.penHover({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
          };
          if (name === "Eraser") {
            await hoverTool();
            await expect(tooltip, "The Eraser's tooltip does not name Partial").toHaveText("Eraser: Partial");
            await input.penHover({ x: 2, y: 2 });
          }
          await input.touch([await stableCenter(tool)]);
          await expect(tool, `The first press of ${name} did not activate it`).toHaveAttribute("aria-pressed", "true");
          await expect(menu, `The first press of ${name} opened a popover`).toHaveCount(0);
          await input.touch([await stableCenter(tool)]);
          await expect(menu, `The second press of ${name} opened no options`).toBeVisible();
          await expectToolOptions(menu, name);
          if (name === "Eraser") {
            await input.touch([await stableCenter(menu.getByRole("option", { name: "Whole stroke", exact: true }))]);
          }
          await input.touch([await stableCenter(tool)]);
          await expect(menu, `The third press of ${name} did not close its options`).toHaveCount(0);
          if (name === "Eraser") {
            await hoverTool();
            await expect(tooltip, "The Eraser's tooltip does not name Whole stroke").toHaveText("Eraser: Whole stroke");
            await input.penHover({ x: 2, y: 2 });
          }
          await input.longPress(await stableCenter(tool));
          await expect(menu, `A long press on ${name} opened no options`).toBeVisible();
          await expectToolOptions(menu, name);
        },
      );
    }
  }
}

export async function canvasFreeArea(
  frame: FrameLocator,
): Promise<{ left: number; top: number; right: number; bottom: number }> {
  const canvas = await layoutBox(frame.locator('[data-canvas-viewport="true"]'));
  const dock = await layoutBox(frame.locator("[data-diagram-tools]"));
  const area = { left: canvas.x, top: canvas.y, right: canvas.x + canvas.width, bottom: canvas.y + canvas.height };
  const gaps = {
    bottom: area.bottom - dock.y,
    top: dock.y + dock.height - area.top,
    left: dock.x + dock.width - area.left,
    right: area.right - dock.x,
  };
  const docked = (Object.keys(gaps) as (keyof typeof gaps)[]).reduce((nearest, side) =>
    gaps[side] < gaps[nearest] ? side : nearest,
  );
  if (docked === "bottom") area.bottom = dock.y;
  if (docked === "top") area.top = dock.y + dock.height;
  if (docked === "left") area.left = dock.x + dock.width;
  if (docked === "right") area.right = dock.x;
  return area;
}

export async function rulerLabels(
  frame: FrameLocator,
  testId: "canvas-top-ruler" | "canvas-left-ruler",
): Promise<{ label: string; position: number }[]> {
  const offset = (await layoutBox(page.locator('iframe[title="TikZ visual editor"]')));
  const ticks = await frame.getByTestId(testId).evaluate((svg: SVGSVGElement) =>
    [...svg.querySelectorAll(":scope > g")].flatMap((group) => {
      const label = group.querySelector("text")?.textContent ?? null;
      const m = (group as SVGGElement).getScreenCTM()!;
      return label === null ? [] : [{ label, x: m.e, y: m.f }];
    }),
  );
  return ticks.map(({ label, x, y }) => ({
    label,
    position: testId === "canvas-top-ruler" ? offset.x + x : offset.y + y,
  }));
}

export async function figurePoint(frame: FrameLocator, x: number, y: number): Promise<Point> {
  const along = async (testId: "canvas-top-ruler" | "canvas-left-ruler", value: number) => {
    const ticks = (await rulerLabels(frame, testId)).map((tick) => ({
      value: Number(tick.label),
      position: tick.position,
    }));
    assert.ok(ticks.length >= 2, `${testId} has fewer than two labels`);
    const [a, b] = ticks;
    return a.position + ((value - a.value) * (b.position - a.position)) / (b.value - a.value);
  };
  return { x: await along("canvas-top-ruler", x), y: await along("canvas-left-ruler", y) };
}

export async function shownTransform(frame: FrameLocator): Promise<{ scale: string; x: string; y: string }> {
  const view = frame.locator("[data-canvas-scale]");
  const [scale, x, y] = await Promise.all(
    ["data-canvas-scale", "data-canvas-translate-x", "data-canvas-translate-y"].map(
      async (name) => (await view.getAttribute(name))!,
    ),
  );
  return { scale, x, y };
}

export async function serveWorkbench(...launch: Parameters<typeof startWorkbench>): Promise<void> {
  workbench = await startWorkbench(...launch);
  url = workbench.url;
}

export function useWorkbench({ domSnapshots = true } = {}): void {
  before(async function () {
    built ??= buildWorkbench();
    await built;
    browser = await chromium.launch();
  });

  beforeEach(async function () {
    const setup = storySetups.get(this.currentTest!.title);
    documentPath =
      setup?.document === undefined
        ? undefined
        : join(await mkdtemp(join(tmpdir(), "workbench-document-")), "figure.tikz");
    if (documentPath !== undefined) await writeFile(documentPath, setup!.document!);
    await serveWorkbench(process.env, undefined, setup?.resources, documentPath);
    const viewport = setup?.viewport;
    context = await browser.newContext({
      ...(viewport ? { viewport } : {}),
      recordVideo: { dir: "test-results/workbench/video" },
    });
    context.setDefaultTimeout(10_000);
    context.setDefaultNavigationTimeout(30_000);
    await context.addInitScript(recordCanvasProtocol);
    await context.tracing.start({ screenshots: true, snapshots: domSnapshots, sources: true });
    page = await context.newPage();
    await startPageCoverage(page);
    if (setup?.initialPage === "blank") {
      return;
    }
    await page.goto(url);
    if (!viewport) {
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      await expect(page.locator(".cm-content")).toBeVisible({ timeout: 30_000 });
    }
    await editorReady(page);
  });

  afterEach(async function () {
    const name = this.currentTest!.title.replace(/[^a-z0-9]+/gi, "-");
    try {
      await storyScreenshot(page, name);
      await context.tracing.stop(
        this.currentTest!.state === "failed"
          ? { path: `test-results/workbench/failed-${Date.now()}-${name}.zip` }
          : {},
      );
      await stopPageCoverage(page);
    } finally {
      try {
        await context.close();
        const video = page.video()!;
        await video.saveAs(`test-results/workbench/${name}.webm`);
        await video.delete();
      } finally {
        await workbench.stop();
      }
    }
  });

  after(async function () {
    await browser?.close();
  });
}
