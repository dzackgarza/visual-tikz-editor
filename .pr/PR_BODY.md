Closes #27

## What this does

Implements the dock's one press rule and per-tool options from [drawing-dock.md](docs/prior-art/drawing-dock.md) items 4–5.

- **One press rule** for every dock tool: the first press activates a tool with its last options and opens nothing; a second press on the active tool opens its Active Tool Menu; a further press closes it. A 420 ms hold opens the options of any tool and activates it first when needed.
- **Geometry (Shapes) and Text** now follow the same rule; their first press no longer opens a picker.
- **Tool options**
  - Lasso: Freehand, Ellipse, Rectangle.
  - Pen: width, line style, opacity, smoothing (0–1), simplification in cm, Keep original stroke.
  - Eraser: Partial and Whole stroke, size.
  - Geometry: the construction picker (with the circle/arc numeric entry).
  - Text: Text and Equation.
- **Eraser tooltip** names the current mode (`Eraser: Partial` / `Eraser: Whole stroke`) instead of claiming it erases whole strokes.
- **Eraser behaviour**: Whole stroke removes every touched stroke; Partial keeps the parts outside the sweep.
- Options are preferences held in the settings store (data-model `Tool.options[tool]`): they survive reopen and never enter the source.

## Specification reconciliation (VTE-27-E01)

- `specs/001-product-design/data-model.md` Pen row now lists width in pt, line style, smoothing (0 to 1), simplification in cm, opacity, keep original stroke.
- `specs/001-product-design/tasks.md` T028 binds the options to `Tool.options[tool]` and its persistence rule.
- `docs/prior-art/drawing-dock.md` and `docs/prior-art/selection-and-settings.md` state the same units.
- `docs/prior-art/stories.md` section #27 records the rewritten stories and shared helpers.

## Evidence

Commands run on this branch:

- `bun run typecheck` — passes.
- `bun run build` — passes.
- `npx mocha --no-config --no-package --require tsx --timeout 240000 test/workbench-browser.spec.ts --grep "the first press of|a long press opens the options|with Whole stroke the eraser removes|the Eraser's Active Tool Menu chooses|survive a restart|line style, opacity, and smoothing|Simplification in cm and Keep original stroke"` — 25 passing:
  - three-press sequence for every dock tool — Lasso, Pen, Eraser, Shapes, Text, and Fill — in portrait and landscape;
  - long press on an inactive tool;
  - eraser Whole stroke vs Partial story in both viewports;
  - the Eraser's tooltip naming Partial and then Whole stroke;
  - the Eraser Active Tool Menu's Whole stroke + size sweep;
  - Pen width, line style, opacity, smoothing, Simplification (cm), and Keep original stroke applying to the next stroke, and surviving a restart.
- `npx mocha ... test/tikz-editor-vendor.spec.ts` — 1 passing.
- Every dock/tool story: `--grep "dock|toolbar|Active Tool Menu|Eraser|Lasso|eraser|tool button"` — 40 passing, 0 failing. The six-tool press-rule loop and the Fill pair are covered by the 25-story targeted run above.
- `bun run test:logic` (the fork's logic suite) — 2900 passing, 2 skipped (208 test files).

