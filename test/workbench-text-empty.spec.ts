import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  fitDiagram,
  stableCenter,
  TabletInput,
} from "./tablet";
import {
  author,
  axesFigure,
  chooseTool,
  documentHistory,
  figureAxes,
  page,
  story,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `a text that gets no key leaves nothing in the diagram or in its history, in ${tablet.name}`,
      async function () {
        await author(axesFigure);
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:4"]').first()).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const at = await figureAxes(frame);
        const source = async () => (await editorDebug(page)).source;
        const texts = async () => ((await source()).match(/\{[^{}]*\};/g) ?? []).join(" ");
        const textBox = frame.getByTestId("canvas-text-edit-textarea");
        await chooseTool(frame, input, "Text");
        for (const [name, point] of [
          ["text", at(9, 9)],
          ["label on a line", at(5, 0)],
        ] as const) {
          await input.penStroke([point]);
          await expect(textBox, `The new ${name} is not in edit`).toBeFocused();
          await page.keyboard.press("Escape");
          await expect
            .poll(source, { message: `The ${name} that got no key stayed in the diagram after Escape` })
            .toBe(axesFigure);
        }
        await input.penStroke([at(9, 9)]);
        await expect(textBox, "The new text is not in edit").toBeFocused();
        await input.penStroke([at(9, 6)]);
        await expect
          .poll(texts, { message: "A tap elsewhere did not leave exactly one text in edit" })
          .toBe("{node};");
        await expect(textBox, "The text at the second tap is not in edit").toBeFocused();
        await page.keyboard.type("z");
        await expect.poll(texts, { message: "The typed key did not become the one text" }).toBe("{z};");
        const typed = await source();
        await input.touch([await stableCenter(documentHistory("Undo"))]);
        await expect
          .poll(source, { message: "One Undo after a typed text did not remove the text" })
          .toBe(axesFigure);
        await input.touch([await stableCenter(documentHistory("Redo"))]);
        await expect.poll(source, { message: "Redo did not bring the typed text back" }).toBe(typed);
        await chooseTool(frame, input, "Text");
        await input.penStroke([at(3, 9)]);
        await expect(textBox, "The new text is not in edit").toBeFocused();
        await chooseTool(frame, input, "Lasso");
        await expect
          .poll(source, { message: "The text that got no key stayed in the diagram after the tool changed" })
          .toBe(typed);
        await input.touch([await stableCenter(documentHistory("Undo"))]);
        await expect
          .poll(source, { message: "A text that got no key is a step of the history" })
          .toBe(axesFigure);
      },
    );

    story(
      { viewport: tablet },
      `a text whose edit ends with no character to show leaves the diagram, and no step of the history changes nothing, in ${tablet.name}`,
      async function () {
        await author(axesFigure);
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:4"]').first()).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const at = await figureAxes(frame);
        const source = async () => (await editorDebug(page)).source;
        const textBox = frame.getByTestId("canvas-text-edit-textarea");
        await chooseTool(frame, input, "Text");
        await input.penStroke([at(9, 9)]);
        await expect(textBox, "The first text is not in edit").toBeFocused();
        await page.keyboard.type("a");
        await expect.poll(source, { message: "The typed key did not become the first text" }).toMatch(/\{a\};/);
        await page.keyboard.press("Escape");
        const withFirst = await source();
        await input.penStroke([at(9, 6)]);
        await expect(textBox, "The new text is not in edit").toBeFocused();
        await page.keyboard.type("z");
        await expect.poll(source, { message: "The typed key did not become the new text" }).toMatch(/\{z\};/);
        await page.keyboard.press("Backspace");
        await page.keyboard.type(" ");
        await page.keyboard.press("Escape");
        await expect
          .poll(source, { message: "The new text whose characters were all deleted stayed in the diagram" })
          .toBe(withFirst);
        await input.penStroke([at(9, 3)]);
        await expect(textBox, "The text to empty is not in edit").toBeFocused();
        await page.keyboard.type("y");
        await expect.poll(source, { message: "The typed key did not become the text to empty" }).toMatch(/\{y\};/);
        await page.keyboard.press("Backspace");
        await input.penStroke([at(5, 3)]);
        await expect(textBox, "The tap that ended the edit of the emptied text placed no text").toBeFocused();
        await page.keyboard.type("w");
        await expect.poll(source, { message: "The typed key did not become the next text" }).toMatch(/\{w\};/);
        await page.keyboard.press("Escape");
        const withSecond = await source();
        expect(
          withSecond.replace(/^.*\{w\};\n/mu, ""),
          "The emptied text stayed in the diagram when a tap ended its edit",
        ).toBe(withFirst);
        await chooseTool(frame, input, "Lasso");
        await input.doubleTap(at(9, 9));
        await expect(textBox, "The double tap did not put the first text in edit").toBeFocused();
        await page.keyboard.press("Control+A");
        await page.keyboard.press("Backspace");
        await page.keyboard.press("Escape");
        await expect
          .poll(source, { message: "The text whose characters were all deleted stayed in the diagram" })
          .toBe(withSecond.replace(/^.*\{a\};\n/mu, ""));
        await input.touch([await stableCenter(documentHistory("Undo"))]);
        await expect.poll(source, { message: "One Undo did not bring back the emptied text" }).toBe(withSecond);
        await input.touch([await stableCenter(documentHistory("Undo"))]);
        await expect
          .poll(source, { message: "A text that was typed and emptied left a step in the history" })
          .toBe(withFirst);
        await input.touch([await stableCenter(documentHistory("Undo"))]);
        await expect
          .poll(source, { message: "A text that was typed and emptied left a step in the history" })
          .toBe(axesFigure);
      },
    );
  }
});
