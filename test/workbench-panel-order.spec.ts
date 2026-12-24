import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  editorDebug,
  editorFrame,
  fitDiagram,
  layoutBox,
  stableCenter,
  storyScreenshot,
  strokePoint,
  TABLET_VIEWPORTS,
  TabletInput,
} from "./tablet";
import {
  author,
  chooseTool,
  documentPanelButton,
  drawingToolbar,
  page,
  story,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of TABLET_VIEWPORTS) {
    story(
      { viewport: tablet },
      `Layers then Properties: one panel at a time; a second tap closes each, in ${tablet.name}`,
      async function () {
        await author(String.raw`\begin{tikzpicture}
\draw (0,0) -- (4,2);
\path[use as bounding box] (-2,-2) rectangle (8,6);
\end{tikzpicture}`);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        const line = frame.locator('svg [data-source-id="path:0"]').first();
        await input.penStroke([await strokePoint(page, line, 0.5)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);
        const layers = frame.getByRole("complementary", { name: "Layers", exact: true });
        const properties = frame.getByRole("complementary", { name: "Properties", exact: true });
        const code = page.locator(".cm-content");
        const ownPanel = async (panel: Locator, title: "Layers" | "Properties") => {
          await expect(panel.getByRole("heading", { name: title, exact: true })).toBeVisible();
          await expect(panel.getByRole("button", { name: `Close ${title.toLowerCase()}`, exact: true })).toBeVisible();
          await expect(panel.getByRole("tab")).toHaveCount(0);
        };
        const pressed = async (open: "Layers" | "Properties" | null) => {
          for (const name of ["Layers", "Properties"] as const) {
            await expect(documentPanelButton(name)).toHaveAttribute("aria-pressed", String(name === open));
          }
        };
        const canvasViewport = frame.locator('[data-canvas-viewport="true"]');
        const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
          Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
          Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
        const dockedAtCanvasEdge = async (panel: Locator, title: "Layers" | "Properties") => {
          await expect(async () => {
            const box = await layoutBox(panel);
            const area = await layoutBox(canvasViewport);
            if (tablet.name === "landscape") {
              assert.ok(
                box.x > area.x + area.width / 2 && box.height > box.width,
                `${title} is not a tall pane at the trailing canvas edge: ${JSON.stringify({ box, area })}`,
              );
              assert.ok(
                box.x + box.width >= area.x + area.width - 16,
                `${title} does not end at the canvas tail: ${JSON.stringify({ box, area })}`,
              );
            } else {
              assert.ok(
                box.width > area.width * 0.9 &&
                  box.height < area.height * 0.55 &&
                  box.y > area.y + area.height / 3,
                `${title} is not a shallow bottom sheet: ${JSON.stringify({ box, area })}`,
              );
            }
            assert.equal(
              overlap(box, await layoutBox(drawingToolbar(frame))),
              0,
              `${title} covers the dock: ${JSON.stringify({ box })}`,
            );
          }).toPass({ timeout: 5_000 });
          await expect(async () => {
            const panelBox = await layoutBox(panel);
            const lineBox = await layoutBox(line);
            expect(
              overlap(panelBox, lineBox),
              `${title} covers the selected line`,
            ).toBe(0);
            if (tablet.name === "landscape") {
              assert.ok(
                lineBox.x + lineBox.width <= panelBox.x,
                `${title} left the selected line under the pane: ${JSON.stringify({ lineBox, panelBox })}`,
              );
            } else {
              assert.ok(
                lineBox.y + lineBox.height <= panelBox.y,
                `${title} left the selected line under the sheet: ${JSON.stringify({ lineBox, panelBox })}`,
              );
            }
          }).toPass({ timeout: 5_000 });
        };

        await tap(documentPanelButton("Layers"));
        await expect(layers).toBeVisible();
        await ownPanel(layers, "Layers");
        await pressed("Layers");
        await dockedAtCanvasEdge(layers, "Layers");
        await storyScreenshot(page, `layers-panel-${tablet.name}`);

        await tap(documentPanelButton("Properties"));
        await expect(properties).toBeVisible();
        await expect(layers).toHaveCount(0);
        await ownPanel(properties, "Properties");
        await pressed("Properties");
        await dockedAtCanvasEdge(properties, "Properties");

        await tap(properties.getByRole("button", { name: "Close properties", exact: true }));
        await expect(properties).toHaveCount(0);
        await pressed(null);

        for (const [name, panel] of [["Layers", layers], ["Properties", properties]] as const) {
          await tap(documentPanelButton(name));
          await expect(panel).toBeVisible();
          await tap(documentPanelButton(name));
          await expect(panel).toHaveCount(0);
          await pressed(null);
        }

        await tap(documentPanelButton("Layers"));
        await expect(layers).toBeVisible();
        await tap(page.getByRole("button", { name: "Code: left sidebar", exact: true }));
        await expect(code).toBeVisible();
        await expect(layers).toHaveCount(0);
        await pressed(null);
        await tap(documentPanelButton("Properties"));
        await expect(properties).toBeVisible();
        await expect(code).toBeHidden();
      },
    );
  }
});
