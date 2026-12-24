import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  layoutBox,
  type Point,
  stableCenter,
  strokePoint,
  TabletInput,
} from "./tablet";
import {
  author,
  axesFigure,
  chooseShape,
  chooseTool,
  figureAxes,
  lastPath,
  page,
  story,
  textFigure,
  toolbarItem,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `a pen tap with Text places plain text in edit, and the keys typed next become that text, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const source = async () => (await editorDebug(page)).source;
        const canvas = await layoutBox(frame.locator('[data-canvas-viewport="true"]'));
        const at = (x: number, y: number) => ({ x: canvas.x + canvas.width * x, y: canvas.y + canvas.height * y });
        const textBox = frame.getByTestId("canvas-text-edit-textarea");
        await chooseTool(frame, input, "Text");
        await input.penStroke([at(0.3, 0.3)]);
        await expect.poll(source, { message: "The tap placed no text" }).toMatch(/\\node/);
        await expect(textBox, "The new text is not in edit").toBeFocused();
        await page.keyboard.type("x+y");
        await expect
          .poll(source, { message: "The keys typed after the tap did not become the text" })
          .toMatch(/\{x\+y\};/);
        expect(await source(), "The text has a border or another option").toMatch(/\\node at \([^)]*\) \{x\+y\};/);
        await input.touch([await stableCenter(toolbarItem(frame, "Colour 2: blue"))]);
        await input.penStroke([at(0.6, 0.6)]);
        await expect.poll(source, { message: "The second tap placed no text" }).toMatch(/\{node\};/);
        await expect(textBox, "The second text is not in edit").toBeFocused();
        await page.keyboard.type("z");
        await expect
          .poll(source, { message: "The second tap did not start a second text in the tool's colour" })
          .toMatch(/\\node\[text=blue\] at \([^)]*\) \{z\};/);
        expect(await source(), "The first text is not the typed text in the tapped colour, without a border").toMatch(
          /\\node\[text=blue\] at \([^)]*\) \{x\+y\};/,
        );
        await chooseShape(frame, input, "Line");
        const [from, to] = [at(0.3, 0.75), at(0.6, 0.75)];
        await input.penStroke([from, { x: (from.x + to.x) / 2, y: from.y }, to]);
        await expect.poll(source, { message: "The line was not drawn" }).toMatch(/\\draw \([^)]*\) -- \([^)]*\);/);
        await chooseTool(frame, input, "Text");
        await input.penStroke([await strokePoint(page, lastPath(frame), 0.5)]);
        await expect.poll(source, { message: "The tap on the line placed no label" }).toMatch(/ node\[/);
        await expect(textBox, "The label is not in edit").toBeFocused();
        await page.keyboard.type("w");
        await expect
          .poll(source, { message: "The label on the line is not in edit in the tool's colour" })
          .toMatch(/-- \([^)]*\) node\[midway,auto(?:=right)?,text=blue\] \{w\};/);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `a colour tap colours the text of selected text and the lines of a selected shape, and draws no border around plain text, in ${tablet.name}`,
      async function () {
        await author(textFigure);
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:4"]').first()).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const at = await figureAxes(frame);
        const source = async () => (await editorDebug(page)).source;
        const selection = async () => [...(await editorDebug(page)).selection].sort();
        const colour = async (subject: Point, id: string, preset: string) => {
          await input.penStroke([at(10, -1)]);
          await expect.poll(selection, { message: "A tap on empty canvas kept the selection" }).toEqual([]);
          await input.penStroke([subject]);
          await expect.poll(selection, { message: `A tap did not select ${id}` }).toEqual([id]);
          await input.touch([await stableCenter(toolbarItem(frame, preset))]);
        };
        await chooseTool(frame, input, "Lasso");
        await colour(at(2, 7), "path:2", "Colour 2: blue");
        await expect
          .poll(source, { message: "The plain text did not take the colour as its text colour, with no border" })
          .toContain(String.raw`\node[text=blue] at (2,7) {plain};`);
        await colour(at(6, 7), "path:3", "Colour 3: red");
        await expect
          .poll(source, { message: "The boxed text did not take the colour on its border and on its text" })
          .toMatch(/\\node\[(?=[^\]]*draw=red)(?=[^\]]*text=red)[^\]]*\] at \(6,7\) \{boxed\};/);
        await colour(at(4, 4), "path:4", "Colour 2: blue");
        await expect
          .poll(source, { message: "The line did not take the colour" })
          .toMatch(/\\draw\[[^\]]*blue[^\]]*\] \(2,4\) -- \(6,4\);/);
        expect(await source(), "The line, which shows no text, has a text colour").not.toMatch(/\\draw\[[^\]]*text=/);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `while a text is in edit, the canvas shows no coordinate tooltip and no snap label, by pen and mouse, in ${tablet.name}`,
      async function () {
        await author(axesFigure);
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:4"]').first()).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const at = await figureAxes(frame);
        const textBox = frame.getByTestId("canvas-text-edit-textarea");
        const tooltip = frame.getByTestId("canvas-drag-tooltip");
        const snapLabel = frame.locator("[data-snap-target]");
        await chooseTool(frame, input, "Text");
        const contacts: [string, Point, (point: Point) => Promise<void>, (point: Point) => Promise<void>][] = [
          ["pen", at(5, 0), (point) => input.penStroke([point]), (point) => input.penHover(point)],
          [
            "mouse",
            at(4, 7),
            (point) => page.mouse.click(point.x, point.y),
            (point) => page.mouse.move(point.x + 2, point.y),
          ],
        ];
        for (const [contact, point, tap, stay] of contacts) {
          await tap(point);
          await expect(textBox, `The label placed by ${contact} is not in edit`).toBeFocused();
          await stay(point);
          await stay(point);
          await expect(tooltip, `A coordinate tooltip shows while the text placed by ${contact} is in edit`).toHaveCount(0);
          await expect(snapLabel, `A snap label shows while the text placed by ${contact} is in edit`).toHaveCount(0);
          await page.keyboard.type("w");
          await expect(tooltip, `A coordinate tooltip shows while the text placed by ${contact} is typed`).toHaveCount(0);
          await page.keyboard.press("Escape");
          await expect(textBox).toHaveCount(0);
          await stay(point);
          await expect(tooltip, `The Text tool shows no coordinates for the ${contact} after the edit ended`).toHaveCount(1);
        }
      },
    );
  }
});
