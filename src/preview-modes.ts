
import type { TikzLivePreviewTarget } from "@dzack/tikz-render/live-preview";
import { quiverSourceError } from "./quiver-bridge";
import { tikzBlockHasContiguousSource } from "./source-block";

export type TikzPreviewModeId = "tikz" | "quiver" | "visual";

export interface TikzPreviewModeDescriptor {
  id: TikzPreviewModeId;
  label: string;
  refreshable: boolean;
    supports: (target: TikzLivePreviewTarget) => boolean;
    sourceError: (target: TikzLivePreviewTarget) => string | null;
}
const TIKZPICTURE_RE = /\\begin\{tikzpicture\}[\s\S]*\\end\{tikzpicture\}/u;

export function tikzEditorMode(target: TikzLivePreviewTarget): "quiver" | "visual" {
  return target.language === "tikzcd" ? "quiver" : "visual";
}

export const TIKZ_PREVIEW_MODES: readonly TikzPreviewModeDescriptor[] = [
  {
    id: "tikz",
    label: "TeX render",
    refreshable: true,
    supports: () => true,
    sourceError: () => null,
  },
  {
    id: "quiver",
    label: "Quiver canvas",
    refreshable: false,
    supports: (target) => tikzEditorMode(target) === "quiver",
    sourceError: quiverSourceError,
  },
  {
    id: "visual",
    label: "Drawing canvas",
    refreshable: false,
    supports: (target) => tikzEditorMode(target) === "visual",
    sourceError: (target) =>
      !tikzBlockHasContiguousSource(target)
        ? "Move this diagram out of the surrounding Markdown block to use the visual editor"
        :
          target.source.trim() !== "" && !TIKZPICTURE_RE.test(target.source)
          ? "The visual editor requires a \\begin{tikzpicture} ... \\end{tikzpicture} environment"
          : null,
  },
];

export function defaultTikzPreviewMode(target: TikzLivePreviewTarget): TikzPreviewModeId {
  return target.language === "tikzcd" ? "quiver" : "tikz";
}
