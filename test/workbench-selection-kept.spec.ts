import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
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
  textFigure,
  toolbarItem,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `the pen tap that closes the Lasso's Active Tool Menu keeps the selection, in ${tablet.name}`,
      async function () {
        await author(axesFigure);
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:4"]').first()).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const at = await figureAxes(frame);
        const lasso = toolbarItem(frame, "Lasso");
        const menu = activeToolMenu(frame);
        const selection = async () => [...(await editorDebug(page)).selection].sort();
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([
          await strokePoint(page, frame.locator('svg [data-source-id="path:4"]').first(), 0.5),
        ]);
        await expect.poll(selection, { message: "A tap did not select the line" }).toEqual(["path:4"]);
        await input.touch([await stableCenter(lasso)]);
        await expect(menu).toBeVisible();
        const empty = [at(10, -1), at(-1, -1), at(11, 2)];
        await input.penStroke([await pointOutside(menu, empty)]);
        await expect(menu, "A tap on the canvas did not close the menu").toHaveCount(0);
        await input.touch([await stableCenter(lasso)]);
        await expect(menu).toBeVisible();
        expect(await selection(), "The tap that closed the menu also cleared the selection").toEqual(["path:4"]);
        const more = frame.getByRole("toolbar", { name: "Selection" }).getByRole("button", { name: "More", exact: true });
        await input.touch([await stableCenter(more)]);
        await expect(menu, "A press on the selection strip did not close the menu").toHaveCount(0);
        await expect(more).toHaveAttribute("aria-expanded", "true");
        await input.touch([await stableCenter(more)]);
        await expect(more).toHaveAttribute("aria-expanded", "false");
        await input.penStroke([empty[0]]);
        await expect.poll(selection, { message: "A tap on empty canvas kept the selection" }).toEqual([]);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `after a press on a button, the arrow keys, Escape, and Delete act on the selection, in ${tablet.name}`,
      async function () {
        await author(textFigure);
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:4"]').first()).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const at = await figureAxes(frame);
        const source = async () => (await editorDebug(page)).source;
        const selection = async () => (await editorDebug(page)).selection.length;
        const blueLines = async () => ((await source()).match(/\\draw\[[^\]]*blue[^\]]*\]/g) ?? []).length;
        const strip = frame.getByRole("toolbar", { name: "Selection", exact: true });
        const selectLine = async () => {
          await input.penStroke([at(10, -1)]);
          await expect.poll(selection, { message: "A tap on empty canvas kept the selection" }).toBe(0);
          await input.penStroke([at(4, 4)]);
          await expect.poll(selection, { message: "A tap did not select the line" }).toBe(1);
        };
        await chooseTool(frame, input, "Lasso");

        await selectLine();
        await input.touch([await stableCenter(toolbarItem(frame, "Colour 2: blue"))]);
        await expect.poll(blueLines, { message: "The line did not take the colour" }).toBe(1);
        await page.keyboard.press("ArrowRight");
        await expect
          .poll(async () => /\\draw\[[^\]]*blue[^\]]*\] \(([\d.]+),4\) -- \(([\d.]+),4\);/.exec(await source())?.slice(1).map(Number), {
            message: "The arrow key after the colour tap did not move the line",
          })
          .toEqual([expect.closeTo(2.05, 3), expect.closeTo(6.05, 3)]);
        await page.keyboard.press("Escape");
        await expect.poll(selection, { message: "Escape after the colour tap did not clear the selection" }).toBe(0);

        await selectLine();
        const duplicate = await stableCenter(strip.getByRole("button", { name: "Duplicate", exact: true }));
        await page.mouse.click(duplicate.x, duplicate.y);
        await expect.poll(blueLines, { message: "Duplicate made no second line" }).toBe(2);
        await page.keyboard.press("Delete");
        await expect.poll(blueLines, { message: "Delete after Duplicate did not remove the selected line" }).toBe(1);

        await selectLine();
        const ordered = await source();
        await input.penStroke([await stableCenter(strip.getByRole("button", { name: "More", exact: true }))]);
        await input.penStroke([await stableCenter(frame.getByRole("menuitem", { name: /^Reorder/ }))]);
        await input.penStroke([await stableCenter(frame.getByRole("menuitem", { name: "Bring to Front", exact: true }))]);
        await expect.poll(source, { message: "Bring to Front did not change the order" }).not.toBe(ordered);
        await page.keyboard.press("Delete");
        await expect.poll(blueLines, { message: "Delete after an item of More did not remove the selected line" }).toBe(0);

        await page.keyboard.press("Control+z");
        await expect.poll(blueLines, { message: "Undo did not return the line" }).toBe(1);
        await editorReady(page);
        await selectLine();
        const layers = await stableCenter(documentPanelButton("Layers"));
        await page.mouse.click(layers.x, layers.y);
        await expect(sidePanel(frame, "Layers")).toBeVisible();
        await page.keyboard.press("Delete");
        await expect.poll(blueLines, { message: "Delete after a press on Layers did not remove the selected line" }).toBe(0);
      },
    );
  }
});
