import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  fitDiagram,
  layoutBox,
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
  documentPanelButton,
  figureAxes,
  page,
  pointOutside,
  sidePanel,
  story,
  toolbarItem,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `the press that closes a Properties dropdown or the colour picker keeps the selection, by pen, finger, and mouse, in ${tablet.name}`,
      async function () {
        await author(axesFigure);
        const frame = editorFrame(page);
        const line = frame.locator('svg [data-source-id="path:4"]').first();
        await expect(line).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const lasso = toolbarItem(frame, "Lasso");
        const toolMenu = activeToolMenu(frame);
        const selection = async () => [...(await editorDebug(page)).selection].sort();
        const contacts: [string, (point: Point) => Promise<void>][] = [
          ["pen", (point) => input.penStroke([point])],
          ["finger", (point) => input.touch([point])],
          ["mouse", (point) => page.mouse.click(point.x, point.y)],
        ];
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([await strokePoint(page, line, 0.5)]);
        await expect.poll(selection, { message: "A tap did not select the line" }).toEqual(["path:4"]);
        await input.touch([await stableCenter(documentPanelButton("Properties"))]);
        const properties = sidePanel(frame, "Properties");
        await expect(properties).toBeVisible();
        const at = await figureAxes(frame);
        const inside = (box: { x: number; y: number; width: number; height: number }, point: Point) =>
          point.x > box.x && point.x < box.x + box.width && point.y > box.y && point.y < box.y + box.height;
        const canvas = await layoutBox(frame.locator('[data-canvas-viewport="true"]'));
        const panel = await layoutBox(properties);
        const empty = [at(-1, -1), at(10, -1), at(-1, 9), at(11, 2), at(9, 9), at(9, 6), at(11, 11), at(4, 1.5)].filter(
          (point) => inside(canvas, point) && !inside(panel, point),
        );
        const popups: [string, Locator, Locator][] = [
          [
            "the Path morphing dropdown",
            properties.locator('[aria-haspopup="listbox"][aria-label="Path morphing"]'),
            frame.getByRole("listbox", { name: "Path morphing" }),
          ],
          [
            "the colour picker",
            properties.locator('[aria-haspopup="dialog"][aria-label="Stroke color"]'),
            frame.getByRole("group", { name: "Stroke color", exact: true }),
          ],
        ];
        for (const [name, trigger, popup] of popups) {
          for (const [contact, press] of contacts) {
            await input.touch([await stableCenter(trigger)]);
            await expect(popup, `A tap on its field did not open ${name}`).toBeVisible();
            await press(await pointOutside(popup, empty));
            await expect(popup, `A ${contact} press on the canvas did not close ${name}`).toHaveCount(0);
            await input.touch([await stableCenter(lasso)]);
            await expect(toolMenu).toBeVisible();
            expect(await selection(), `The ${contact} press that closed ${name} also changed the selection`).toEqual([
              "path:4",
            ]);
            await input.touch([await stableCenter(lasso)]);
            await expect(toolMenu).toHaveCount(0);
          }
        }
        await input.penStroke([empty[0]]);
        await expect.poll(selection, { message: "A tap on empty canvas kept the selection" }).toEqual([]);
      },
    );
  }
});
