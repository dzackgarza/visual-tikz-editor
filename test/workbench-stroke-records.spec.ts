import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import { canvasSnapshot } from "./editor-snapshot";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  fitDiagram,
  stableCenter,
  strokePoint,
  TabletInput,
} from "./tablet";
import {
  author,
  chooseTool,
  circleFigure,
  context,
  copyTikz,
  figureAxes,
  lastPath,
  page,
  paintedGeometry,
  recordedDrawing,
  setPenSimplification,
  simplifyStroke,
  storedSource,
  story,
  toolbarItem,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  const unreadableInkRecord = encodeURIComponent(
    JSON.stringify({
      key: "k1",
      color: "black",
      intent: "geometry",
      samples: [
        { x: 2, y: 2, time: 0 },
        { x: 4, y: 4, time: 16 },
        { x: 6, y: 3, time: 32 },
      ],
    }),
  );

  const unreadableInkFigure = [
    String.raw`\begin{tikzpicture}`,
    String.raw`\draw (0,0) -- (10,0);`,
    String.raw`\draw (0,0) -- (0,10);`,
    `% workbench-ink:${unreadableInkRecord}`,
    String.raw`\begin{scope}`,
    String.raw`\draw (2,2) -- (4,4) -- (6,3);`,
    String.raw`\end{scope}`,
    "% workbench-ink-end:k1",
    String.raw`\path[use as bounding box] (-2,-2) rectangle (12,12);`,
    String.raw`\end{tikzpicture}`,
  ].join("\n");

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `a stroke record the editor cannot read leaves its drawing on the canvas, is reported, and stays in the source, in ${tablet.name}`,
      async function () {
        await author(unreadableInkFigure);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const source = async () => (await editorDebug(page)).source;
        await expect
          .poll(
            async () =>
              [
                ...new Set(
                  await frame
                    .locator("svg path[data-source-id]")
                    .evaluateAll((paths) => paths.map((path) => path.getAttribute("data-source-id"))),
                ),
              ].sort(),
            { message: "The canvas does not show the two axes, the drawing of the record and the bounding box" },
          )
          .toEqual(["path:0", "path:1", "path:3", "path:4"]);
        await expect(frame.getByTestId("canvas-warning-message"), "The unreadable record is not reported").toContainText(
          "1 stroke record cannot be read",
        );
        await fitDiagram(frame, input);
        const at = await figureAxes(frame);
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([at(3, 3)]);
        await expect
          .poll(async () => (await editorDebug(page)).selection.length, { message: "A tap did not select the drawing" })
          .toBe(1);
        await chooseTool(frame, input, "Pen");
        await input.penStroke(Array.from({ length: 12 }, (_, i) => at(2 + i * 0.4, 7 + Math.sin(i) * 0.3)));
        await expect
          .poll(async () => ((await source()).match(/% workbench-ink:/g) ?? []).length, { message: "The new stroke was not recorded" })
          .toBe(2);
        expect(await source(), "The unreadable record left the source").toContain(`% workbench-ink:${unreadableInkRecord}`);
      },
    );
  }

  story(
    {},
    "retains pen samples when the drawing rail fits a stroke",
    async function () {
      await author(circleFigure);
      const frame = editorFrame(page);
      await chooseTool(frame, "mouse", "Pen");
      const viewport = frame.locator('[data-canvas-viewport="true"]');
      await viewport.scrollIntoViewIfNeeded();
      const bounds = (await viewport.boundingBox())!;
      const cdp = await context.newCDPSession(page);
      const x = bounds.x + bounds.width * 0.35,
        y = bounds.y + bounds.height * 0.5;
      await cdp.send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x,
        y,
        button: "left",
        buttons: 1,
        clickCount: 1,
        pointerType: "pen",
        force: 0.4,
        tiltX: 12,
        tiltY: -8,
      });
      for (let i = 1; i <= 20; i++) {
        await cdp.send("Input.dispatchMouseEvent", {
          type: "mouseMoved",
          x: x + i * 6,
          y: y + Math.sin(i) * 2,
          button: "left",
          buttons: 1,
          pointerType: "pen",
          force: 0.4 + i / 100,
          tiltX: 12,
          tiltY: -8,
        });
      }
      await cdp.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: x + 120,
        y,
        button: "left",
        buttons: 0,
        clickCount: 1,
        pointerType: "pen",
      });
      await expect.poll(storedSource).toMatch(/workbench-ink:/);
      const snapshot = await canvasSnapshot();
      assert.equal(snapshot.originalInk.length, 1);
      const samples = snapshot.originalInk[0].stroke.samples;
      assert.ok(samples.length >= 22);
      assert.ok(
        samples.some(
          (sample) => sample.pressure !== undefined && Math.abs(sample.pressure - 0.5) < 0.01,
        ),
      );
      assert.ok(samples.some((sample) => sample.tiltX === 12 && sample.tiltY === -8));
    },
  );

  it("keeps a handwritten loop as drawn ink, with every pen sample", async function () {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const frame = editorFrame(page);
    const box = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
    const x = box.x + box.width * 0.4,
      y = box.y + box.height * 0.55;
    await frame.locator("body").evaluate(() => {
      const received: { time: number; pressure: number }[] = [];
      (window as unknown as { receivedPen: typeof received }).receivedPen = received;
      for (const kind of ["pointerdown", "pointermove", "pointerup"]) {
        window.addEventListener(
          kind,
          (event) => {
            const pointer = event as PointerEvent;
            if (pointer.pointerType !== "pen") {
              return;
            }
            const coalesced = pointer.getCoalescedEvents();
            for (const sample of coalesced.length ? coalesced : [pointer]) {
              received.push({ time: sample.timeStamp, pressure: sample.pressure });
            }
          },
          true,
        );
      }
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: x + 35,
      y,
      button: "left",
      buttons: 1,
      clickCount: 1,
      pointerType: "pen",
      force: 0.5,
    });
    for (let i = 1; i <= 40; i++) {
      await cdp.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: x + 35 * Math.cos((i * Math.PI) / 20),
        y: y + 35 * Math.sin((i * Math.PI) / 20),
        button: "left",
        buttons: 1,
        pointerType: "pen",
        force: 0.5,
      });
    }
    await cdp.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: x + 35,
      y,
      button: "left",
      buttons: 0,
      clickCount: 1,
      pointerType: "pen",
    });
    await copyTikz();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain("workbench-ink-end:");
    const source = await page.evaluate(() => navigator.clipboard.readText());
    const record = /% workbench-ink:([^\r\n]+)/.exec(source);
    assert.ok(record);
    const packed = JSON.parse(decodeURIComponent(record[1])).samples as { fields: string[]; rows: (number | null)[][] };
    const original = {
      samples: packed.rows.map((row) => Object.fromEntries(packed.fields.map((field, index) => [field, row[index]]))),
    };
    assert.ok(original.samples.length >= 42);
    const received = await frame
      .locator("body")
      .evaluate(
        () =>
          (window as unknown as { receivedPen: { time: number; pressure: number }[] }).receivedPen,
      );
    assert.deepEqual(
      original.samples.map((sample) => ({
        time: sample.time,
        pressure: sample.pressure,
      })),
      received,
      "Stored originals retain every delivered pen sample in order",
    );
    assert.equal(
      (source.match(/ circle /g) ?? []).length,
      0,
      "The handwritten loop must not become a circle",
    );
  });

  story(
    {},
    "preserves a short pen stroke even when interpretation has no fit",
    async function () {
      await author(circleFigure);
      const frame = editorFrame(page);
      await chooseTool(frame, "mouse", "Pen");
      const box = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
      const x = box.x + box.width * 0.3,
        y = box.y + box.height * 0.55;
      const cdp = await context.newCDPSession(page);
      await cdp.send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x,
        y,
        button: "left",
        buttons: 1,
        clickCount: 1,
        pointerType: "pen",
        force: 0.5,
      });
      await cdp.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: x + 3,
        y: y + 2,
        button: "left",
        buttons: 1,
        pointerType: "pen",
        force: 0.6,
      });
      await cdp.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: x + 3,
        y: y + 2,
        button: "left",
        buttons: 0,
        clickCount: 1,
        pointerType: "pen",
      });
      await expect.poll(storedSource).toMatch(/workbench-ink:/);
      const result = await canvasSnapshot();
      assert.equal(result.originalInk.length, 1);
      assert.ok(result.originalInk[0].stroke.samples.length >= 3);
      assert.ok(result.svg.includes(`data-source-id="${result.originalInk[0].sourceIds[0]}"`));
      await expect(toolbarItem(frame, "Pen")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    },
  );

  story(
    {},
    "writes a drawn stroke's record on whole lines directly after the authored lines",
    async function () {
      await author(circleFigure);
      const frame = editorFrame(page);
      await expect.poll(storedSource).toBe(circleFigure);
      const authored = circleFigure;
      const body = authored.slice(0, authored.lastIndexOf("\\end{tikzpicture}"));
      assert.ok(body.endsWith(";\n"), "The fixture's last authored line ends before the closing line");
      await chooseTool(frame, "mouse", "Pen");
      const bounds = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
      await page.mouse.move(bounds.x + bounds.width * 0.2, bounds.y + bounds.height * 0.25);
      await page.mouse.down();
      await page.mouse.move(bounds.x + bounds.width * 0.2 + 100, bounds.y + bounds.height * 0.25 + 30, {
        steps: 12,
      });
      await page.mouse.up();
      await expect.poll(storedSource).toMatch(/% workbench-ink-end:/);
      const drawn = await storedSource();
      const record = drawn.slice(body.length, drawn.lastIndexOf("\\end{tikzpicture}"));
      assert.ok(drawn.startsWith(body), `The authored lines changed:\n${drawn}`);
      const lines = record.split("\n");
      assert.equal(lines.pop(), "", "The record ends its last line");
      assert.deepEqual(
        lines.filter((line) => line === "" || /^[ \t]/.test(line)),
        [],
        `The record has a blank or indented line:\n${record}`,
      );
      assert.match(lines[0], /^% workbench-ink:/);
      assert.equal(lines[1], "\\begin{scope}");
      assert.match(lines[lines.length - 1], /^% workbench-ink-end:/);
    },
  );

  story(
    {},
    "simplifies the newly drawn stroke instead of identical drawing text in a later figure",
    async function () {
      const frame = editorFrame(page);
      const input = await TabletInput.attach(page);
      const restore = frame.getByRole("button", { name: "Restore Original Stroke", exact: true });
      const currentSource = async () => (await editorDebug(page)).source;
      const tap = async (target: Locator) => input.touch([await stableCenter(target)]);
      const first = String.raw`\begin{tikzpicture}
\draw[blue] (0,0) circle (1cm);
\end{tikzpicture}`;
      const second = String.raw`\begin{tikzpicture}
\draw[red] (0,0) rectangle (3,2);
\end{tikzpicture}`;
      const draw = async () => {
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Pen");
        const bounds = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        const start = { x: bounds.x + bounds.width * 0.35, y: bounds.y + bounds.height * 0.6 };
        await input.penStroke(
          Array.from({ length: 16 }, (_, i) => ({
            x: start.x + (110 * i) / 15,
            y: start.y + (25 * i) / 15,
          })),
        );
        await expect.poll(currentSource).toMatch(/workbench-ink-end:/);
        await simplifyStroke(frame, input, lastPath(frame));
        await expect(restore).toBeVisible();
      };
      await author(`${first}\n${second}`);
      await tap(frame.getByRole("button", { name: "Figure 1", exact: true }));
      await setPenSimplification(frame, input, "0");
      await draw();
      const fittedSource = await currentSource();
      await tap(restore);
      await expect.poll(currentSource).not.toBe(fittedSource);
      const raw = await canvasSnapshot();
      const originalDrawing = recordedDrawing(raw.source);
      const duplicateFigure = second.replace(
        "\\end{tikzpicture}",
        `${originalDrawing}\n\\end{tikzpicture}`,
      );
      const duplicateSource = `${first}\n${duplicateFigure}`;
      await author(duplicateSource);
      await tap(frame.getByRole("button", { name: "Figure 2", exact: true }));
      const laterBeforeDraw = await canvasSnapshot();
      assert.equal(laterBeforeDraw.state.activeFigureId, "figure:1");
      await tap(frame.getByRole("button", { name: "Figure 1", exact: true }));
      await draw();
      const fitted = await canvasSnapshot();
      assert.equal(fitted.state.activeFigureId, "figure:0");
      assert.equal(
        fitted.source.slice(
          fitted.source.indexOf("\\end{tikzpicture}") + "\\end{tikzpicture}".length,
        ),
        `\n${duplicateFigure}`,
      );
      assert.equal(fitted.originalInk.length, 1);
      assert.notEqual(fitted.originalInk[0].stroke.key, raw.originalInk[0].stroke.key);
      assert.deepEqual(
        fitted.originalInk[0].stroke.samples.map(({ x, y }) => [x, y]),
        raw.originalInk[0].stroke.samples.map(({ x, y }) => [x, y]),
      );
      const fittedDrawing = recordedDrawing(fitted.source);
      assert.notEqual(fittedDrawing, originalDrawing);
      await frame.locator('[data-canvas-viewport="true"]').press("Control+z");
      await expect
        .poll(currentSource)
        .toBe(fitted.source.replace(fittedDrawing, originalDrawing));
      const restored = await canvasSnapshot();
      assert.equal(recordedDrawing(restored.source), originalDrawing);
      assert.deepEqual(restored.originalInk, fitted.originalInk);
      await frame.locator('[data-canvas-viewport="true"]').press("Control+Shift+z");
      await expect.poll(currentSource).toBe(fitted.source);
      const drawing = frame
        .locator(`svg [data-source-id="${fitted.originalInk[0].sourceIds[0]}"]`)
        .first();
      await input.touch([await strokePoint(page, drawing, 0.3)]);
      await tap(restore);
      await expect.poll(currentSource).toBe(restored.source);
      await tap(frame.getByRole("button", { name: "Figure 2", exact: true }));
      const other = await canvasSnapshot();
      assert.equal(other.state.activeFigureId, "figure:1");
      assert.deepEqual(other.originalInk, []);
      assert.deepEqual(
        await paintedGeometry(other.svg),
        await paintedGeometry(laterBeforeDraw.svg),
      );
    },
  );
});
