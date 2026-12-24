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
  TabletInput,
} from "./tablet";
import { documentPanelButton, page, sidePanel, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `renames a layer from the row menu and moves the selection into it in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
\draw (0,0) circle (0.4cm);
\draw (2,0) -- (4,0);
\node at (5,0) {$x$};
\begin{scope}[name=Target]
\end{scope}
\end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        const pen = async (locator: Locator) => input.penStroke([await stableCenter(locator)]);
        const source = async () => (await editorDebug(page)).source;
        await tap(documentPanelButton("Layers"));
        const panel = sidePanel(frame, "Layers");

        const row = panel.locator('[data-objects-row="layer"][data-layer-name="Target"]');
        await expect(row).toBeVisible();
        const metrics = await row.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const name = el.querySelector('button[aria-label$="layer"]')?.getBoundingClientRect();
          const eye = el.querySelector('[data-row-affordance="visibility"]')?.getBoundingClientRect();
          const lock = el.querySelector('[data-row-affordance="lock"]')?.getBoundingClientRect();
          const actionRows = el.querySelectorAll('[class*="layerActions"], [class*="objectActions"]').length;
          const pencil = el.querySelector('button[aria-label^="Rename "]');
          return {
            height: r.height,
            nameY: name ? name.top : -1,
            eyeY: eye ? eye.top : -1,
            lockY: lock ? lock.top : -1,
            actionRows,
            hasPencil: !!pencil,
          };
        });
        assert.equal(metrics.actionRows, 0, "per-row action button rows should be gone");
        assert.equal(metrics.hasPencil, false, "per-row rename pencil should be gone");
        assert.ok(metrics.height < 80, `row should be one line, got ${metrics.height}px`);
        assert.ok(Math.abs(metrics.nameY - metrics.eyeY) < 12, "eye should be on the same line as the name");
        assert.ok(Math.abs(metrics.nameY - metrics.lockY) < 12, "lock should be on the same line as the name");
        const affordanceOpacity = () => row.evaluate((el) => ({
          eye: getComputedStyle(el.querySelector('[data-row-affordance="visibility"]')!).opacity,
          lock: getComputedStyle(el.querySelector('[data-row-affordance="lock"]')!).opacity,
        }));
        assert.equal((await affordanceOpacity()).eye, "1", "the eye should always be visible on touch");
        assert.equal((await affordanceOpacity()).lock, "0", "an unlocked row should not show its lock on touch");

        const nameButton = row.getByRole("button", { name: "Target layer", exact: true });
        await pen(nameButton);
        await expect.poll(async () => (await editorDebug(page)).selection.length).toBe(1);
        await pen(nameButton);
        const menu = panel.getByRole("menu", { name: "Actions for Target", exact: true });
        await expect(menu).toBeVisible();
        await expect(menu.getByRole("menuitem")).toHaveText([
          "Rename", "Lock", "Raise", "Lower", "Move selection here", "Delete",
        ]);
        await expect(panel.getByRole("textbox", { name: "Layer name", exact: true })).toHaveCount(0);

        await pen(menu.getByRole("menuitem", { name: "Rename", exact: true }));
        const renameInput = panel.getByRole("textbox", { name: "Layer name", exact: true });
        await expect(renameInput).toBeVisible();
        await renameInput.fill("Renamed");
        await renameInput.press("Enter");
        await expect.poll(source).toContain(String.raw`\begin{scope}[name=Renamed]`);

        const objectRow = panel.locator('[data-objects-row="object"]').filter({ hasText: "Circle" });
        await expect(objectRow).toBeVisible();
        await objectRow.locator('button[class*="titleButton"]').click();
        await expect.poll(async () => (await editorDebug(page)).selection.length).toBe(1);
        const renamedRow = panel.locator('[data-objects-row="layer"][data-layer-name="Renamed"]');
        await renamedRow.click({ button: "right", position: { x: 8, y: 8 } });
        const menu2 = panel.getByRole("menu", { name: "Actions for Renamed", exact: true });
        await expect(menu2).toBeVisible();
        const moveItem = menu2.getByRole("menuitem", { name: "Move selection here", exact: true });
        await expect(moveItem).toBeEnabled();
        await moveItem.click();
        await expect.poll(source).toMatch(/\\begin\{scope\}\[name=Renamed\][\s\S]*\\draw \(0,0\) circle \(0\.4cm\);[\s\S]*\\end\{scope\}/);

        const layers = () =>
          panel.locator('[data-objects-row="layer"]').evaluateAll((rows) =>
            rows.map((row) => row.getAttribute("data-layer-name")),
          );
        await tap(panel.getByRole("button", { name: "New layer", exact: true }));
        const freshLayerName = (await layers()).find((name) => name?.startsWith("Layer "));
        assert.ok(freshLayerName, "New layer did not add a layer row");
        const freshRow = panel.locator(`[data-objects-row="layer"][data-layer-name="${freshLayerName}"]`);
        const freshName = freshRow.getByRole("button", { name: `${freshLayerName} layer`, exact: true });
        await tap(freshName);
        await expect.poll(async () => (await editorDebug(page)).selection.length).toBe(1);
        await tap(freshName);
        const fingerMenu = panel.getByRole("menu", { name: `Actions for ${freshLayerName}`, exact: true });
        await expect(fingerMenu).toBeVisible();
        await expect(panel.getByRole("textbox", { name: "Layer name", exact: true })).toHaveCount(0);
        await tap(fingerMenu.getByRole("menuitem", { name: "Rename", exact: true }));
        const fingerInput = panel.getByRole("textbox", { name: "Layer name", exact: true });
        await expect(fingerInput).toBeVisible();
        await fingerInput.fill("Finger");
        await fingerInput.press("Enter");
        await expect.poll(source).toContain(String.raw`\begin{scope}[name=Finger]`);

        const fingerRow = panel.locator('[data-objects-row="layer"][data-layer-name="Finger"]');
        await tap(fingerRow.getByRole("button", { name: "Finger layer", exact: true }));
        const lockMenu = panel.getByRole("menu", { name: "Actions for Finger", exact: true });
        await expect(lockMenu).toBeVisible();
        await tap(lockMenu.getByRole("menuitem", { name: "Lock", exact: true }));
        const fingerLock = fingerRow.locator('[data-row-affordance="lock"]');
        await expect(fingerLock).toHaveAttribute("aria-pressed", "true");
        await expect
          .poll(() => fingerRow.evaluate((el) => getComputedStyle(el.querySelector('[data-row-affordance="lock"]')!).opacity))
          .toBe("1");
        await tap(fingerRow.getByRole("button", { name: "Finger layer", exact: true }));
        await tap(panel.getByRole("menu", { name: "Actions for Finger", exact: true }).getByRole("menuitem", { name: "Unlock", exact: true }));
        await expect(fingerLock).toHaveAttribute("aria-pressed", "false");

        expect(await layers()).toEqual(["Finger", "Renamed"]);
        await tap(fingerRow.getByRole("button", { name: "Finger layer", exact: true }));
        await tap(panel.getByRole("menu", { name: "Actions for Finger", exact: true }).getByRole("menuitem", { name: "Lower", exact: true }));
        await expect.poll(layers).toEqual(["Renamed", "Finger"]);
        await tap(fingerRow.getByRole("button", { name: "Finger layer", exact: true }));
        await tap(panel.getByRole("menu", { name: "Actions for Finger", exact: true }).getByRole("menuitem", { name: "Raise", exact: true }));
        await expect.poll(layers).toEqual(["Finger", "Renamed"]);

        await expect(fingerRow).toHaveAttribute("draggable", "true");
        await expect(renamedRow).toHaveAttribute("draggable", "true");

        const renamedRowAgain = panel.locator('[data-objects-row="layer"][data-layer-name="Renamed"]');
        await tap(renamedRowAgain.getByRole("button", { name: "Renamed layer", exact: true }));
        await tap(renamedRowAgain.getByRole("button", { name: "Renamed layer", exact: true }));
        await tap(panel.getByRole("menu", { name: "Actions for Renamed", exact: true }).getByRole("menuitem", { name: "Delete", exact: true }));
        await expect.poll(source).not.toContain("Renamed");
        await expect.poll(layers).toEqual(["Finger"]);
        await storyScreenshot(page, `layers-row-menu-${tablet.name}`);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `renames a layer by double-click on its name with a mouse in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
\begin{scope}[name=Target]
\draw (0,0) circle (0.4cm);
\end{scope}
\end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        const source = async () => (await editorDebug(page)).source;
        await tap(documentPanelButton("Layers"));
        const panel = sidePanel(frame, "Layers");
        const row = panel.locator('[data-objects-row="layer"][data-layer-name="Target"]');
        const nameButton = row.getByRole("button", { name: "Target layer", exact: true });
        await nameButton.dblclick();
        const renameInput = panel.getByRole("textbox", { name: "Layer name", exact: true });
        await expect(renameInput).toBeVisible();
        await renameInput.fill("MouseRenamed");
        await renameInput.press("Enter");
        await expect.poll(source).toContain(String.raw`\begin{scope}[name=MouseRenamed]`);
      },
    );
  }
});
