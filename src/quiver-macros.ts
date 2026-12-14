
import type { MathJaxMacro } from "@dzack/tikz-render/mathjax-config";
import { tikzTemplateQuiverMacros } from "@dzack/tikz-render/tikz-render";

export interface QuiverMacroProjection {
    macros: Record<string, string>;
    unsupported: string[];
}

export function projectQuiverMacros(
  mathJaxMacros: Record<string, MathJaxMacro>,
  tikzTemplatePath: string,
): QuiverMacroProjection {
  const macros: Record<string, string> = {};
  const unsupported = new Set<string>();

  for (const [name, definition] of Object.entries(mathJaxMacros).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const key = `\\${name}`;
    if (typeof definition === "string") {
      macros[key] = definition;
      continue;
    }

    const [body, _requiredArguments, optionalDefault] = definition;
    if (optionalDefault !== undefined) {
      unsupported.add(key);
      continue;
    }
    macros[key] = body;
  }

  for (const [key, definition] of Object.entries(tikzTemplateQuiverMacros(tikzTemplatePath))) {
    macros[key] = definition;
    unsupported.delete(key);
  }

  return {
    macros: Object.fromEntries(Object.entries(macros).sort(([a], [b]) => a.localeCompare(b))),
    unsupported: [...unsupported].sort((a, b) => a.localeCompare(b)),
  };
}

export type QuiverMacrosIPCResponse = QuiverMacroProjection;
