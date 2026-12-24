import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { HostCommand } from "../vendor/tikz-editor/fork/apps/zettlr-embed/src/commands";
import { type EditorSnapshot, type EditorSnapshotResult, snapshotResultSchema } from "../vendor/tikz-editor/fork/apps/zettlr-embed/src/snapshot-protocol";
import { editorDebug, editorReady } from "./tablet";
import { page } from "./workbench-story";

export async function canvasSession(): Promise<{ sessionId: string; revision: number }> {
  const session = await page.evaluate(() => window.canvasProtocol.session);
  assert.ok(session !== null, "The canvas has not loaded a source");
  return session;
}

export async function postCanvasCommand(command: HostCommand): Promise<void> {
  await page.evaluate((command) => {
    document
      .querySelector<HTMLIFrameElement>('iframe[title="TikZ visual editor"]')!
      .contentWindow!.postMessage(command, location.origin);
  }, command);
}

export async function requestCanvasSnapshot(): Promise<string> {
  const { source } = await editorDebug(page);
  const requestId = randomUUID();
  await postCanvasCommand({ action: "snapshot", ...(await canvasSession()), requestId, source });
  return requestId;
}

export async function canvasSnapshotReply(requestId: string): Promise<EditorSnapshotResult> {
  await expect
    .poll(() => page.evaluate((id) => id in window.canvasProtocol.snapshots, requestId), {
      timeout: 12000,
    })
    .toBe(true);
  return snapshotResultSchema.parse(
    await page.evaluate((id) => window.canvasProtocol.snapshots[id], requestId),
  );
}

export async function canvasSnapshot(): Promise<EditorSnapshot> {
  for (let attempt = 0; attempt < 3; attempt++) {
    await editorReady(page);
    const result = await canvasSnapshotReply(await requestCanvasSnapshot());
    if (result.status === "ready") {
      return result;
    }
    if (result.error !== "source-changed") {
      throw new Error(`Snapshot failed: ${result.error}`);
    }
  }
  throw new Error("Source changed during three consecutive snapshot requests");
}
