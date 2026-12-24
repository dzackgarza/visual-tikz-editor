import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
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
  activeToolMenu,
  chooseTool,
  context,
  drawingToolbar,
  expectToolOptions,
  page,
  story,
  toolbarItem,
  url,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of TABLET_VIEWPORTS) {
    story(
      { viewport: tablet },
      `shows every drawing toolbar control without scrolling in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const rail = drawingToolbar(frame);
        await expect(rail).toBeVisible();
        const strip = rail.locator('[class*="embeddedTools"]');
        for (const theme of ["light", "dark"] as const) {
          if (theme === "dark") {
            await page.emulateMedia({ colorScheme: "dark" });
            await expect(frame.locator("html")).toHaveAttribute("data-color-scheme", "dark");
          }
          const overflow = await strip.evaluate((element) => ({
            vertical: element.scrollHeight - element.clientHeight,
            horizontal: element.scrollWidth - element.clientWidth,
          }));
          assert.deepEqual(overflow, { vertical: 0, horizontal: 0 });
          for (const name of ["Lasso", "Pen", "Eraser", "Shapes", "Text", "Fill", "Add colour"]) {
            await expect(rail.getByRole("button", { name, exact: true })).toBeInViewport({
              ratio: 1,
            });
          }
          const swatches = rail.getByRole("button", { name: /^Colour \d+: / });
          assert.ok((await swatches.count()) > 0);
          for (const swatch of await swatches.all()) {
            await expect(swatch).toBeInViewport({ ratio: 1 });
          }
          await storyScreenshot(page, `rail-${tablet.name}-${theme}`);
        }
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `the canvas layout measures its border without exposing its internal text in ${tablet.name}`,
      async function () {
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([await stableCenter(toolbarItem(frame, "Pen"))]);
        await expect(toolbarItem(frame, "Pen")).toHaveAttribute("aria-pressed", "true");
        await chooseTool(frame, "mouse", "Eraser");
        await chooseTool(frame, input, "Pen");
        await editorReady(page);

        for (const name of ["Lasso", "Pen", "Eraser", "Shapes", "Text", "Fill", "Add colour"]) {
          await expect(toolbarItem(frame, name)).toBeVisible();
        }
        await expect(drawingToolbar(frame).getByRole("button", { name: /^Colour \d+: / })).toHaveCount(3);
        const body = frame.locator("body");
        const sizer = frame.locator(".flexlayout__border_sizer");
        await expect(sizer).toHaveCount(1);
        const size = await sizer.evaluate((element) => {
          const { width, height } = element.getBoundingClientRect();
          return { width, height };
        });
        assert.ok(size.width > 0 && size.height > 0, "FlexLayout must still be able to measure the border");
        const canvas = await layoutBox(frame.locator('[data-canvas-viewport="true"]'));
        assert.ok(canvas.width > 0 && canvas.height > 0, "The measured layout must hold the canvas");
        assert.deepEqual(
          {
            dom: (await body.innerText()).includes("FindBorderBarSize"),
            accessibility: (await body.ariaSnapshot()).includes("FindBorderBarSize"),
          },
          { dom: false, accessibility: false },
          "The layout library's measuring text is not a canvas surface",
        );
      },
    );
  }

  story(
    { viewport: { width: 1280, height: 800 } },
    "shows every dock control by accessible name with no text, and keeps Layers, Properties, and Settings off the standalone dock but in the embedded host More menu",
    async function () {
      await editorReady(page);
      const frame = editorFrame(page);
      const rail = drawingToolbar(frame);
      await expect(rail).toBeVisible();

      const requiredNames = [
        "Lasso", "Pen", "Eraser", "Shapes", "Text", "Fill",
        "Add colour", "Snap", "Snapping rules",
      ];
      for (const name of requiredNames) {
        await expect(rail.getByRole("button", { name, exact: true })).toHaveCount(1);
      }
      const swatches = rail.getByRole("button", { name: /^Colour \d+: / });
      assert.ok((await swatches.count()) >= 1, "no colour swatches found");

      const items = await rail
        .locator('button, input, select, textarea, [role="button"], [role="slider"], [role="option"], [tabindex]:not([tabindex="-1"])')
        .evaluateAll((elements) =>
          elements.map((element) => ({
            name: element.getAttribute("aria-label") ?? "",
            words: (element as HTMLElement).innerText.trim(),
          })),
        );
      assert.ok(items.length > 0, "no dock controls found");
      for (const item of items) {
        assert.equal(item.words, "", `${item.name} renders text "${item.words}"`);
      }

      const labelledControls = rail.locator("button[aria-label]");
      const controlCount = await labelledControls.count();
      assert.ok(controlCount > 0, "no labelled dock controls found");
      for (let index = 0; index < controlCount; index++) {
        const control = labelledControls.nth(index);
        const name = await control.getAttribute("aria-label");
        const box = (await control.boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        const tooltip = frame.getByRole("tooltip");
        await expect(tooltip, `${name} has no pointer tooltip`).toBeVisible();
        await page.mouse.move(2, 2);
        await expect(tooltip).toHaveCount(0);
      }

      for (const name of ["Layers", "Properties", "Settings", "Undo", "Redo"]) {
        await expect(rail.getByRole("button", { name, exact: true })).toHaveCount(0);
      }

      const embeddedUrl = new URL(url);
      embeddedUrl.pathname = "/tikz-editor/index.html";
      const embeddedPage = await context.newPage();
      await embeddedPage.goto(embeddedUrl.toString());
      const embeddedRail = embeddedPage.locator("[data-diagram-tools]");
      await expect(embeddedRail).toBeVisible({ timeout: 30_000 });

      const more = embeddedRail.getByRole("button", { name: "More", exact: true });
      await expect(more).toHaveCount(1);
      const controlNames = await embeddedRail
        .locator('button[aria-label]')
        .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? ""));
      assert.equal(controlNames.at(-1), "More", `More is not last: ${controlNames.join(", ")}`);
      const moreBox = (await more.boundingBox())!;
      await embeddedPage.mouse.move(moreBox.x + moreBox.width / 2, moreBox.y + moreBox.height / 2);
      await expect(embeddedPage.getByRole("tooltip")).toBeVisible();
      await embeddedPage.mouse.move(2, 2);

      for (const name of ["Layers", "Properties", "Settings", "Undo", "Redo"]) {
        await expect(embeddedRail.getByRole("button", { name, exact: true })).toHaveCount(0);
      }
      await more.click();
      const menu = embeddedPage.getByRole("menu", { name: "More", exact: true });
      await expect(menu).toBeVisible();
      for (const name of ["Undo", "Redo", "Layers", "Properties", "Settings"]) {
        await expect(menu.getByRole("menuitem", { name, exact: true })).toHaveCount(1);
      }
      await embeddedPage.close();
    },
  );

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `the drawing toolbar holds Lasso, Pen, Eraser, Shapes, Text, Fill, the active tool's presets, Add colour, Snap and Snapping rules, all as symbols, and nothing else, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        await chooseTool(frame, input, "Pen");
        const items = await drawingToolbar(frame)
          .locator(
            'button, input, select, textarea, [role="button"], [role="slider"], [role="option"], [tabindex]:not([tabindex="-1"])',
          )
          .evaluateAll((elements) =>
            elements.map((element) => {
              const box = element.getBoundingClientRect();
              return {
                name: element.getAttribute("aria-label") ?? "",
                words: (element as HTMLElement).innerText.trim(),
                width: box.width,
                height: box.height,
              };
            }),
          );
        const names = items.map((item) => item.name);
        const listed = names.join(", ");
        const snapIndex = names.indexOf("Snap");
        const snapRulesIndex = names.indexOf("Snapping rules");
        assert.ok(snapIndex > -1, `Snap missing from toolbar: ${listed}`);
        assert.ok(snapRulesIndex === snapIndex + 1, `Snapping rules missing after Snap: ${listed}`);
        assert.deepEqual(
          names.slice(0, 6),
          ["Lasso", "Pen", "Eraser", "Shapes", "Text", "Fill"],
          `The toolbar holds ${listed}`,
        );
        assert.deepEqual(names.slice(snapIndex), ["Snap", "Snapping rules"], `The toolbar holds ${listed}`);
        const presets = names.slice(6, snapIndex - 1);
        assert.equal(names[snapIndex - 1], "Add colour", `The toolbar holds ${listed}`);
        assert.equal(presets.length, 3, `The Pen has not three presets: ${listed}`);
        for (const preset of presets) {
          assert.match(preset, /^Colour \d+: .+$/, `The toolbar holds ${listed}`);
        }
        for (const item of items) {
          assert.equal(item.words, "", `${item.name} shows the words "${item.words}"`);
          assert.ok(
            item.width >= 44 && item.height >= 44,
            `${item.name} has a ${item.width} × ${item.height} hit region`,
          );
        }
        await expect(toolbarItem(frame, "Lasso").locator("svg.lucide-lasso")).toHaveCount(1);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `a long press opens the options of a tool that is not active, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        await chooseTool(frame, input, "Lasso");
        const text = toolbarItem(frame, "Text");
        await expect(text).toHaveAttribute("aria-pressed", "false");
        await input.longPress(await stableCenter(text));
        await expect(text, "A long press did not activate the tool").toHaveAttribute("aria-pressed", "true");
        const menu = activeToolMenu(frame);
        await expect(menu, "A long press on an inactive tool opened no options").toBeVisible();
        await expectToolOptions(menu, "Text");
      },
    );
  }

  story(
    { viewport: { width: 768, height: 1024 } },
    "names each assigned shortcut in its tool tooltip and runs it from the drawing toolbar",
    async function () {
      await editorReady(page);
      const frame = editorFrame(page);
      const input = await TabletInput.attach(page);
      const rail = drawingToolbar(frame);
      const tools: readonly [name: string, shortcut: string | null, tool: string | null][] = [
        ["Lasso", "V", "select"],
        ["Pen", "F", "addFreehand"],
        ["Eraser", null, null],
        ["Shapes", "S", "addShape"],
        ["Text", "N", "addNode"],
        ["Fill", null, null],
      ];
      for (const [name, shortcut, tool] of tools) {
        const box = (await rail.getByRole("button", { name, exact: true }).boundingBox())!;
        await input.penHover({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
        const tooltip = frame.getByRole("tooltip");
        await expect(tooltip).toBeVisible();
        const text = await tooltip.innerText();
        if (shortcut === null) {
          assert.doesNotMatch(text, /\([A-Z]\)|Ctrl|Cmd|Shift|Alt|Esc/, `${name} tooltip`);
        } else {
          assert.ok(text.includes(`(${shortcut})`), `${name} tooltip lacks ${shortcut}: ${text}`);
        }
        await input.penHover({ x: 2, y: 2 });
        if (tool !== null) {
          await page.keyboard.press(shortcut!);
          await expect.poll(async () => (await editorDebug(page)).tool).toBe(tool);
        }
      }
    },
  );
});
