
import type { TikzRenderSuccess } from "@dzack/tikz-render/live-preview";
import type { QuiverMacroProjection } from "./quiver-macros";
import type { TikzRenderRequest, TikzRenderResult } from "@dzack/tikz-render/tikz-render";
import type { EditorState } from "../vendor/tikz-editor/fork/apps/zettlr-embed/src/editor-state";
import type { ChangedRange } from "../vendor/tikz-editor/fork/apps/zettlr-embed/src/commands";

export type { ChangedRange, HostCommand } from "../vendor/tikz-editor/fork/apps/zettlr-embed/src/commands";
export type {
  CommandFailure,
  CommandReply,
  EditorEvent,
  EditorNotification,
} from "../vendor/tikz-editor/fork/apps/zettlr-embed/src/events";
export { editorStateSchema } from "../vendor/tikz-editor/fork/apps/zettlr-embed/src/editor-state";
export {
  commandReplySchema,
  editorEventSchema,
  editorNotificationSchema,
} from "../vendor/tikz-editor/fork/apps/zettlr-embed/src/events";
export type { EditorState } from "../vendor/tikz-editor/fork/apps/zettlr-embed/src/editor-state";
export type { OriginalStroke } from "../vendor/tikz-editor/fork/apps/zettlr-embed/src/original-ink";
export type {
  EditorSnapshot,
  EditorSnapshotResult,
} from "../vendor/tikz-editor/fork/apps/zettlr-embed/src/snapshot-protocol";
export { requestEditorSnapshot } from "./editor-snapshot";
export { requestEditorSource } from "./editor-source";

export type TikzWorkbenchTheme = "light" | "dark";

export interface SourceEdit {
  from: number;
  to: number;
  insert: string;
}

export interface TikzWorkbenchRendering {
  render: (request: TikzRenderRequest) => Promise<TikzRenderResult>;
  figureUrl: (figure: TikzRenderSuccess) => string;
}

export interface TikzWorkbenchQuiver {
  macros: () => Promise<QuiverMacroProjection>;
  url: string;
}

export interface TikzWorkbenchHost {
    readSource: (from: number, to: number) => string;
    writeSource: (edits: readonly SourceEdit[], step: string) => void;
    takeChangedRanges: () => ChangedRange[] | null;
    rendering: TikzWorkbenchRendering;
    quiver: TikzWorkbenchQuiver;
    imageBaseUrl: (docPath: string) => string;
    editorUrl: string;
    selectSource: (from: number, to: number) => void;
    clipboard?: { readText: () => Promise<string>; writeText: (text: string) => Promise<void> };
    viewState: () => EditorState | undefined;
    saveViewState: (state: EditorState) => Promise<void>;
    savePreference?: (key: string, value: string) => Promise<void>;
    requestSave?: () => void;
  reportError: (message: string, error: unknown) => void;
}
