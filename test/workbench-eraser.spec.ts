import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  fitDiagram,
  stableCenter,
  strokePoint,
  TabletInput,
} from "./tablet";
import {
  activeToolMenu,
  author,
  chooseTool,
  documentHistory,
  page,
  story,
  toolbarItem,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `the Eraser's Active Tool Menu chooses Whole stroke and a size, and the next sweep removes every stroke within that size, in ${tablet.name}`,
      async function () {
        const authored = String.raw`\begin{tikzpicture}
\draw (-4,-4) -- (-4,4);
\draw (0,-4) -- (0,4);
\draw (4,-4) -- (4,4);
\end{tikzpicture}`;
        await author(authored);
        const frame = editorFrame(page);
        await expect(frame.locator("[data-source-id]")).toHaveCount(3);
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const eraser = toolbarItem(frame, "Eraser");
        await input.touch([await stableCenter(eraser)]);
        await input.touch([await stableCenter(eraser)]);
        const menu = activeToolMenu(frame);
        await expect(menu).toBeVisible();
        const mode = menu.getByRole("listbox", { name: "Erase" });
        await expect(mode.getByRole("option", { name: "Partial", exact: true })).toHaveAttribute("aria-selected", "true");
        await mode.getByRole("option", { name: "Whole stroke", exact: true }).click();
        await menu.getByRole("slider", { name: "Size", exact: true }).fill("60");
        await input.touch([await stableCenter(eraser)]);
        await expect(menu).toHaveCount(0);
        const middleOf = (id: string) =>
          strokePoint(page, frame.locator(`svg [data-source-id="${id}"]`).first(), 0.5);
        const [left, right] = [await middleOf("path:0"), await middleOf("path:2")];
        const from = left.x - 20,
          to = right.x - 20;
        await input.penStroke(
          Array.from({ length: 16 }, (_, i) => ({ x: from + (i * (to - from)) / 15, y: left.y })),
        );
        await expect
          .poll(async () => (await editorDebug(page)).source, {
            message: "The Whole stroke sweep did not remove all three strokes within its size",
          })
          .toBe(String.raw`\begin{tikzpicture}
\end{tikzpicture}`);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `the eraser sweep removes the crossed parts of two strokes in one undo step, in ${tablet.name}`,
      async function () {
        const authored = String.raw`\begin{tikzpicture}
\draw (-4,-4) -- (-4,4);
\draw (0,-4) -- (0,4);
\draw (4,-4) -- (4,4);
\end{tikzpicture}`;
        await author(authored);
        const frame = editorFrame(page);
        await expect(frame.locator("[data-source-id]")).toHaveCount(3);
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Eraser");
        const middleOf = (id: string) =>
          strokePoint(page, frame.locator(`svg [data-source-id="${id}"]`).first(), 0.5);
        const [left, middle, right] = [await middleOf("path:0"), await middleOf("path:1"), await middleOf("path:2")];
        const from = left.x - 20,
          to = (middle.x + right.x) / 2;
        await input.penStroke(
          Array.from({ length: 16 }, (_, i) => ({ x: from + (i * (to - from)) / 15, y: left.y })),
        );
        const statements = async () =>
          Array.from((await editorDebug(page)).source.matchAll(/\\draw(?:\{[^}]*\}|[^;{])*;/g), (match) => match[0]);
        await expect
          .poll(async () => (await statements()).length, {
            message: "The sweep did not leave two pieces of each stroke it crossed",
          })
          .toBe(5);
        assert.ok(
          (await statements()).includes(String.raw`\draw (4,-4) -- (4,4);`),
          "The sweep changed the stroke it did not cross",
        );
        const erased = (await editorDebug(page)).source;
        await input.touch([await stableCenter(documentHistory("Undo"))]);
        await expect
          .poll(async () => (await editorDebug(page)).source, {
            message: "One Undo in the document bar did not restore both strokes",
          })
          .toBe(authored);
        await input.touch([await stableCenter(documentHistory("Redo"))]);
        await expect
          .poll(async () => (await editorDebug(page)).source, {
            message: "One Redo in the document bar did not repeat the whole sweep",
          })
          .toBe(erased);
      },
    );
  }
});
