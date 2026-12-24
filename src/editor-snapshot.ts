import {
  type EditorSnapshotResult,
  type SnapshotRequest,
  snapshotResultSchema,
} from "../vendor/tikz-editor/fork/apps/zettlr-embed/src/snapshot-protocol";
import { requestEditor } from "./editor-request";

export { snapshotResultSchema };

export function requestEditorSnapshot(
  frame: HTMLIFrameElement,
  target: Pick<SnapshotRequest, "sessionId" | "revision" | "source">,
  signal: AbortSignal,
): Promise<EditorSnapshotResult> {
  return requestEditor(
    frame,
    { action: "snapshot", ...target },
    snapshotResultSchema,
    signal,
    (requestId, error) => ({ event: "snapshot", status: "failed", ...target, requestId, error }),
  );
}
