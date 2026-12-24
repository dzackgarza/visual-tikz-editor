import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  emptyCanvasGesture,
  fitDiagram,
  stableCenter,
  TabletInput,
  zoomReadout,
} from "./tablet";
import {
  activeToolMenu,
  author,
  axesFigure,
  barMenu,
  chooseTool,
  drawingToolbar,
  figureAxes,
  page,
  pointOutside,
  snappingRules,
  story,
  toolbarItem,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `a second tap on the Pen closes its Active Tool Menu; opening the title menu closes it, and opening it closes the title menu, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const pen = toolbarItem(frame, "Pen");
        const menu = activeToolMenu(frame);
        const file = barMenu("title");
        await chooseTool(frame, input, "Lasso");
        await input.touch([await stableCenter(pen)]);
        await expect(menu).toHaveCount(0);
        await input.touch([await stableCenter(pen)]);
        await expect(menu).toBeVisible();
        await input.touch([await stableCenter(pen)]);
        await expect(menu).toHaveCount(0);
        await input.touch([await stableCenter(pen)]);
        await expect(menu).toBeVisible();
        await input.touch([await stableCenter(file.button)]);
        await expect(file.list).toBeVisible();
        await expect(menu, "The Active Tool Menu stayed open beside the title menu").toHaveCount(0);
        await input.touch([await stableCenter(pen)]);
        await expect(menu).toBeVisible();
        await expect(file.list, "The title menu stayed open beside the Active Tool Menu").toHaveCount(0);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `the pen tap that closes the Shapes Active Tool Menu places nothing, and a pen stroke that closes the Pen's menu is drawn, in ${tablet.name}`,
      async function () {
        await author(axesFigure);
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:4"]').first()).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const at = await figureAxes(frame);
        const empty = async () => [at(10, 10), at(-1, -1), at(10, -1), ...(await emptyCanvasGesture(frame, [{ x: 0, y: 0 }]))];
        const menu = activeToolMenu(frame);
        const paths = async () => ((await editorDebug(page)).source.match(/\\draw/g) ?? []).length;
        await chooseTool(frame, input, "Shapes");
        await input.touch([await stableCenter(toolbarItem(frame, "Shapes"))]);
        await expect(menu).toBeVisible();
        await input.penStroke([await pointOutside(menu, await empty())]);
        await expect(menu, "A tap on the canvas did not close the menu").toHaveCount(0);
        await input.touch([await stableCenter(toolbarItem(frame, "Shapes"))]);
        await expect(menu).toBeVisible();
        expect(await paths(), "The tap that closed the menu also placed an object").toBe(5);
        await input.touch([await stableCenter(toolbarItem(frame, "Shapes"))]);
        await expect(menu).toHaveCount(0);
        const from = at(8, 9);
        await input.penStroke(Array.from({ length: 8 }, (_, i) => ({ x: from.x + i * 12, y: from.y })));
        await expect.poll(paths, { message: "A drag with Shapes drew nothing" }).toBe(6);
        await chooseTool(frame, input, "Pen");
        await input.touch([await stableCenter(toolbarItem(frame, "Pen"))]);
        await expect(menu).toBeVisible();
        const start = await pointOutside(menu, await empty());
        await input.penStroke(Array.from({ length: 8 }, (_, i) => ({ x: start.x + i * 5, y: start.y + (i % 2) * 6 })));
        await expect(menu, "A pen stroke on the canvas did not close the Pen's menu").toHaveCount(0);
        await expect.poll(paths, { message: "The stroke that closed the Pen's menu was not drawn" }).toBe(7);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `closes each popover on a second press of its button, and keeps one popover open, in ${tablet.name}`,
      async function () {
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        const options = frame.getByRole("dialog", {
          name: /^(Tool options|Active Tool Menu|Colour options)$/,
        }).or(frame.getByRole("menu", { name: "Zoom", exact: true }));
        const snap = snappingRules(frame);
        const color = drawingToolbar(frame).getByRole("button", { name: /^Colour 1: / });
        for (const trigger of [
          snap,
          zoomReadout(frame),
          toolbarItem(frame, "Shapes"),
          toolbarItem(frame, "Text"),
          color,
        ]) {
          if ((await trigger.getAttribute("aria-pressed")) === "false") {
            await tap(trigger);
            await expect(trigger).toHaveAttribute("aria-pressed", "true");
          }
          await tap(trigger);
          await expect(trigger).toHaveAttribute("aria-expanded", "true");
          await expect(options).toHaveCount(1);
          await tap(trigger);
          await expect(trigger).toHaveAttribute("aria-expanded", "false");
          await expect(options).toHaveCount(0);
        }
        await tap(snap);
        await tap(color);
        await expect(snap).toHaveAttribute("aria-expanded", "false");
        await expect(color).toHaveAttribute("aria-expanded", "true");
        await expect(options).toHaveCount(1);
      },
    );
  }
});
