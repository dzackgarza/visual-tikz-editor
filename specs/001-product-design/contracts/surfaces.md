# Contract: surfaces

This contract states what each surface holds, in order, with the accessible name that a browser
story finds it by. A control on a surface that this contract does not list is a defect (SC-002).
Each symbol is from the sets of [research](../research.md) R7; each control has a hit region of at
least 44 × 44 pt (Principle II).

## Document bar

| Group | Control | Accessible name | Symbol | Press |
| --- | --- | --- | --- | --- |
| Leading | Title | the file name | text | Opens the title menu: New tikzpicture, New tikzcd, a separator, Open…, a separator, Save, Save As… |
| Leading | Save state | "Saved", "Not saved", "Saving", "Changed on disk" | text, beside the title | None |
| Centre | Undo | "Undo" | `RiArrowGoBackLine` | Undoes the last edit of the document, in every view (FR-012b); dimmed when nothing to undo |
| Centre | Redo | "Redo" | `RiArrowGoForwardLine` | Redoes the last undone edit, in every view; dimmed when nothing to redo |
| Trailing | View | "View" | `RiLayoutColumnLine` | Opens View: the document's editor, Render; then Grid, Rulers, Guides, Output Bounds |
| Trailing | Code | "Code" | `RiCodeLine` | Opens or closes the Code panel (FR-015) |
| Trailing | Layers | "Layers" | `RiStackLine` | Opens or closes the Layers panel |
| Trailing | Properties | "Properties" | `RiEqualizerLine` | Opens or closes Properties: the selection, or the figure with nothing selected (FR-060a) |
| Trailing | Share and Export | "Share and Export" | `RiShareBoxLine` | Opens Copy TikZ, a separator, then PDF…, SVG…, PNG… |
| Trailing | More | "More" | `RiMoreLine` | Opens Settings… |

The bar is one row at every window width and every save state. The save state takes the width the buttons leave, on at most two lines inside the row, and ends in "…" when it does not fit; its whole text is its tooltip. The title gives up width only after the save state has none. The bar's height never changes, so the canvas keeps its place while the save state changes ([#103](https://github.com/dzackgarza/visual-tikz-editor/issues/103)).

## Drawing toolbar

Order: Lasso, Pen, Eraser, Shapes, Text, Fill, a separator, the active tool's presets, the + slot.

| Control | Accessible name | Symbol | First tap | Tap on the active control |
| --- | --- | --- | --- | --- |
| Lasso | "Lasso" | Lucide `lasso` | Activates | Opens or closes its Active Tool Menu |
| Pen | "Pen" | fork's Freehand icon | Activates | Same |
| Eraser | "Eraser" | `RiEraserLine` | Activates | Same |
| Shapes | "Shapes" | fork's Geometry icon | Activates the last variant | Same |
| Text | "Text" | fork's Label icon | Activates the last kind | Same |
| Fill | "Fill" | fork's Bucket icon | Activates | Same |
| Preset *n* | "Colour *n*: *value*" | a swatch | Sets the tool's colour and the selection's colour | Opens or closes the colour options |
| + | "Add colour" | `RiAddLine` | Opens the colour options for a new preset | — |

A hold on any tool opens its Active Tool Menu, activating the tool first when it is not active (FR-009). The toolbar moves by its grip only and docks to any screen edge (FR-010).

## Active Tool Menu

Anchored beside the toolbar at the active tool. Contents per tool: [data model](../data-model.md),
Tool. During a construction, from its first placed point, it also holds Cancel and, for an open path, Finish (FR-032); each ends the construction and closes the menu.

## Colour options

Anchored at the preset. Contents: the palette (the colour collections of Settings), the colour
wheel, Opacity, Hex, the exact `xcolor` field, then Edit (remove and reorder presets).

## Object menu

Anchored above the selection. Only the commands that apply, then More. Per selection:

| Selection | Commands |
| --- | --- |
| One curve | Edit Points, Simplify, Restore Original Stroke (when an original exists), Lock, Duplicate, More |
| One shape | Lock, Duplicate, More |
| One group | Ungroup, Lock, Duplicate, More |
| Several objects | Align, Distribute, Group, Lock, Duplicate, More |
| Points in Edit Points | Smooth, Corner, Split, Delete, Done |

More holds Cut, Copy, Paste, Delete, Transform, Reorder, Repeat….

## Canvas controls

| Place | Control | Accessible name | Press |
| --- | --- | --- | --- |
| Lower trailing corner | Zoom out, readout, Zoom in | "Zoom out", "Zoom: *n* %", "Zoom in" | The readout opens Zoom to Fit, Zoom to Selection, Normal Size, 10–1000 % |
| Lower leading corner | Snap | "Snap" (pressed state on or off) | Turns snapping on or off |
| Beside Snap | Snap rules | "Snapping rules" | Opens Lattice, Objects, Alignment, Angle as toggles |

## Status line

Under the canvas. It holds one text, accessible name "Pointer position", that reads the pointer's
*x* and *y* in figure coordinates, as the source writes them (FR-044, research R10). It holds no
control and no other text.

## Panels

Code, Layers, and Properties: one open at a time (FR-060); a side pane in landscape, a sheet with medium and large
detents in portrait; each has its title and a close button.

## Text

No surface shows a sentence (FR-070). A tooltip shows on pointer hover only and holds the
control's name and shortcut (research R11).
