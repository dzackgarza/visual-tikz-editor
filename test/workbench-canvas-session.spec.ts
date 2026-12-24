import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import {
  canvasSession,
  canvasSnapshot,
  canvasSnapshotReply,
  postCanvasCommand,
  requestCanvasSnapshot,
} from "./editor-snapshot";
import {
  BEHAVIOUR_VIEWPORTS,
  editorFrame,
  editorReady,
  fitDiagram,
  storyScreenshot,
  TabletInput,
} from "./tablet";
import {
  author,
  chooseTool,
  circleFigure,
  context,
  copyTikz,
  documentHistory,
  page,
  storedSource,
  story,
  toolbarItem,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `keeps palm contact out of pen drawing and supports finger pan and pinch afterward in ${tablet.name}`,
      async function () {
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        await author(circleFigure);
        const frame = editorFrame(page);
        await chooseTool(frame, "mouse", "Pen");
        const input = await TabletInput.attach(page);
        const viewport = frame.locator('[data-canvas-viewport="true"]');
        await viewport.scrollIntoViewIfNeeded();
        const box = (await viewport.boundingBox())!;
        const x = box.x + box.width * 0.3,
          y = box.y + box.height * 0.55;
        await input.penDown({ x, y });
        for (let i = 1; i <= 20; i++) {
          if (i === 5) {
            await input.palm({ x: x + 160, y: y + 50 }, "touchStart");
          }
          if (i === 10) {
            await input.palm({ x: x + 180, y: y + 70 }, "touchMove");
          }
          await input.penMove({ x: x + i * 5, y });
        }
        await input.palm({ x: x + 180, y: y + 70 }, "touchEnd");
        await input.penUp({ x: x + 100, y });
        await copyTikz();
        await expect
          .poll(() => page.evaluate(() => navigator.clipboard.readText()))
          .toMatch(/workbench-ink:/);
        await fitDiagram(frame, input);
        const drawn = await canvasSnapshot();
        assert.equal(drawn.originalInk.length, 1);
        assert.ok(
          drawn.originalInk[0].stroke.samples.length >= 22,
          "Palm contact must not replace the pen drag",
        );
        await expect(toolbarItem(frame, "Pen")).toHaveAttribute("aria-pressed", "true");
        await input.touch([
          { x, y },
          { x: x + 55, y: y + 35 },
        ]);
        const panned = await canvasSnapshot();
        assert.equal(panned.source, drawn.source);
        assert.notDeepEqual(panned.state.viewport, drawn.state.viewport);
        await fitDiagram(frame, input);
        const beforePinch = await canvasSnapshot();
        await input.pinch({ x: x + 40, y }, 80, 140);
        const pinched = await canvasSnapshot();
        assert.equal(pinched.source, drawn.source);
        assert.ok(pinched.state.viewport.scale > beforePinch.state.viewport.scale);
        await expect(toolbarItem(frame, "Pen")).toHaveAttribute("aria-pressed", "true");
        await storyScreenshot(page, `palm-pan-pinch-${tablet.name}`);
      },
    );
  }

  story(
    { resources: "standalone/public" },
    "carries one drawing through drawing, a stale load, undo, redo, a cancelled snapshot, and a reopened session",
    async function () {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      let gate: Promise<void> | null = null;
      let exporting = false;
      await page.route("**/image-resource.svg", async (route) => {
        if (gate !== null) {
          exporting ||= route.request().resourceType() === "fetch";
          await gate;
        }
        await route.continue();
      });
      const authored = String.raw`\begin{tikzpicture}
% a comment the editor must keep
\pgfmathsetmacro{\side}{2}
\foreach \k in {0,1,2} { \draw[blue] (\k,0) rectangle ++(\side/2,1); }
\node at (5,0) {\includegraphics[width=1cm]{image-resource.svg}};
\end{tikzpicture}`;
      const frame = editorFrame(page);
      const strokes = (source: string) => (source.match(/^[ \t]*% workbench-ink:/gm) ?? []).length;
      const draw = async (across: number, down: number) => {
        const bounds = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        const x = bounds.x + bounds.width * across;
        const y = bounds.y + bounds.height * down;
        await page.mouse.move(x, y);
        await page.mouse.down();
        for (let step = 1; step <= 12; step++) {
          await page.mouse.move(
            x + (100 * step) / 12,
            y + (30 * step) / 12 - 40 * Math.sin((Math.PI * step) / 12),
          );
        }
        await page.mouse.up();
      };
      const undo = () => documentHistory("Undo").click();
      const redo = () => documentHistory("Redo").click();

      const initial = await canvasSession();
      await author(authored);
      const loaded = await canvasSnapshot();
      assert.equal(loaded.source, authored);
      assert.equal(loaded.revision, initial.revision);

      await chooseTool(frame, "mouse", "Pen");
      await draw(0.2, 0.25);
      await expect.poll(storedSource).toMatch(/workbench-ink-end:/);
      const drawn = await storedSource();
      assert.equal(strokes(drawn), 1);
      for (const line of authored.split("\n")) {
        assert.ok(drawn.includes(line), `The drawn source lost the authored line ${line}:\n${drawn}`);
      }
      const accepted = await canvasSnapshot();
      assert.equal(accepted.source, drawn);
      assert.equal(accepted.revision, loaded.revision);
      assert.notEqual(accepted.svg, loaded.svg, "The snapshot does not show the drawn stroke");

      await postCanvasCommand({
        action: "load",
        sessionId: accepted.sessionId,
        revision: accepted.revision,
        requestId: randomUUID(),
        fileName: "fixture.tikz",
        autosave: 0,
        source: String.raw`\begin{tikzpicture}\draw (0,0) circle (1cm);\end{tikzpicture}`,
      });
      const retained = await canvasSnapshot();
      assert.equal(retained.source, drawn);
      assert.equal(retained.svg, accepted.svg);

      await undo();
      await expect.poll(storedSource).toBe(authored);
      assert.equal((await canvasSnapshot()).svg, loaded.svg);
      await redo();
      await expect.poll(storedSource).toBe(drawn);
      await copyTikz();
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(drawn);
      const redone = await canvasSnapshot();
      assert.equal(redone.source, drawn);
      assert.equal(redone.svg, accepted.svg);

      let release!: () => void;
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const pending = await requestCanvasSnapshot();
      await expect.poll(() => exporting).toBe(true);
      await postCanvasCommand({
        action: "cancel",
        ...(await canvasSession()),
        requestId: randomUUID(),
        targetRequestId: pending,
      });
      const cancelled = await canvasSnapshotReply(pending);
      assert.ok(
        cancelled.status === "failed" && cancelled.error === "cancelled",
        JSON.stringify(cancelled),
      );
      release();
      gate = null;
      const saved = await canvasSnapshot();
      assert.equal(saved.source, drawn);
      assert.equal(saved.svg, accepted.svg);
      assert.equal(saved.state.tool, "addFreehand");

      await page.reload();
      await editorReady(page);
      const code = page.getByRole("button", { name: "Code: left sidebar", exact: true });
      if ((await code.getAttribute("aria-pressed")) === "false") {
        await code.click();
      }
      const restored = await canvasSnapshot();
      assert.equal(restored.source, drawn);
      assert.deepEqual(restored.state, saved.state);
      assert.equal(restored.svg, saved.svg);
      await expect(toolbarItem(frame, "Pen")).toHaveAttribute("aria-pressed", "true");
      await draw(0.2, 0.45);
      await expect.poll(async () => strokes(await storedSource())).toBe(2);
      const continued = await canvasSnapshot();
      assert.equal(continued.source, await storedSource());
      assert.ok(
        continued.source.includes(drawn.slice(0, drawn.lastIndexOf("\\end{tikzpicture}"))),
        `The first stroke changed:\n${continued.source}`,
      );
      assert.notEqual(continued.svg, saved.svg, "The snapshot does not show the second stroke");
      await undo();
      await expect.poll(storedSource).toBe(drawn);
    },
  );
});
