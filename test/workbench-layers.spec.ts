import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  emptyCanvasGesture,
  fitDiagram,
  pasteCode,
  stableCenter,
  storyScreenshot,
  strokePoint,
  TabletInput,
} from "./tablet";
import {
  chooseShape,
  chooseTool,
  documentPanelButton,
  page,
  sidePanel,
  story,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `inserts, deletes, and opens layers through touch routes in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}\draw (0,0) circle (2cm);\end{tikzpicture}`);
        const frame = editorFrame(page);
        await expect(frame.locator("[data-source-id]")).toHaveCount(1);
        const input = await TabletInput.attach(page);
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;

        await chooseShape(frame, input, "Line");
        assert.equal((await editorDebug(page)).tool, "addLine");
        const from = {
          x: viewport.x + viewport.width * 0.7,
          y: viewport.y + viewport.height * 0.3,
        };
        await input.penStroke([
          from,
          { x: from.x + 40, y: from.y + 30 },
          { x: from.x + 80, y: from.y + 60 },
        ]);
        await expect(frame.locator("[data-source-id]")).toHaveCount(2);
        await expect
          .poll(async () => (await editorDebug(page)).source)
          .toMatch(/\\draw[^;]*--[^;]*;/);

        await chooseTool(frame, input, "Lasso");
        await input.touch([(await emptyCanvasGesture(frame, [{ x: 0, y: 0 }]))[0]]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual([]);
        await fitDiagram(frame, input);
        await input.longPress(
          await strokePoint(page, frame.locator("circle[data-source-id]").first(), 0.5),
        );
        await input.touch([
          await stableCenter(
            frame.getByRole("menu").first().getByRole("menuitem", { name: "Delete", exact: true }),
          ),
        ]);
        await expect(frame.locator("circle[data-source-id]")).toHaveCount(0);
        assert.doesNotMatch((await editorDebug(page)).source, /circle/);

        await input.touch([
          await stableCenter(documentPanelButton("Layers")),
        ]);
        const panel = sidePanel(frame, "Layers");
        await expect(panel.getByRole("heading", { name: "Layers", exact: true })).toBeVisible();
        await expect(panel.getByText("Line", { exact: true })).toBeVisible();
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `adds a layer from the header icon and filters the tree through Layers settings in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
\begin{scope}[name=Backdrop]
\draw (0,0) circle (1cm);
\end{scope}
\draw (2,0) -- (4,0);
\end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        const source = async () => (await editorDebug(page)).source;
        await tap(documentPanelButton("Layers"));
        const panel = sidePanel(frame, "Layers");
        const header = panel.getByRole("toolbar", { name: "Layers header", exact: true });
        await expect(header).toBeVisible();

        const headerNames = await header.getByRole("button").evaluateAll((buttons) =>
          buttons.map((button) => button.getAttribute("aria-label")),
        );
        for (const name of [
          "New layer",
          "Layers settings",
          "Lower one step",
          "Raise one step",
        ]) {
          assert.ok(headerNames.includes(name), `The Layers header lacks ${name}: ${headerNames}`);
        }
        for (const name of [
          "Group selection",
          "Ungroup selection",
          "Layers view",
          "Objects view",
          "Send to back",
          "Bring to front",
        ]) {
          assert.ok(!headerNames.includes(name), `${name} is still in the Layers header`);
        }
        const panelBox = (await panel.boundingBox())!;
        for (const button of await header.getByRole("button").all()) {
          const box = (await button.boundingBox())!;
          assert.ok(
            box.x >= panelBox.x && box.x + box.width <= panelBox.x + panelBox.width &&
              box.y >= panelBox.y && box.y + box.height <= panelBox.y + panelBox.height,
            `${await button.getAttribute("aria-label")} at ${JSON.stringify(box)} is outside the Layers panel at ${JSON.stringify(panelBox)}`,
          );
          assert.ok(
            box.width >= 44 && box.height >= 44,
            `${await button.getAttribute("aria-label")} is ${box.width}x${box.height} px, under a fingertip`,
          );
        }

        const layerRows = () => panel.locator('[data-objects-row="layer"]');
        const objectRows = () => panel.locator('[data-objects-row="object"]');
        const allRows = () => panel.locator("[data-objects-row]");
        const layerNames = () =>
          layerRows().evaluateAll((rows) => rows.map((row) => row.getAttribute("data-layer-name")));
        await expect.poll(() => objectRows().count()).toBeGreaterThan(0);
        assert.ok((await layerRows().count()) >= 1, "The authored scope is not a layer row");
        await tap(header.getByRole("button", { name: "New layer", exact: true }));
        await expect.poll(source).toMatch(/\\begin\{scope\}\[name=Layer \d+\]/);
        await expect.poll(() => layerRows().count()).toBe(2);

        const fullTree = await allRows().count();
        const fullLayers = await layerNames();
        const fullObjects = await objectRows().count();
        await tap(header.getByRole("button", { name: "Layers settings", exact: true }));
        const settings = panel.getByRole("dialog", { name: "Layers settings", exact: true });
        await expect(settings).toBeVisible();
        await tap(settings.getByRole("checkbox", { name: "Only show layers", exact: true }));
        await expect.poll(() => objectRows().count()).toBe(0);
        await expect.poll(() => allRows().count()).toBe(fullLayers.length);
        expect(await layerNames()).toEqual(fullLayers);
        await tap(settings.getByRole("checkbox", { name: "Only show layers", exact: true }));
        await expect.poll(() => allRows().count()).toBe(fullTree);
        await expect.poll(() => objectRows().count()).toBe(fullObjects);
        expect(await layerNames()).toEqual(fullLayers);
        await storyScreenshot(page, `layers-header-filter-${tablet.name}`);
      },
    );
  }
});
