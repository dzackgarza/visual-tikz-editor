import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  fitDiagram,
  type Point,
  stableCenter,
  strokePoint,
  TabletInput,
} from "./tablet";
import {
  activeToolMenu,
  author,
  axesFigure,
  chooseTool,
  figureAxes,
  page,
  pointOutside,
  story,
  toolbarItem,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `the press that closes the context menu keeps the selection, by pen, finger, and mouse, in ${tablet.name}`,
      async function () {
        await author(axesFigure);
        const frame = editorFrame(page);
        const line = frame.locator('svg [data-source-id="path:4"]').first();
        await expect(line).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const at = await figureAxes(frame);
        const lasso = toolbarItem(frame, "Lasso");
        const toolMenu = activeToolMenu(frame);
        const menu = frame.getByRole("menu").first();
        const selection = async () => [...(await editorDebug(page)).selection].sort();
        const empty = [at(10, -1), at(-1, -1), at(11, 2)];
        const contacts: [string, (point: Point) => Promise<void>][] = [
          ["pen", (point) => input.penStroke([point])],
          ["finger", (point) => input.touch([point])],
          ["mouse", (point) => page.mouse.click(point.x, point.y)],
        ];
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([await strokePoint(page, line, 0.5)]);
        await expect.poll(selection, { message: "A tap did not select the line" }).toEqual(["path:4"]);
        for (const [contact, press] of contacts) {
          await input.longPress(await strokePoint(page, line, 0.5));
          await expect(menu, "A long press on the selected line opened no context menu").toBeVisible();
          await press(await pointOutside(menu, empty));
          await expect(menu, `A ${contact} press on the canvas did not close the context menu`).toHaveCount(0);
          await input.touch([await stableCenter(lasso)]);
          await expect(toolMenu).toBeVisible();
          expect(await selection(), `The ${contact} press that closed the context menu also changed the selection`).toEqual([
            "path:4",
          ]);
          await input.touch([await stableCenter(lasso)]);
          await expect(toolMenu).toHaveCount(0);
        }
        await input.penStroke([empty[0]]);
        await expect.poll(selection, { message: "A tap on empty canvas kept the selection" }).toEqual([]);
      },
    );
  }
});
