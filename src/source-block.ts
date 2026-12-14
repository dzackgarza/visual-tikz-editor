export { type TikzSourceBlock, contiguousSourceLineRanges, tikzBlockHasContiguousSource } from "@dzack/tikz-render/source-block";

const BLANK = String.raw`(?:\s|%[^\n]*(?:\n|$))*`;
const TIKZCD_START_RE = new RegExp(String.raw`^${BLANK}(?:\\\[${BLANK})?\\begin\{tikzcd\}`, "u");

export function isTikzcdSource(text: string): boolean {
  return TIKZCD_START_RE.test(text);
}
