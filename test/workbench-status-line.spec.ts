import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
import { expect, type FrameLocator } from "@playwright/test";
import { canvasSnapshot } from "./editor-snapshot";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  layoutBox,
  settledCenter,
  stableCenter,
  TabletInput,
  waveAcross,
} from "./tablet";
import {
  author,
  canvasFreeArea,
  chooseTool,
  circleFigure,
  context,
  documentPath,
  figurePoint,
  page,
  placeOnCanvas,
  rulerLabels,
  serveWorkbench,
  shownTransform,
  snappingRules,
  snapToggle,
  story,
  toolbarItem,
  url,
  useWorkbench,
  workbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `shows what is stored, without editor sync state, after a stroke in ${tablet.name}`,
      async function () {
        const status = page.locator(".tikz-standalone-status");
        await expect(status).toBeInViewport({ ratio: 1 });
        await expect(status).toHaveText("New tikzpicture · not saved");
        const input = await TabletInput.attach(page);
        const viewport = (await editorFrame(page)
          .locator('[data-canvas-viewport="true"]')
          .boundingBox())!;
        await input.penStroke(waveAcross(viewport, 0.45, 0.4, 120));
        await expect(status).toHaveText("Recovery saved · not saved as file");
        await expect(status).toBeInViewport({ ratio: 1 });
      },
    );
  }

  const PRINTED_PX_PER_CM = 96 / 2.54;

  const PRINTED_SCALE = 96 / 72.27;

  const shownZoom = async (frame: FrameLocator) =>
    Math.round((Number((await shownTransform(frame)).scale) / PRINTED_SCALE) * 100);

  story(
    { document: String.raw`\begin{tikzpicture}
\draw[blue] (0,0) rectangle (12,3);
\end{tikzpicture}
` },
    "a figure with content opens fitted with the 44 px margin and reopens at its last view",
    async function () {
      const frame = editorFrame(page);
      const content = frame.locator('[data-canvas-viewport="true"] [data-source-id="path:0"]').first();
      await expect(content).toBeVisible();
      const fitted = async (): Promise<string> => {
        const area = await canvasFreeArea(frame);
        const box = await layoutBox(content);
        const margins = {
          left: box.x - area.left,
          right: area.right - (box.x + box.width),
          top: box.y - area.top,
          bottom: area.bottom - (box.y + box.height),
        };
        const fit =
          Math.abs(margins.left - 44) <= 3 && Math.abs(margins.right - 44) <= 3 &&
          margins.top >= 41 && margins.bottom >= 41;
        return fit ? "fitted" : JSON.stringify(margins);
      };
      await expect.poll(fitted, { timeout: 10_000 }).toBe("fitted");

      await page.setViewportSize({ width: 1000, height: 700 });
      await expect.poll(fitted, { timeout: 10_000 }).toBe("fitted");

      const canvas = (await layoutBox(frame.locator('[data-canvas-viewport="true"]')));
      await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 3);
      const before = (await shownTransform(frame)).scale;
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -180);
      await page.keyboard.up("Control");
      await expect.poll(async () => (await shownTransform(frame)).scale).not.toBe(before);
      await settledCenter(content);
      const zoomed = (await shownTransform(frame)).scale;
      await page.setViewportSize({ width: 1100, height: 720 });
      await expect.poll(async () => (await shownTransform(frame)).scale).toBe(zoomed);
      await settledCenter(content);
      const shown = await placeOnCanvas(frame, content);

      const configHome = workbench.configHome;
      await workbench.stop();
      await serveWorkbench(process.env, configHome, undefined, documentPath);
      await page.goto(url);
      await editorReady(page);
      await expect(content).toBeVisible();
      await expect.poll(async () => (await shownTransform(frame)).scale).toBe(zoomed);
      await expect(async () => {
        const after = await placeOnCanvas(frame, content);
        const keys = ["x", "y", "width", "height"] as const;
        expect(Math.max(...keys.map((key) => Math.abs(after[key] - shown[key])))).toBeLessThan(1);
      }).toPass({ timeout: 5_000 });
      assert.equal(
        await readFile(documentPath!, "utf8"),
        String.raw`\begin{tikzpicture}
\draw[blue] (0,0) rectangle (12,3);
\end{tikzpicture}
`,
      );
    },
  );

  story(
    {},
    "an empty figure opens at 100 % with the origin centred and the axes visible; Normal Size makes 1 cm of the figure 96 / 2.54 CSS px; the ruler labels and the status line read figure coordinates, with no pixel unit",
    async function () {
      const frame = editorFrame(page);
      await expect.poll(() => shownZoom(frame)).toBe(100);
      const area = await canvasFreeArea(frame);
      const origin = await figurePoint(frame, 0, 0);
      assert.ok(
        Math.abs(origin.x - (area.left + area.right) / 2) <= 2 &&
          Math.abs(origin.y - (area.top + area.bottom) / 2) <= 2,
        `The origin ${JSON.stringify(origin)} is not centred in ${JSON.stringify(area)}`,
      );
      const originLabel = frame.locator('[data-canvas-viewport="true"]').getByText("(0,0)", { exact: true });
      await expect(originLabel).toBeVisible();

      await author(String.raw`\begin{tikzpicture}
\draw (0,0) -- (1,0);
\end{tikzpicture}`);
      const canvas = await layoutBox(frame.locator('[data-canvas-viewport="true"]'));
      await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 3);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -180);
      await page.keyboard.up("Control");
      await expect.poll(() => shownZoom(frame)).not.toBe(100);
      await page.locator(".document-bar").click({ position: { x: 3, y: 3 } });
      await page.keyboard.press("Control+0");
      await expect.poll(() => shownZoom(frame)).toBe(100);
      const segment = frame.locator('[data-canvas-viewport="true"] [data-source-id="path:0"]').first();
      await expect
        .poll(() =>
          segment.evaluate((path: SVGGeometryElement) => {
            const m = path.getScreenCTM()!;
            const [start, end] = [0, path.getTotalLength()].map((length) => {
              const p = path.getPointAtLength(length);
              return { x: p.x * m.a + p.y * m.c + m.e, y: p.x * m.b + p.y * m.d + m.f };
            });
            return Math.round(Math.hypot(end.x - start.x, end.y - start.y) * 10) / 10;
          }),
        )
        .toBe(Math.round(PRINTED_PX_PER_CM * 10) / 10);

      for (const testId of ["canvas-top-ruler", "canvas-left-ruler"] as const) {
        const labels = await rulerLabels(frame, testId);
        assert.ok(labels.length >= 2, `${testId} has fewer than two labels`);
        for (const { label } of labels) assert.match(label, /^-?\d+(\.\d+)?$/);
        const [a, b] = labels;
        const perCm = (b.position - a.position) / (Number(b.label) - Number(a.label));
        assert.ok(
          Math.abs(Math.abs(perCm) - PRINTED_PX_PER_CM) <= 0.5,
          `${testId} labels are ${perCm} px per figure unit at 100 %`,
        );
      }

      const input = await TabletInput.attach(page);
      await input.penHover(await figurePoint(frame, 1, 0));
      const status = frame.getByRole("status", { name: "Pointer position", exact: true });
      await expect(status).toBeVisible();
      await expect(status).not.toContainText("px");
      await expect(status).toHaveText(/^\s*\(?\s*1\s*,?\s+0\s*\)?\s*$/);
    },
  );

  story({}, "the pen over (1, 2) makes the status line 'Pointer position' read 1 and 2 and nothing else", async function () {
    const frame = editorFrame(page);
    await expect.poll(() => shownZoom(frame)).toBe(100);
    const input = await TabletInput.attach(page);
    await input.penHover(await figurePoint(frame, 1, 2));
    const status = frame.getByRole("status", { name: "Pointer position", exact: true });
    await expect(status).toBeVisible();
    await expect
      .poll(async () => {
        const text = await status.innerText();
        return /^[\s(),]*$/.test(text.replace(/-?\d+(\.\d+)?/g, "")) ? text.match(/-?\d+(\.\d+)?/g) : text;
      })
      .toEqual(["1", "2"]);
  });

  story({}, "the status line keeps its height and the canvas keeps its place as the pointer position appears and goes", async function () {
    const frame = editorFrame(page);
    await expect.poll(() => shownZoom(frame)).toBe(100);
    const input = await TabletInput.attach(page);
    const status = frame.getByRole("status", { name: "Pointer position", exact: true });
    const canvas = frame.locator('[data-canvas-viewport="true"]');
    const height = () => status.evaluate((element) => element.getBoundingClientRect().height);
    const overflow = () => status.evaluate((element) => getComputedStyle(element).textOverflow);
    const wrapping = () => status.evaluate((element) => getComputedStyle(element).whiteSpace);
    const emptyBox = await layoutBox(canvas);
    const emptyHeight = await height();
    await expect(status).toHaveText("");
    assert.equal(await overflow(), "ellipsis", "The status line does not ellipsise long text");
    assert.equal(await wrapping(), "nowrap", "The status line wraps");

    await input.penHover(await figurePoint(frame, 1, 2));
    await expect(status).toHaveText(/1\s*,\s*2/);
    const shownBox = await layoutBox(canvas);
    assert.equal(await height(), emptyHeight, "The status line changed height when the text appeared");

    await input.penHover({ x: emptyBox.x + emptyBox.width / 2, y: emptyBox.y - 12 });
    await expect(status).toHaveText("");
    const clearedBox = await layoutBox(canvas);
    assert.equal(await height(), emptyHeight, "The status line changed height when the text cleared");
    for (const [name, box] of [["shown", shownBox], ["cleared", clearedBox]] as const) {
      assert.equal(box.y, emptyBox.y, `The canvas moved vertically when the pointer position was ${name}`);
      assert.equal(box.height, emptyBox.height, `The canvas resized when the pointer position was ${name}`);
    }
  });

  story(
    { viewport: { width: 1280, height: 800 } },
    "the status line under the canvas is present in the embedded host and reads figure coordinates, with no other text or control",
    async function () {
      await editorReady(page);
      const embeddedUrl = new URL(url);
      embeddedUrl.pathname = "/tikz-editor/index.html";
      const embedded = await context.newPage();
      await embedded.goto(embeddedUrl.toString());
      await expect(embedded.locator('[data-canvas-viewport="true"]')).toBeVisible({ timeout: 30_000 });
      await expect(embedded.locator('[data-testid="canvas-interaction-layer"]')).toBeVisible({ timeout: 30_000 });
      const status = embedded.getByRole("status", { name: "Pointer position", exact: true });
      await expect(status).toBeVisible();
      await expect(status).toHaveText("");
      assert.equal(await status.locator("*").count(), 0, "The status line holds a control or other text");
      const canvas = await layoutBox(embedded.locator('[data-canvas-viewport="true"]'));
      const height = await status.evaluate((element) => element.getBoundingClientRect().height);
      await embedded.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
      await expect.poll(() => status.innerText()).toMatch(/^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/);
      assert.equal(
        await status.evaluate((element) => element.getBoundingClientRect().height),
        height,
        "The status line changed height when the pointer position appeared",
      );
      await embedded.close();
    },
  );

  story(
    {},
    "the zoom readout opens Zoom to Fit, Zoom to Selection, Normal Size, and 10–1000 %; zooming changes neither source nor selection; Snap toggles and Snapping rules opens Lattice, Objects, Alignment, Angle",
    async function () {
      await author(String.raw`\begin{tikzpicture}
\draw (0,0) rectangle (2,1);
\draw (3,0) circle (0.5);
\end{tikzpicture}`);
      const frame = editorFrame(page);
      const input = await TabletInput.attach(page);
      const canvas = await layoutBox(frame.locator('[data-canvas-viewport="true"]'));
      const readout = frame.getByRole("button", { name: /^Zoom: \d+ %$/ });
      await expect(readout).toHaveAccessibleName("Zoom: 100 %");
      const readoutBox = await layoutBox(readout);
      assert.ok(
        canvas.x + canvas.width - (readoutBox.x + readoutBox.width) < 120 &&
          canvas.y + canvas.height - (readoutBox.y + readoutBox.height) < 120,
        "The zoom readout is not at the canvas's lower trailing corner",
      );
      await input.touch([await stableCenter(frame.getByRole("button", { name: "Zoom in", exact: true }))]);
      await expect(readout).not.toHaveAccessibleName("Zoom: 100 %");
      await input.touch([await stableCenter(frame.getByRole("button", { name: "Zoom out", exact: true }))]);
      await expect(readout).toHaveAccessibleName("Zoom: 100 %");

      await chooseTool(frame, input, "Lasso");
      const corners = await Promise.all(
        [[-0.3, -0.3], [2.3, -0.3], [2.3, 1.3], [-0.3, 1.3], [-0.3, -0.2]].map(([x, y]) => figurePoint(frame, x, y)),
      );
      await input.penStroke(corners);
      const selection = async () => [...(await editorDebug(page)).selection].sort();
      await expect.poll(selection).toEqual(["path:0"]);
      const source = (await editorDebug(page)).source;

      const menuItems = [
        "Zoom to Fit",
        "Zoom to Selection",
        "Normal Size",
        ...[10, 20, 50, 100, 200, 500, 1000].map((percent) => `${percent} %`),
      ];
      for (const item of menuItems) {
        await input.touch([await stableCenter(readout)]);
        const menu = frame.getByRole("menu", { name: "Zoom" });
        await expect(menu.getByRole("menuitem")).toHaveText(menuItems);
        await input.touch([await stableCenter(menu.getByRole("menuitem", { name: item, exact: true }))]);
        await expect(menu).toHaveCount(0);
        if (item.endsWith(" %")) await expect(readout).toHaveAccessibleName(`Zoom: ${item}`);
        if (item === "Normal Size") await expect(readout).toHaveAccessibleName("Zoom: 100 %");
        assert.equal((await editorDebug(page)).source, source, `${item} changed the source`);
        assert.deepEqual(await selection(), ["path:0"], `${item} changed the selection`);
      }

      const snap = snapToggle(frame);
      const snapBox = await layoutBox(snap);
      assert.ok(
        snapBox.x - canvas.x < 120 && canvas.y + canvas.height - (snapBox.y + snapBox.height) < 120,
        "Snap is not at the canvas's lower leading corner",
      );
      const pressed = await snap.getAttribute("aria-pressed");
      await input.touch([await stableCenter(snap)]);
      await expect(snap).toHaveAttribute("aria-pressed", pressed === "true" ? "false" : "true");
      await input.touch([await stableCenter(snappingRules(frame))]);
      const rules = frame.getByRole("dialog").filter({ has: frame.getByRole("button", { name: "Lattice", exact: true }) });
      for (const rule of ["Lattice", "Objects", "Alignment", "Angle"]) {
        await expect(rules.getByRole("button", { name: rule, exact: true })).toHaveAttribute("aria-pressed", /true|false/);
      }
    },
  );

    story({}, "restores its accepted tool and viewport in a fresh editor session", async function () {
    await author(circleFigure);
    const frame = editorFrame(page);
    await chooseTool(frame, "mouse", "Pen");
    const viewport = frame.locator('[data-canvas-viewport="true"]');
    await viewport.scrollIntoViewIfNeeded();
    const box = (await viewport.boundingBox())!;
    const originalScale = await frame
      .locator("[data-canvas-scale]")
      .getAttribute("data-canvas-scale");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -180);
    await page.keyboard.up("Control");
    await expect(frame.locator("[data-canvas-scale]")).not.toHaveAttribute(
      "data-canvas-scale",
      originalScale!,
    );
    const saved = await canvasSnapshot();
    assert.equal(saved.state.tool, "addFreehand");
    const displayedCircle = frame.locator(
      '[data-canvas-viewport="true"] circle[data-source-id="path:0"]',
    );
    await expect(displayedCircle).toBeVisible();
    const before = await placeOnCanvas(frame, displayedCircle);
    await page.reload();
    await editorReady(page);
    const restored = await canvasSnapshot();
    assert.equal(restored.source, saved.source);
    assert.deepEqual(restored.state, saved.state);
    await expect(toolbarItem(frame, "Pen")).toHaveAttribute("aria-pressed", "true");
    assert.equal(
      await frame.locator("[data-canvas-scale]").getAttribute("data-canvas-scale"),
      String(saved.state.viewport.scale),
    );
    await expect(async () => {
      const after = await placeOnCanvas(frame, displayedCircle);
      const keys = ["x", "y", "width", "height"] as const;
      expect(
        Math.max(...keys.map((key) => Math.abs(after[key] - before[key]))),
        "The restored circle is drawn where it was saved",
      ).toBeLessThan(1);
    }).toPass({ timeout: 5_000 });
  });
});
