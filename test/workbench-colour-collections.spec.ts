import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  stableCenter,
  TabletInput,
} from "./tablet";
import {
  canvasFreeArea,
  drawingToolbar,
  openSettings,
  page,
  story,
  toolbarItem,
  url,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `creates, renames, switches and deletes colour collections in Settings in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => {
          await input.touch([await stableCenter(locator)]);
        };
        const activeColors = async () => {
          const response = await page.request.get(`${url}api/preferences`);
          assert.equal(response.status(), 200);
          const saved = ((await response.json()) as Record<string, string>)["tikz-editor:settings"];
          if (!saved) return null;
          const picker = (JSON.parse(saved) as {
            settings: { colorPicker: { activeCollectionId: string; collections: { id: string; colors: string[] }[] } };
          }).settings.colorPicker;
          return picker.collections.find((entry) => entry.id === picker.activeCollectionId)!.colors;
        };
        const openColors = async () => {
          const dialog = await openSettings();
          await tap(dialog.getByTestId("settings-category-colors"));
          return dialog;
        };
        let dialog = await openColors();
        const collection = dialog.getByLabel("Collection", { exact: true });
        const names = () => collection.locator("option").allInnerTexts();
        assert.deepEqual(await names(), ["Default"]);
        await tap(dialog.getByRole("button", { name: "New collection" }));
        await dialog.getByLabel("Collection name", { exact: true }).fill("Roots");
        assert.deepEqual(await names(), ["Default", "Roots"]);
        assert.equal(await collection.locator("option:checked").innerText(), "Roots");
        await expect.poll(async () => (await activeColors())?.length ?? 0).toBeGreaterThan(1);
        const original = (await activeColors())!;
        await tap(dialog.getByRole("button", { name: "Remove" }).first());
        await expect.poll(activeColors).toEqual(original.slice(1));
        await collection.selectOption({ label: "Default" });
        await expect.poll(activeColors).toEqual(original);
        await collection.selectOption({ label: "Roots" });
        await expect.poll(activeColors).toEqual(original.slice(1));
        const rootsId = await collection.inputValue();
        await expect.poll(async () => {
          const response = await page.request.get(`${url}api/preferences`);
          assert.equal(response.status(), 200);
          const preferences = await response.json() as Record<string, string>;
          const saved = preferences["tikz-editor:settings"];
          if (!saved) return null;
          const colorPicker = (JSON.parse(saved) as {
            settings: { colorPicker: { activeCollectionId: string; collections: { id: string; colors: string[] }[] } };
          }).settings.colorPicker;
          return {
            active: colorPicker.activeCollectionId,
            colors: colorPicker.collections.find((entry) => entry.id === rootsId)?.colors,
          };
        }).toEqual({ active: rootsId, colors: original.slice(1) });
        await page.reload();
        await editorReady(page);
        dialog = await openColors();
        assert.deepEqual(await names(), ["Default", "Roots"]);
        assert.equal(await collection.locator("option:checked").innerText(), "Roots");
        await tap(dialog.getByRole("button", { name: "Delete collection" }));
        assert.deepEqual(await names(), ["Default", "Roots"], "Deleted without confirmation");
        await tap(dialog.getByRole("button", { name: "Delete Roots" }));
        await expect.poll(names).toEqual(["Default"]);
        await expect.poll(activeColors).toEqual(original);
        await expect(dialog.getByRole("button", { name: "Delete collection" })).toBeDisabled();
      },
    );
  }

  story({}, "loads stored settings that hold the retired toolbar items and saves them without it", async function () {
    const stored = {
      settings: {
        general: { uiFontSizePx: 11, colorScheme: "system", canvasInvert: false },
        colorPicker: {
          collections: [
            { id: "default", name: "Default", colors: ["black", "white"] },
            { id: "roots", name: "Roots", colors: ["red", "blue"] },
          ],
          activeCollectionId: "roots",
        },
        toolbar: { dock: "bottom", items: [{ kind: "tool", id: "select" }, { kind: "separator" }] },
      },
    };
    const put = await page.request.put(`${url}api/preferences`, {
      data: { key: "tikz-editor:settings", value: JSON.stringify(stored) },
    });
    assert.equal(put.status(), 204);
    await page.reload();
    await editorReady(page);
    const dialog = await openSettings();
    await dialog.getByTestId("settings-category-colors").click();
    await expect(dialog.getByLabel("Collection", { exact: true }).locator("option:checked")).toHaveText("Roots");
    await dialog.getByLabel("Collection", { exact: true }).selectOption({ label: "Default" });
    await expect
      .poll(async () => {
        const preferences = (await (await page.request.get(`${url}api/preferences`)).json()) as Record<string, string>;
        const settings = (JSON.parse(preferences["tikz-editor:settings"]) as {
          settings: { colorPicker: { activeCollectionId: string }; toolbar: Record<string, unknown> };
        }).settings;
        return { active: settings.colorPicker.activeCollectionId, items: "items" in settings.toolbar };
      })
      .toEqual({ active: "default", items: false });
  });

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `a Pen stroke writes its preset's xcolor expression, as a shape does, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (target: Locator) => input.touch([await stableCenter(target)]);
        await tap(toolbarItem(frame, "Pen"));
        await expect(toolbarItem(frame, "Pen")).toHaveAttribute("aria-pressed", "true");
        const area = await canvasFreeArea(frame);
        const statements = async () =>
          Array.from((await editorDebug(page)).source.matchAll(/^[ \t]*\\draw.*$/gm), (match) => match[0].trim());
        const stroke = async (fy: number) => {
          const before = await statements();
          const y = area.top + fy * (area.bottom - area.top);
          await input.penStroke(
            Array.from({ length: 20 }, (_, i) => ({
              x: area.left + 0.2 * (area.right - area.left) + i * 0.02 * (area.right - area.left),
              y: y + (i % 2 === 0 ? -6 : 6),
            })),
          );
          await expect
            .poll(async () => (await statements()).length, { message: "The stroke added no path to the source" })
            .toBe(before.length + 1);
          return (await statements()).find((statement) => !before.includes(statement))!;
        };
        const black = await stroke(0.2);
        assert.doesNotMatch(black, /rgb|draw=/, `The black preset writes a colour: ${black}`);

        const blue = drawingToolbar(frame).getByRole("button", { name: /^Colour 2: / });
        await tap(blue);
        assert.match(await stroke(0.45), /^\\draw\[draw=blue\b/, "The blue preset does not write draw=blue");

        await tap(blue);
        const popup = frame.getByRole("dialog", { name: "Colour options" });
        await expect(popup).toBeVisible();
        await popup.getByLabel("Exact xcolor", { exact: true }).fill("red!50!blue");
        await popup.getByRole("button", { name: "Apply", exact: true }).click();
        await tap(blue);
        await expect(popup).toHaveCount(0);
        const mixed = await stroke(0.7);
        assert.match(mixed, /^\\draw\[draw=red!50!blue\b/, `The exact xcolor preset is not written as authored: ${mixed}`);
      },
    );
  }
});
