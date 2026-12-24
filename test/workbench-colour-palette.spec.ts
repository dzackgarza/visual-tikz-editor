import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  layoutBox,
  stableCenter,
  storyScreenshot,
  TABLET_VIEWPORTS,
  TabletInput,
} from "./tablet";
import {
  ariaEntries,
  canvasFreeArea,
  chooseShape,
  chooseTool,
  drawingToolbar,
  openSettings,
  page,
  presetValues,
  serveWorkbench,
  story,
  toolbarItem,
  url,
  useWorkbench,
  workbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  story(
    { viewport: TABLET_VIEWPORTS[0] },
    "each tool's presets and its chosen preset survive a restart (data model, Tool presets[tool])",
    async function () {
      let frame = editorFrame(page);
      let input = await TabletInput.attach(page);
      const toolbar = () => drawingToolbar(frame);
      const presets = () => toolbar().getByRole("button", { name: /^Colour \d+: / });
      const options = () => frame.getByRole("dialog", { name: "Colour options", exact: true });
      const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
      const pressed = () => presets().evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-pressed")));
      const source = (await editorDebug(page)).source;

      await chooseTool(frame, input, "Pen");
      for (const count of [4, 5]) {
        await tap(toolbarItem(frame, "Add colour"));
        await expect(presets()).toHaveCount(count);
        await tap(presets().nth(count - 1));
        await expect(options()).toHaveCount(0);
      }
      await tap(presets().nth(1));
      await expect(presets().nth(1)).toHaveAttribute("aria-pressed", "true");
      const pen = await presetValues(frame);
      assert.equal(pen.length, 5, `The Pen's presets before a restart: ${pen.join(", ")}`);
      await chooseTool(frame, input, "Fill");
      await tap(presets().nth(2));
      await expect(presets().nth(2)).toHaveAttribute("aria-pressed", "true");
      const fill = await presetValues(frame);
      assert.equal(fill.length, 3, `The Fill's presets before a restart: ${fill.join(", ")}`);
      assert.equal((await editorDebug(page)).source, source, "A preset change entered the source");

      const configHome = workbench.configHome;
      await workbench.stop();
      await serveWorkbench(process.env, configHome);
      await page.goto(url);
      await editorReady(page);
      frame = editorFrame(page);
      input = await TabletInput.attach(page);

      await chooseTool(frame, input, "Pen");
      assert.deepEqual(await presetValues(frame), pen, "The Pen's presets after a restart");
      assert.deepEqual(await pressed(), ["false", "true", "false", "false", "false"], "The Pen's chosen preset after a restart");
      await chooseTool(frame, input, "Fill");
      assert.deepEqual(await presetValues(frame), fill, "The Fill's presets after a restart");
      assert.deepEqual(await pressed(), ["false", "false", "true"], "The Fill's chosen preset after a restart");
      assert.equal((await editorDebug(page)).source, source, "The reopened source holds a preset");
      await storyScreenshot(page, "presets-after-restart");
    },
  );

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `a second tap on the active preset opens the palette, wheel, opacity, hex, and the exact xcolor field, and red!50!blue stays as authored, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        const toolbar = drawingToolbar(frame);
        const options = frame.getByRole("dialog", { name: "Colour options", exact: true });
        const first = toolbar.getByRole("button", { name: /^Colour 1: / });
        await chooseShape(frame, input, "Line");
        const toggleOptions = async (open: boolean) => {
          await tap(first);
          await (open ? expect(options).toBeVisible() : expect(options).toHaveCount(0));
        };
        const area = await canvasFreeArea(frame);
        let row = 0;
        const drawLine = async (): Promise<string> => {
          const draws = async () =>
            (await editorDebug(page)).source
              .split("\n")
              .map((line) => line.trim())
              .filter((line) => line.startsWith("\\draw"));
          const before = (await draws()).length;
          row += 1;
          const y = area.top + ((area.bottom - area.top) * row) / 6;
          const [left, right] = [area.left + (area.right - area.left) * 0.3, area.left + (area.right - area.left) * 0.7];
          await input.penStroke(Array.from({ length: 8 }, (_, i) => ({ x: left + ((right - left) * i) / 7, y })));
          await expect.poll(async () => (await draws()).length).toBe(before + 1);
          return (await draws()).at(-1)!;
        };

        await toggleOptions(true);
        const palette = options.getByRole("group", { name: "Palette", exact: true });
        await expect(palette).toBeVisible();
        await expect(options.getByLabel("Colour wheel", { exact: true })).toBeVisible();
        await expect(options.getByRole("slider", { name: "Opacity", exact: true })).toBeVisible();
        const hex = options.getByRole("textbox", { name: "Hex", exact: true });
        const exact = options.getByRole("textbox", { name: "Exact xcolor", exact: true });
        await expect(hex).toBeVisible();
        await expect(exact).toBeVisible();
        const edit = options.getByRole("button", { name: "Edit", exact: true });
        await expect(edit).toBeVisible();
        const removeColour = options.getByRole("button", { name: "Remove colour", exact: true });
        await expect(removeColour).toHaveCount(0);
        await tap(edit);
        await expect(options.getByRole("button", { name: "Move later", exact: true })).toBeVisible();
        await expect(removeColour).toBeVisible();
        await tap(edit);
        await expect(removeColour).toHaveCount(0);

        const paletteColours = async () =>
          (await ariaEntries(palette)).map((entry) => /^button "(.+)"$/.exec(entry)?.[1] ?? entry);
        const initial = await paletteColours();
        assert.ok(initial.length > 1, `The palette holds ${initial.length} colours`);
        const swatches = palette.getByRole("button");
        const [one, two] = [await layoutBox(swatches.nth(0)), await layoutBox(swatches.nth(1))];
        assert.ok(Math.abs(one.y - two.y) < 2 && two.x > one.x, "The palette's colours are stacked, not in rows");
        await toggleOptions(false);
        const settingsColours = async (change: (settings: Locator) => Promise<void>) => {
          const settings = await openSettings();
          await tap(settings.getByTestId("settings-category-colors"));
          await change(settings);
          await tap(settings.getByRole("button", { name: "Close settings", exact: true }));
          await expect(settings).toHaveCount(0);
        };
        await settingsColours(async (settings) => {
          await tap(settings.getByRole("button", { name: "New collection" }));
          await settings.getByLabel("Collection name", { exact: true }).fill("Roots");
          await tap(settings.getByRole("button", { name: "Remove" }).first());
        });
        await toggleOptions(true);
        await expect
          .poll(paletteColours, { message: "The palette did not follow a new collection with a colour removed" })
          .toEqual(initial.slice(1));
        await toggleOptions(false);
        await settingsColours((settings) =>
          settings.getByLabel("Collection", { exact: true }).selectOption({ label: "Default" }).then(() => undefined),
        );
        await toggleOptions(true);
        await expect
          .poll(paletteColours, { message: "The palette did not follow the switch back to Default" })
          .toEqual(initial);
        const stored = JSON.parse(
          ((await (await page.request.get(`${url}api/preferences`)).json()) as Record<string, string>)[
            "tikz-editor:settings"
          ],
        ) as { settings: { colorPicker: { collections: { id: string; colors: string[] }[] } } };
        assert.deepEqual(
          stored.settings.colorPicker.collections.find((collection) => collection.id === "default")?.colors,
          initial,
          "The palette is not the Default collection of Settings",
        );

        await exact.fill("red!50!blue");
        await exact.press("Enter");
        await expect(toolbar.getByRole("button", { name: "Colour 1: red!50!blue", exact: true })).toBeVisible();
        if (await options.isVisible()) await toggleOptions(false);
        assert.match(await drawLine(), /^\\draw\[(draw=)?red!50!blue\] /, "The line is not drawn in red!50!blue");
        await toggleOptions(true);
        await exact.fill("green!20");
        await exact.press("Escape");
        await expect(options).toHaveCount(0);
        await expect(toolbar.getByRole("button", { name: "Colour 1: red!50!blue", exact: true })).toBeVisible();

        await toggleOptions(true);
        const wheel = await layoutBox(options.getByLabel("Colour wheel", { exact: true }));
        await input.touch([{ x: wheel.x + wheel.width * 0.85, y: wheel.y + wheel.height * 0.5 }]);
        await expect(first).not.toHaveAccessibleName("Colour 1: red!50!blue");
        await toggleOptions(false);
        const wheelLine = await drawLine();
        assert.match(wheelLine, /\{?rgb,255:red,\d+;green,\d+;blue,\d+\}?/, wheelLine);
        assert.doesNotMatch(wheelLine, /#[0-9a-f]{3,8}/i, `A wheel colour is written as HTML hex: ${wheelLine}`);
        assert.doesNotMatch(wheelLine, /opacity/, `Full opacity is written: ${wheelLine}`);

        await toggleOptions(true);
        await tap(hex);
        await hex.press("ControlOrMeta+a");
        await hex.pressSequentially("ff0000");
        await hex.press("Enter");
        if (await options.isVisible()) await toggleOptions(false);
        const hexLine = await drawLine();
        assert.match(hexLine, /\{?rgb,255:red,255;green,0;blue,0\}?/, hexLine);
        assert.doesNotMatch(hexLine, /#|opacity/, hexLine);
      },
    );
  }
});
