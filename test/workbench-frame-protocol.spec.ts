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
import { editorFrame, editorReady, pasteCode } from "./tablet";
import {
  author,
  circleFigure,
  context,
  copyTikz,
  documentPanelButton,
  page,
  storedSource,
  story,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  it("rejects a source notification from the right frame but the wrong session", async function () {
    await page.addInitScript(() => {
      window.addEventListener("message", (event) => {
        const message = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
        if (message?.event === "loaded") {
          (window as unknown as { editorLoad: { revision: number } }).editorLoad = message;
        }
      });
    });
    await page.reload();
    await editorReady(page);
    await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
    const authored = await page
      .locator(".cm-content .cm-line")
      .evaluateAll((lines) => lines.map((line) => line.textContent).join("\n"));
    const loaded = await page.evaluate(
      () => (window as unknown as { editorLoad: { revision: number } }).editorLoad,
    );
    await page.frames()[1].evaluate(({ revision }) => {
      window.parent.postMessage(
        JSON.stringify({
          event: "change",
          sessionId: crypto.randomUUID(),
          revision,
          source: String.raw`\begin{tikzpicture}\draw (0,0) rectangle (3,2);\end{tikzpicture}`,
        }),
        location.origin,
      );
    }, loaded);
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    assert.equal(
      await page
        .locator(".cm-content .cm-line")
        .evaluateAll((lines) => lines.map((line) => line.textContent).join("\n")),
      authored,
    );
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await copyTikz();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(authored);
    assert.equal(
      await page
        .locator(".cm-content .cm-line")
        .evaluateAll((lines) => lines.map((line) => line.textContent).join("\n")),
      authored,
    );
  });

  it("keeps authored source when a notification names a load operation", async function () {
    const sourcePane = page.locator(".cm-content");
    await pasteCode(page, String.raw`\begin{tikzpicture}
    \draw (0,0) circle (1cm);
    \end{tikzpicture}`);
    await editorReady(page);
    const authored = await sourcePane.innerText();
    await page.evaluate(() => {
      const editor = document.querySelector<HTMLIFrameElement>("iframe")!;
      editor.contentWindow!.postMessage(
        {
          event: "load",
          revision: 2,
          source: String.raw`\begin{tikzpicture}\draw (0,0) rectangle (2,1);\end{tikzpicture}`,
        },
        location.origin,
      );
    });
    await page.waitForTimeout(600);
    assert.equal(await sourcePane.innerText(), authored);
    const frame = editorFrame(page);
    await documentPanelButton("Properties").click();
    await expect(frame.getByRole("complementary", { name: "Properties" })).toBeVisible();
    await frame.getByRole("button", { name: "Close properties", exact: true }).click();
    await expect(frame.getByRole("complementary", { name: "Properties" })).toHaveCount(0);
    await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
    await expect(sourcePane).toBeVisible();
    assert.equal(await sourcePane.innerText(), authored);
  });

  story({}, "keeps the drawing when another frame sends an explicit load command", async function () {
    await author(circleFigure);
    const accepted = await canvasSnapshot();
    await page.evaluate(async () => {
      const sibling = document.createElement("iframe");
      sibling.name = "unrelated-frame";
      sibling.src = "about:blank";
      const loaded = new Promise((resolve) =>
        sibling.addEventListener("load", resolve, { once: true }),
      );
      document.body.append(sibling);
      await loaded;
    });
    const sibling = page.frame({ name: "unrelated-frame" })!;
    await sibling.evaluate(({ sessionId, revision }) => {
      parent.document
        .querySelector<HTMLIFrameElement>('iframe[title="TikZ visual editor"]')!
        .contentWindow!.postMessage(
          {
            action: "load",
            sessionId,
            revision: revision + 1,
            requestId: crypto.randomUUID(),
            fileName: "fixture.tikz",
            autosave: 0,
            source: String.raw`\begin{tikzpicture}\draw (0,0) rectangle (2,1);\end{tikzpicture}`,
          },
          parent.location.origin,
        );
    }, accepted);
    const retained = await canvasSnapshot();
    assert.equal(retained.source, accepted.source);
    assert.equal(retained.svg, accepted.svg);
    await expect.poll(storedSource).toBe(circleFigure);
  });

  story({}, "returns a revision-matched drawing of the authored source", async function () {
    const initial = await canvasSession();
    const source = String.raw`\begin{tikzpicture}
% preserve authored bytes
\draw[red] (0,0) rectangle (3,2);
\end{tikzpicture}`;
    await author(source);
    const result = await canvasSnapshot();
    assert.equal(result.source, source);
    assert.equal(result.revision, initial.revision);
    assert.equal(result.revision, (await canvasSession()).revision);
    assert.ok(result.localBounds, "The accepted drawing includes its local placement bounds");
    assert.ok(Math.abs(result.localBounds.maxX - result.localBounds.minX - 85.358) < 1);
    assert.ok(Math.abs(result.localBounds.maxY - result.localBounds.minY - 56.906) < 1);
    const drawing = await page.evaluate((svg) => {
      const document = new DOMParser().parseFromString(svg, "image/svg+xml");
      return {
        paths: [...document.querySelectorAll("path")].map((path) => path.getAttribute("d")),
        errors: document.querySelectorAll("parsererror").length,
      };
    }, result.svg);
    assert.equal(drawing.errors, 0);
    assert.ok(
      drawing.paths.some((path) => path !== null && path.includes("85.358")),
      "The exported view must contain the authored 3cm rectangle",
    );
    await page.screenshot({ path: "test-results/workbench/canvas-snapshot.png" });
  });

  story({}, "replies consistently when a completed snapshot request is repeated", async function () {
    await author(circleFigure);
    const accepted = await canvasSnapshot();
    await page.evaluate((id) => {
      delete window.canvasProtocol.snapshots[id];
    }, accepted.requestId);
    await postCanvasCommand({
      action: "snapshot",
      sessionId: accepted.sessionId,
      revision: accepted.revision,
      requestId: accepted.requestId,
      source: accepted.source,
    });
    assert.deepEqual(await canvasSnapshotReply(accepted.requestId), accepted);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await copyTikz();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(accepted.source);
  });

  story({}, "retains the current drawing when a load of no newer revision arrives from the shell", async function () {
    await author(String.raw`\begin{tikzpicture}
\draw[red] (0,0) rectangle (3,2);
\end{tikzpicture}`);
    const accepted = await canvasSnapshot();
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
    assert.equal(retained.source, accepted.source);
    assert.equal(retained.svg, accepted.svg);
  });

  story(
    { resources: "standalone/public" },
    "cancels a resource-pending snapshot and continues with a newer drawing",
    async function () {
      let release!: () => void;
      const delayed = new Promise<void>((resolve) => {
        release = resolve;
      });
      let exporting = false;
      await page.route("**/image-resource.svg", async (route) => {
        if (route.request().resourceType() === "fetch") {
          exporting = true;
        }
        await delayed;
        await route.continue();
      });
      await author(
        String.raw`\begin{tikzpicture}\node at (0,0) {\includegraphics[width=4cm]{image-resource.svg}};\end{tikzpicture}`,
      );
      const pending = await requestCanvasSnapshot();
      await expect.poll(() => exporting).toBe(true);
      assert.equal(
        await page.evaluate((id) => id in window.canvasProtocol.snapshots, pending),
        false,
        "The snapshot waits for its image resource",
      );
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
      const next = String.raw`\begin{tikzpicture}\draw[red] (0,0) rectangle (3,2);\end{tikzpicture}`;
      await author(next);
      release();
      const accepted = await canvasSnapshot();
      assert.equal(accepted.source, next);
      assert.ok(accepted.svg.includes("85.358"));
      assert.ok(!accepted.svg.includes("<image"));
    },
  );
});
