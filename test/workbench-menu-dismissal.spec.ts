import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  fitDiagram,
  type Point,
  stableCenter,
  TabletInput,
} from "./tablet";
import {
  activeToolMenu,
  author,
  axesFigure,
  barMenu,
  chooseTool,
  figureAxes,
  page,
  pointOutside,
  shellMenuChange,
  story,
  toolbarItem,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  this.timeout(240_000);
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `a press on the canvas closes the title menu, Share and Export, and More and places nothing, and Escape closes them, in ${tablet.name}`,
      async function () {
        await author(axesFigure);
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:4"]').first()).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const at = await figureAxes(frame);
        const empty = [at(10, 10), at(-1, -1), at(10, -1)];
        const shapes = toolbarItem(frame, "Shapes");
        const toolMenu = activeToolMenu(frame);
        const paths = async () => ((await editorDebug(page)).source.match(/\\draw/g) ?? []).length;
        const contacts: [string, (point: Point) => Promise<void>][] = [
          ["pen", (point) => input.penStroke([point])],
          ["finger", (point) => input.touch([point])],
          ["mouse", (point) => page.mouse.click(point.x, point.y)],
        ];
        await chooseTool(frame, input, "Shapes");
        for (const [name, key] of [["the title menu", "title"], ["Share and Export", "share"], ["More", "more"]] as const) {
          const shellMenu = barMenu(key);
          const open = () =>
            shellMenuChange(async () => {
              await input.touch([await stableCenter(shellMenu.button)]);
              await expect(shellMenu.list).toBeVisible();
            });
          for (const [contact, press] of contacts) {
            await open();
            const point = await pointOutside(shellMenu.list, empty);
            await shellMenuChange(async () => {
              await press(point);
              await expect(shellMenu.list, `A ${contact} press on the canvas did not close ${name}`).toHaveCount(0);
            });
            await input.touch([await stableCenter(shapes)]);
            await expect(toolMenu).toBeVisible();
            expect(await paths(), `The ${contact} press that closed ${name} also placed an object`).toBe(5);
            await input.touch([await stableCenter(shapes)]);
            await expect(toolMenu).toHaveCount(0);
          }
          await open();
          await shellMenuChange(async () => {
            await page.keyboard.press("Escape");
            await expect(shellMenu.list, `Escape did not close ${name}`).toHaveCount(0);
          });
          await expect.poll(() => page.evaluate((menuKey) => {
            const active = document.activeElement;
            const button = document.querySelector(`.document-bar [data-menu="${menuKey}"] > button`);
            return active === button;
          }, key), `Escape did not return focus to the ${name} button`).toBe(true);
        }
        const from = at(8, 9);
        await input.penStroke(Array.from({ length: 8 }, (_, i) => ({ x: from.x + i * 12, y: from.y })));
        await expect.poll(paths, { message: "A drag with Shapes drew nothing" }).toBe(6);
      },
    );
  }
});
