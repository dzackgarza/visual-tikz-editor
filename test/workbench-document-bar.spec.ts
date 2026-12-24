import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  pasteCode,
  stableCenter,
  storyScreenshot,
  TABLET_VIEWPORTS,
  TabletInput,
  waveAcross,
} from "./tablet";
import {
  barMenu,
  barMenuItem,
  chooseTool,
  documentPanelButton,
  page,
  settingsDialog,
  sidePanel,
  story,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of TABLET_VIEWPORTS) {
    story(
      { viewport: tablet },
      `each menu of the document bar opens under its own button and holds its commands, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const input = await TabletInput.attach(page);
        const names = (list: Locator) => list.getByRole("menuitem").allInnerTexts();
        const window = page.viewportSize()!;
        const menus = [
          ["title", ["New tikzpicture", "New tikzcd", "Open…", "Save", "Save As…"]],
          ["share", ["Copy TikZ", "PDF…", "SVG…", "PNG…"]],
          ["more", ["Settings…"]],
        ] as const;
        const separators = { title: 2, share: 1, more: 0 } as const;
        await expect(barMenu("title").button, "The title is not the file name").toHaveText("Unsaved Document");
        await expect(barMenu("share").button).toHaveAccessibleName("Share and Export");
        await expect(barMenu("more").button).toHaveAccessibleName("More");
        for (const [key, commands] of menus) {
          const menu = barMenu(key);
          await input.touch([await stableCenter(menu.button)]);
          await expect(menu.list, `A tap on the button of ${key} did not open its list`).toBeVisible();
          await expect(menu.button).toHaveAttribute("aria-expanded", "true");
          assert.deepEqual(await names(menu.list), [...commands], `The commands of ${key}`);
          await expect(menu.list.locator(".menu-separator"), `The separators of ${key}`).toHaveCount(separators[key]);
          const button = (await menu.button.boundingBox())!;
          const list = (await menu.list.boundingBox())!;
          assert.ok(
            list.y >= button.y + button.height && list.y - (button.y + button.height) <= 12,
            `The list of ${key} does not start under its button: ${JSON.stringify({ button, list })}`,
          );
          assert.ok(
            Math.abs(list.x - button.x) <= 1 || Math.abs(list.x + list.width - (button.x + button.width)) <= 1,
            `The list of ${key} shares no side with its button: ${JSON.stringify({ button, list })}`,
          );
          assert.ok(
            list.x >= 0 && list.x + list.width <= window.width && list.y + list.height <= window.height,
            `The list of ${key} leaves the window: ${JSON.stringify(list)}`,
          );
          for (const item of await menu.list.getByRole("menuitem").all()) {
            const box = (await item.boundingBox())!;
            assert.ok(box.height >= 44, `A command of ${key} is ${box.height} px high`);
          }
          await storyScreenshot(page, `document-bar-menu-${key}-${tablet.name}`);
          await input.touch([await stableCenter(menu.button)]);
          await expect(menu.list, `A second tap on the button of ${key} did not close its list`).toHaveCount(0);
          await expect(menu.button).toHaveAttribute("aria-expanded", "false");
        }
        await input.touch([await stableCenter(barMenu("title").button)]);
        await expect(barMenu("title").list).toBeVisible();
        await input.touch([await stableCenter(barMenu("share").button)]);
        await expect(barMenu("share").list).toBeVisible();
        await expect(barMenu("title").list, "The title menu stayed open beside Share and Export").toHaveCount(0);
        await input.touch([await stableCenter(barMenu("share").button)]);
        await expect(barMenu("share").list).toHaveCount(0);
        await input.touch([await stableCenter(barMenu("title").button)]);
        await input.touch([await stableCenter(barMenu("more").button)]);
        await expect(barMenu("more").list).toBeVisible();
        await expect(barMenu("title").list, "The title menu stayed open beside More").toHaveCount(0);
        await input.touch([await stableCenter(barMenuItem("Settings…"))]);
        await expect(barMenu("more").list, "The choice left More open").toHaveCount(0);
        await expect(settingsDialog()).toBeVisible();
      },
    );
  }

  story(
    { viewport: { width: 800, height: 1024 } },
    "the canvas keeps its place while the status line changes, and the document bar is one row, at window widths from 560 to 800 px",
    async function () {
      await editorReady(page);
      const frame = editorFrame(page);
      const input = await TabletInput.attach(page);
      await chooseTool(frame, input, "Pen");
      const status = page.locator(".tikz-standalone-status");
      const source = async () => (await editorDebug(page)).source;
      const widths = [560, 590, 620, 650, 680, 710, 740, 770, 800];
      const oneRow = async (width: number) => {
        const rows = await page
          .locator(".document-bar > .bar-menu > button, .document-bar > div:not(.bar-menu) > button, .document-bar > div > .bar-menu > button")
          .evaluateAll((buttons) => buttons.map((button) => Math.round(button.getBoundingClientRect().top)));
        assert.equal(rows.length, 7, "The document bar does not hold its seven buttons");
        assert.equal(
          new Set(rows).size,
          1,
          `At ${width} px and "${await status.innerText()}" the buttons of the document bar are in rows at ${[...new Set(rows)]}`,
        );
      };
      for (const [index, width] of widths.entries()) {
        await page.setViewportSize({ width, height: 1024 });
        await oneRow(width);
        await page.evaluate(`(() => {
          const seen = { tops: new Set(), texts: new Set() };
          const canvas = document.querySelector('iframe[title="TikZ visual editor"]');
          const line = document.querySelector(".tikz-standalone-status");
          const read = () => { seen.tops.add(Math.round(canvas.getBoundingClientRect().top)); seen.texts.add(line.textContent); };
          read();
          new MutationObserver(read).observe(document.querySelector(".document-bar"), { subtree: true, childList: true, characterData: true });
          window.__barWatch = seen;
        })()`);
        const before = await source();
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        await input.penStroke(waveAcross(viewport, 0.3, 0.15 + index * 0.06, 100));
        await expect.poll(source, { message: `At ${width} px the stroke was not written` }).not.toBe(before);
        await expect(status).toHaveText("Recovery saved · not saved as file");
        await oneRow(width);
        if (width === 560 || width === 740) {
          await storyScreenshot(page, `document-bar-${width}-px`);
        }
        const seen = (await page.evaluate(
          "({ tops: [...window.__barWatch.tops], texts: [...window.__barWatch.texts] })",
        )) as { tops: number[]; texts: string[] };
        assert.ok(seen.texts.length > 1, `At ${width} px the status line did not change: ${seen.texts}`);
        assert.equal(seen.tops.length, 1, `At ${width} px the canvas moved between ${seen.tops} as the status line read ${seen.texts.join(" | ")}`);
      }
    },
  );

  story(
    {},
    "each title-menu shortcut runs its command",
    async function () {
      await editorReady(page);
      const source = () => page.locator(".cm-content");
      const edited = String.raw`\begin{tikzpicture}\draw (0,0) -- (1,1);\end{tikzpicture}`;
      const shortcut = async (key: string, shiftKey = false) => {
        await page.evaluate(() => {
          const active = document.activeElement;
          if (active instanceof HTMLElement) active.blur();
          document.body.focus();
        });
        await page.keyboard.press(shiftKey ? `Control+Shift+${key}` : `Control+${key}`);
      };
      const showCode = async () => {
        const button = page.getByRole("button", { name: "Code: left sidebar", exact: true });
        const visible = () => source().isVisible().catch(() => false);
        if (!await visible()) await button.click();
        if (!await visible()) await button.click();
        await expect(source()).toBeVisible();
      };

      let opened = 0;
      await page.route("**/api/open", async (route) => {
        opened += 1;
        await route.fulfill({ status: 204 });
      });
      await shortcut("o");
      await expect.poll(() => opened).toBe(1);

      await showCode();
      await pasteCode(page, edited);
      await expect(source()).toHaveText(edited);
      await shortcut("n");
      const prompt = page.getByRole("dialog", { name: "Save changes?" });
      await expect(prompt).toBeVisible();
      await prompt.getByRole("button", { name: "Discard" }).click();
      await expect(prompt).toHaveCount(0);
      await showCode();
      await expect(source()).not.toHaveText(edited);

      await pasteCode(page, edited);
      await expect(source()).toHaveText(edited);
      let saveBody = "";
      let saveAsBody = "";
      await page.route("**/api/document", async (route) => {
        if (route.request().method() === "PUT") {
          saveBody = route.request().postData() ?? "";
          await route.fulfill({ status: 204, headers: { etag: '"2"' } });
          return;
        }
        await route.fallback();
      });
      await page.route("**/api/save-as", async (route) => {
        saveAsBody = route.request().postData() ?? "";
        await route.fulfill({
          status: 200,
          headers: {
            "content-type": "application/json",
            etag: '"2"',
            "x-document-path": "/tmp/diagram.tikz",
            "x-document-saved": "true",
            "x-document-id": "saved-1",
            "x-document-recovery": "none",
          },
          body: JSON.stringify({ path: "/tmp/diagram.tikz", revision: '"2"', saved: true, id: "saved-1" }),
        });
      });
      await shortcut("s");
      await expect.poll(() => saveAsBody).toBe(edited);

      saveAsBody = "";
      await showCode();
      await pasteCode(page, edited + " % more");
      await expect(source()).toHaveText(edited + " % more");
      await shortcut("s");
      await expect.poll(() => saveBody).toBe(edited + " % more");

      saveAsBody = "";
      await shortcut("s", true);
      await expect.poll(() => saveAsBody).toBe(edited + " % more");
    },
  );

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `a tap on another control of the shell closes the title menu, and the control still acts, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const file = barMenu("title");
        await input.touch([await stableCenter(file.button)]);
        await expect(file.list).toBeVisible();
        await input.touch([await stableCenter(documentPanelButton("Layers"))]);
        await expect(sidePanel(frame, "Layers"), "The tap on Layers did not open it").toBeVisible();
        await expect(file.list, "The title menu stayed open after a tap on Layers").toHaveCount(0);
      },
    );
  }
});
