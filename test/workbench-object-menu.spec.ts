import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  pasteCode,
  selectedPoints,
  stableCenter,
  storyScreenshot,
  strokePoint,
  TabletInput,
} from "./tablet";
import { ariaEntries, author, chooseTool, figureAxes, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `each object menu holds exactly the commands of its selection, in ${tablet.name}`,
      async function () {
        await author(String.raw`\begin{tikzpicture}
\draw (0,0) -- (10,0);
\draw (0,0) -- (0,10);
\draw (1,6) .. controls (2,8) and (4,8) .. (5,6) -- (7,7);
\draw (2,2) rectangle (5,4);
\draw (6.5,3) circle (0.5);
\path[use as bounding box] (-2,-2) rectangle (12,12);
\end{tikzpicture}`);
        const frame = editorFrame(page);
        const curve = frame.locator('svg [data-source-id="path:2"]').first();
        const rectangle = frame.locator('svg [data-source-id="path:3"]').first();
        await expect(rectangle).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const at = await figureAxes(frame);
        await chooseTool(frame, input, "Lasso");
        const selection = async () => [...(await editorDebug(page)).selection].sort();
        const clear = async () => {
          await input.penStroke([at(10, -1)]);
          await expect.poll(selection, { message: "A tap on empty canvas kept the selection" }).toEqual([]);
        };
        const menu = frame.getByRole("toolbar", { name: "Selection", exact: true });
        const commands = async () => {
          await expect(menu).toBeVisible();
          for (const control of await menu.getByRole("button").all()) {
            await expect(control).toBeEnabled();
          }
          for (const name of ["Selection actions", "Curve actions", "More curve actions", "Point actions"]) {
            await expect(frame.getByRole("button", { name, exact: true })).toHaveCount(0);
          }
          return ariaEntries(menu);
        };
        const buttons = (...names: string[]) => names.map((name) => `button "${name}"`);

        await input.penStroke([await strokePoint(page, curve, 0.3)]);
        await expect.poll(selection).toEqual(["path:2"]);
        assert.deepEqual(
          await commands(),
          buttons("Edit Points", "Simplify", "Lock", "Duplicate", "More"),
          "The object menu of one curve",
        );
        const menuBox = (await menu.boundingBox())!;
        const curveBox = (await curve.boundingBox())!;
        await expect.poll(() => menu.evaluate((element: HTMLElement) => element.scrollHeight <= element.clientHeight), {
          message: "The object menu of one curve hides commands below its edge",
        }).toBe(true);
        await storyScreenshot(page, `object-menu-curve-${tablet.name}`);
        assert.ok(
          menuBox.y + menuBox.height <= curveBox.y,
          `The object menu of one curve ends at ${menuBox.y + menuBox.height}, below the curve's top at ${curveBox.y}`,
        );

        await input.touch([await stableCenter(menu.getByRole("button", { name: "Edit Points", exact: true }))]);
        const joint = at(5, 6);
        await input.penStroke([joint]);
        await expect(selectedPoints(frame)).toHaveCount(1);
        const pointCommands = await commands();
        const pointOrder = buttons("Smooth", "Corner", "Split", "Delete", "Done");
        assert.deepEqual(
          pointCommands,
          pointOrder.filter((entry) => pointCommands.includes(entry)),
          "The object menu of a point holds other entries than Smooth, Corner, Split, Delete, Done, or another order",
        );
        for (const entry of buttons("Smooth", "Split", "Delete", "Done")) {
          assert.ok(pointCommands.includes(entry), `The object menu of an interior point lacks ${entry}`);
        }
        await storyScreenshot(page, `object-menu-point-${tablet.name}`);
        await input.touch([await stableCenter(menu.getByRole("button", { name: "Done", exact: true }))]);
        await expect(selectedPoints(frame)).toHaveCount(0);
        assert.equal((await editorDebug(page)).handle, null, "Done leaves no point active");
        assert.deepEqual(
          await commands(),
          buttons("Edit Points", "Simplify", "Lock", "Duplicate", "More"),
          "The object menu of one curve after Done",
        );
        await clear();

        await input.penStroke([await strokePoint(page, rectangle, 0.1)]);
        await expect.poll(selection).toEqual(["path:3"]);
        assert.deepEqual(await commands(), buttons("Lock", "Duplicate", "More"), "The object menu of one shape");
        await input.touch([await stableCenter(menu.getByRole("button", { name: "More", exact: true }))]);
        const more = frame.getByRole("menu").first();
        await expect(more).toBeVisible();
        const moreEntries = await ariaEntries(more);
        const moreOrder = ["Cut", "Copy", "Paste", "Delete", "Transform", "Reorder", "Repeat…"];
        assert.deepEqual(
          moreEntries.map((entry) => moreOrder.find((label) => new RegExp(`^menuitem "${label}( [^"]+)?"$`).test(entry)) ?? entry),
          moreOrder,
          "More of the object menu",
        );
        await page.keyboard.press("Escape");
        await clear();

        await input.penStroke([at(0.5, 1.5), at(8, 1.5), at(8, 8.5), at(0.5, 8.5), at(0.5, 1.6)]);
        await expect.poll(selection).toEqual(["path:2", "path:3", "path:4"]);
        assert.deepEqual(
          await commands(),
          buttons("Align", "Distribute", "Group", "Lock", "Duplicate", "More"),
          "The object menu of several objects",
        );
      },
    );

    story(
      { viewport: tablet },
      `simplifies an authored curve with a straight segment and a named end, in ${tablet.name}`,
      async function () {
        await author(String.raw`\begin{tikzpicture}
\coordinate (a) at (9,3);
\draw[blue] (1,6) .. controls (2,7) and (3,7) .. (4,6) .. controls (5,5) and (6,5) .. (7,6) -- (a);
\path[use as bounding box] (-2,-2) rectangle (12,12);
\end{tikzpicture}`);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (target: Locator) => input.touch([await stableCenter(target)]);
        const currentSource = async () => (await editorDebug(page)).source;
        const curve = frame.locator('svg [data-source-id^="path:"]').first();
        await expect(curve).toBeAttached();
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([await strokePoint(page, curve, 0.2)]);
        await expect.poll(async () => (await editorDebug(page)).selection.length).toBe(1);
        const menu = frame.getByRole("toolbar", { name: "Selection", exact: true });
        const before = await currentSource();
        await tap(menu.getByRole("button", { name: "Simplify", exact: true }));
        const refinement = frame.getByRole("dialog", { name: "Curve refinement" });
        await expect(refinement).toBeVisible();
        await storyScreenshot(page, `simplify-authored-curve-${tablet.name}`);
        await tap(refinement.getByRole("button", { name: "Accept", exact: true }));
        await expect(refinement).toHaveCount(0);
        await expect.poll(currentSource).not.toBe(before);
        await storyScreenshot(page, `simplified-authored-curve-${tablet.name}`);
        const drawn = /\\draw\[blue\][^;]*;/.exec(await currentSource())?.[0] ?? "";
        const segments = (drawn.match(/\.\. controls|--/g) ?? []).length;
        assert.ok(segments >= 1 && segments < 3, `Simplify left ${segments} segments: ${drawn}`);
        assert.match(drawn, /^\\draw\[blue\] \(1,6\) /, `Simplify rewrote the start: ${drawn}`);
        assert.match(drawn, / \(a\);$/, `Simplify detached the end from (a): ${drawn}`);
        assert.match(drawn, /^\\draw\[blue\] \(1,6\) \.\. controls \([^)]+\) and \([^)]+\) \.\. \(7,6\) -- \(a\);$/,
          `Simplify did not keep the corner and the straight run: ${drawn}`);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `names no key in the context menu a long press opens in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}\draw[blue] (0,0) circle (2cm);\end{tikzpicture}`);
        const frame = editorFrame(page);
        const circle = frame.locator("circle[data-source-id]");
        await expect(circle).toBeAttached();
        const input = await TabletInput.attach(page);
        await chooseTool(frame, input, "Lasso");
        await fitDiagram(frame, input);
        await expect(circle).toBeInViewport();
        await input.longPress(
          await strokePoint(page, frame.locator("circle[data-source-id]").first(), 0.5),
        );
        const menu = frame.getByRole("menu").first();
        await expect(menu).toBeVisible();
        const items = (await menu.locator("button").allInnerTexts()).map((text) =>
          text.trim().replace(/\s+/g, " "),
        );
        assert.ok(items.includes("Delete"), items.join(" | "));
        for (const item of items) {
          assert.doesNotMatch(item, /Ctrl|Cmd|⌘|⇧|Shift|Alt|⌥|Esc\b|Escape|⌫/, item);
          assert.doesNotMatch(item, /^(.+) \1$/, `${item} repeats its key name`);
        }
      },
    );
  }
});
