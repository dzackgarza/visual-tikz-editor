import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  pasteCode,
  settledCenter,
  stableCenter,
  strokePoint,
  TabletInput,
} from "./tablet";
import { chooseTool, documentHistory, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `rotates a square 45 degrees by its handle with the pen in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}\draw (2,2) rectangle (6,6);\end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const square = frame.locator('svg [data-source-id="path:0"]').first();
        await expect(square).toBeVisible();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([await strokePoint(page, square, 0.1)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);
        const handle = await settledCenter(frame.getByTestId("canvas-rotate-handle"));
        const centre = await settledCenter(square);
        const radius = Math.hypot(handle.x - centre.x, handle.y - centre.y);
        const from = Math.atan2(centre.y - handle.y, handle.x - centre.x);
        const path = Array.from({ length: 10 }, (_, i) => {
          const angle = from + ((Math.PI / 4) * i) / 9;
          return { x: centre.x + radius * Math.cos(angle), y: centre.y - radius * Math.sin(angle) };
        });
        await input.penDown(path[0]);
        for (const point of path.slice(1)) {
          await input.penMove(point);
        }
        await input.penUp(path[path.length - 1]);
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/rotate/);
        const source = (await editorDebug(page)).source;
        assert.match(
          source,
          /rotate( around)?=\{?45\b/,
          `The square did not turn 45 degrees: ${source}`,
        );
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `undoes a handle rotation, then a quarter-turn and a flip, and keeps transforming in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const authored = String.raw`\begin{tikzpicture}\draw (2,2) rectangle (6,5);\end{tikzpicture}`;
        await pasteCode(page, authored);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const rectangle = frame.locator('svg [data-source-id="path:0"]').first();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([await strokePoint(page, rectangle, 0.1)]);
        const strip = frame.getByRole("toolbar", { name: "Selection", exact: true });
        const selected = async () => (await editorDebug(page)).selection;
        const source = async () => (await editorDebug(page)).source;
        const undo = async () => {
          await input.penStroke([await stableCenter(documentHistory("Undo"))]);
          await expect.poll(source).toBe(authored);
          await editorReady(page);
          await expect.poll(selected).toEqual(["path:0"]);
        };
        await expect.poll(selected).toEqual(["path:0"]);
        const handle = await settledCenter(frame.getByTestId("canvas-rotate-handle"));
        const centre = await settledCenter(rectangle);
        const radius = Math.hypot(handle.x - centre.x, handle.y - centre.y);
        const start = Math.atan2(centre.y - handle.y, handle.x - centre.x);
        const path = Array.from({ length: 10 }, (_, index) => {
          const angle = start + Math.PI * index / 18;
          return { x: centre.x + radius * Math.cos(angle), y: centre.y - radius * Math.sin(angle) };
        });
        await input.penDown(path[0]);
        for (const point of path.slice(1)) await input.penMove(point);
        await input.penUp(path.at(-1)!);
        await expect.poll(source).toMatch(/rotate/);
        await undo();

        const command = async (name: string) => {
          await input.penStroke([await stableCenter(strip.getByRole("button", { name: "More", exact: true }))]);
          await input.penStroke([await stableCenter(frame.getByRole("menuitem", { name: /^Transform/ }))]);
          await input.penStroke([await stableCenter(frame.getByRole("menu").last().getByRole("menuitem", { name, exact: true }))]);
          await expect.poll(source).not.toBe(authored);
          await undo();
        };
        await command("Rotate Right 90°");
        await command("Flip Horizontally");
        await command("Flip Vertically");
      },
    );
  }
});
