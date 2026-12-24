import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  emptyCanvasGesture,
  fitDiagram,
  pasteCode,
  type Point,
  selectedPoints,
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
      `edits a locked curve point and subset, misses, undoes, and keeps editing in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const authored = String.raw`\begin{tikzpicture}
\draw (2,0) .. controls (3,4) and (5,4) .. (6,0) .. controls (7,-4) and (9,-4) .. (10,0) .. controls (11,4) and (13,4) .. (14,0) .. controls (15,-4) and (17,-4) .. (18,0);
\end{tikzpicture}`;
        await pasteCode(page, authored);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        const curve = frame.locator('svg [data-source-id="path:0"]').first();
        await input.penStroke([await strokePoint(page, curve, 0.15)]);
        const strip = frame.getByRole("toolbar", { name: "Selection", exact: true });
        const action = (name: string) => strip.getByRole("button", { name, exact: true });
        await input.penStroke([await stableCenter(action("Lock"))]);
        await expect(action("Lock")).toHaveAttribute("aria-pressed", "true");
        await input.penStroke([await stableCenter(action("Edit Points"))]);
        const anchors = frame.locator('rect[data-handle-kind="move-handle"][data-source-id="path:0"]');
        await expect(anchors).toHaveCount(5);
        const pointAt = async (index: number) => {
          const boxes = await anchors.evaluateAll((nodes) => nodes.map((node) => {
            const box = node.getBoundingClientRect();
            return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          }).sort((a, b) => a.x - b.x));
          const iframe = (await page.locator('iframe[title="TikZ visual editor"]').boundingBox())!;
          return { x: iframe.x + boxes[index].x, y: iframe.y + boxes[index].y };
        };
        await input.penStroke([await pointAt(1)]);
        await expect(selectedPoints(frame)).toHaveCount(1);
        await expect(frame.locator('circle[data-handle-kind="move-handle"][data-source-id="path:0"]')).toHaveCount(2);
        await input.penStroke([await stableCenter(action("Corner"))]);
        await expect.poll(async () => (await editorDebug(page)).source).not.toBe(authored);
        await input.penStroke([(await emptyCanvasGesture(frame))[0]]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);
        await input.penStroke([await stableCenter(documentHistory("Undo"))]);
        await expect.poll(async () => (await editorDebug(page)).source).toBe(authored);
        await editorReady(page);
        await expect(selectedPoints(frame)).toHaveCount(1);
        await input.penStroke([await pointAt(2)]);
        await expect(selectedPoints(frame)).toHaveCount(2);
        await input.penStroke([await stableCenter(action("Delete"))]);
        await expect.poll(async () => (await editorDebug(page)).source).not.toBe(authored);
        await input.penStroke([await stableCenter(documentHistory("Undo"))]);
        await expect.poll(async () => (await editorDebug(page)).source).toBe(authored);
        await editorReady(page);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);
        await expect(selectedPoints(frame)).toHaveCount(2);
        await input.penStroke([await pointAt(3)]);
        await expect(selectedPoints(frame)).toHaveCount(3);
        await input.penStroke([await stableCenter(action("Done"))]);
        await expect(action("Edit Points")).toBeVisible();
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `a double tap on a curve enters point editing, a double tap on the curve there adds a point, and a double tap off the curve leaves, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
        \draw (2,0) .. controls (6,8) and (10,8) .. (14,0);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const curve = frame.locator('svg [data-source-id="path:0"]').first();
        await expect(curve).toBeVisible();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        const menu = frame.getByRole("toolbar", { name: "Selection", exact: true });
        const segments = async () => ((await editorDebug(page)).source.match(/\.\. controls/g) ?? []).length;
        const penTap = async (point: Point) => input.penStroke([point]);
        const contacts: [(point: Point) => Promise<void>, number][] = [
          [(point) => input.doubleTap(point), 0.6],
          [
            async (point) => {
              await penTap(point);
              await new Promise((resolve) => setTimeout(resolve, 80));
              await penTap(point);
            },
            0.4,
          ],
        ];
        for (const [doubleTap, along] of contacts) {
          const before = await segments();
          await doubleTap(await strokePoint(page, curve, 0.25));
          await expect(menu.getByRole("button", { name: "Done", exact: true })).toBeVisible();
          assert.deepEqual((await editorDebug(page)).selection, ["path:0"]);
          assert.equal(await segments(), before, "the double tap that opens the points of a curve added a point to it");
          await doubleTap(await strokePoint(page, curve, along));
          await expect.poll(segments).toBe(before + 1);
          await expect(menu.getByRole("button", { name: "Done", exact: true })).toBeVisible();
          await doubleTap((await emptyCanvasGesture(frame, [{ x: 0, y: 0 }]))[0]);
          await expect(menu.getByRole("button", { name: "Edit Points", exact: true })).toBeVisible();
          assert.deepEqual((await editorDebug(page)).selection, ["path:0"]);
        }
      },
    );
  }
});
