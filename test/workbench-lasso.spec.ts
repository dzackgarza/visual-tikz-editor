import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  emptyCanvasGesture,
  fitDiagram,
  type Point,
  selectedPoints,
  stableCenter,
  strokePoint,
  TabletInput,
} from "./tablet";
import {
  activeToolMenu,
  author,
  canvasFreeArea,
  chooseTool,
  documentHistory,
  figureAxes,
  page,
  story,
  toolbarItem,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `the Lasso selects by tap, by Freehand, Rectangle, and Ellipse drag, and moves by a drag on the selection, in ${tablet.name}`,
      async function () {
        await author(String.raw`\begin{tikzpicture}
\draw (0,0) -- (10,0);
\draw (0,0) -- (0,10);
\draw (2,4) circle (1);
\draw (6,4) circle (1);
\draw (2,7) -- (6,7);
\path[use as bounding box] (-2,-2) rectangle (12,12);
\end{tikzpicture}`);
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:4"]').first()).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const at = await figureAxes(frame);
        const lasso = toolbarItem(frame, "Lasso");
        const selection = async () => [...(await editorDebug(page)).selection].sort();
        await input.touch([await stableCenter(lasso)]);
        await expect(lasso).toHaveAttribute("aria-pressed", "true");
        await input.penStroke([
          await strokePoint(page, frame.locator('svg [data-source-id="path:4"]').first(), 0.5),
        ]);
        await expect.poll(selection, { message: "A tap did not select the line" }).toEqual(["path:4"]);
        await input.penStroke([at(10, -1)]);
        await expect.poll(selection, { message: "A tap on empty canvas kept the selection" }).toEqual([]);
        await input.penStroke([at(8, 5.5), at(0.5, 5.5), at(0.5, 2.5), at(8, 2.5), at(8, 5.4)]);
        await expect
          .poll(selection, { message: "The Freehand loop did not select both circles" })
          .toEqual(["path:2", "path:3"]);
        const drag = (from: Point, to: Point) =>
          input.penStroke(
            Array.from({ length: 8 }, (_, i) => ({
              x: from.x + ((to.x - from.x) * i) / 7,
              y: from.y + ((to.y - from.y) * i) / 7,
            })),
          );
        const chooseShape = async (shape: "Rectangle" | "Ellipse") => {
          await input.touch([await stableCenter(lasso)]);
          await input.touch([
            await stableCenter(activeToolMenu(frame).getByRole("option", { name: shape, exact: true })),
          ]);
          await expect(activeToolMenu(frame)).toHaveCount(0);
        };
        await chooseShape("Rectangle");
        await input.penStroke([at(10, 10)]);
        await expect.poll(selection, { message: "A tap on empty canvas kept the selection" }).toEqual([]);
        await drag(at(4.5, 2.5), at(7.8, 5.6));
        await expect
          .poll(selection, { message: "The Rectangle drag did not select the right circle" })
          .toEqual(["path:3"]);
        await chooseShape("Ellipse");
        await drag(at(0.4, 2.4), at(3.6, 5.6));
        await expect
          .poll(selection, { message: "The Ellipse drag did not select the left circle" })
          .toEqual(["path:2"]);
        const grip = await strokePoint(page, frame.locator('svg [data-source-id="path:2"]').first(), 0.25);
        const [zero, two] = [at(0, 0), at(2, 0)];
        await drag(grip, { x: grip.x + two.x - zero.x, y: grip.y + two.y - zero.y });
        await expect
          .poll(async () => (await editorDebug(page)).source, {
            message: "A drag on the selection did not move it",
          })
          .toContain(String.raw`\draw (4,4) circle (1);`);
        assert.ok((await editorDebug(page)).source.includes(String.raw`\draw (6,4) circle (1);`));
        assert.deepEqual(await selection(), ["path:2"], "The move changed the selection");
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `draws three strokes, erases one by a sweep, lassoes the other two, moves them, and undoes the move, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const source = async () => (await editorDebug(page)).source;
        const area = await canvasFreeArea(frame);
        const point = (fx: number, fy: number) => ({
          x: area.left + (area.right - area.left) * fx,
          y: area.top + (area.bottom - area.top) * fy,
        });
        await chooseTool(frame, input, "Pen");
        const strokes: string[] = [];
        for (const fx of [0.3, 0.5, 0.7]) {
          const before = await source();
          await input.penStroke(
            Array.from({ length: 12 }, (_, i) => point(fx + Math.sin(i) * 0.004, 0.3 + (i * 0.3) / 11)),
          );
          await expect.poll(source, { message: "A pen stroke changed nothing" }).not.toBe(before);
          const kept = new Set(before.split("\n"));
          const drawn = (await source()).split("\n").filter((line) => !kept.has(line) && line.startsWith("\\draw"));
          assert.equal(drawn.length, 1, "A pen stroke did not add exactly one drawing");
          strokes.push(drawn[0]);
        }
        await chooseTool(frame, input, "Eraser");
        const sweptFrom = await source();
        await input.penStroke(Array.from({ length: 10 }, (_, i) => point(0.2 + (i * 0.2) / 9, 0.45)));
        await expect.poll(source, { message: "The sweep erased nothing" }).not.toBe(sweptFrom);
        const erased = await source();
        assert.ok(!erased.includes(strokes[0]), "The sweep left the first stroke whole");
        assert.ok(
          erased.includes(strokes[1]) && erased.includes(strokes[2]),
          "The sweep changed a stroke it did not cross",
        );
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([point(0.42, 0.22), point(0.8, 0.22), point(0.8, 0.68), point(0.42, 0.68), point(0.42, 0.23)]);
        await expect
          .poll(async () => (await editorDebug(page)).selection.length, {
            message: "The lasso did not select the two strokes",
          })
          .toBe(2);
        const [first] = (await editorDebug(page)).selection;
        const grip = await strokePoint(page, frame.locator(`svg [data-source-id="${first}"]`).first(), 0.5);
        const shift = (area.right - area.left) * 0.08;
        await input.penStroke(
          Array.from({ length: 8 }, (_, i) => ({ x: grip.x + (shift * i) / 7, y: grip.y })),
        );
        await expect.poll(source, { message: "A drag on the selection did not move it" }).not.toBe(erased);
        const moved = await source();
        assert.ok(
          !moved.includes(strokes[1]) && !moved.includes(strokes[2]),
          "The drag did not move both selected strokes",
        );
        await input.touch([await stableCenter(documentHistory("Undo"))]);
        await expect
          .poll(source, { message: "One Undo did not return the strokes to where they were" })
          .toBe(erased);
      },
    );
  }

  story(
    { viewport: { width: 1024, height: 768 } },
    "a pen held still on a point of a selected pen stroke moves that point",
    async function () {
      const frame = editorFrame(page);
      const input = await TabletInput.attach(page);
      await chooseTool(frame, input, "Pen");
      const box = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
      const wave: Point[] = Array.from({ length: 40 }, (_, i) => ({
        x: box.x + 150 + i * 6,
        y: box.y + 250 + 30 * Math.sin(i / 6),
      }));
      const stroke = frame.locator('[data-canvas-viewport="true"] path[data-source-id]');
      await input.penStroke(wave);
      await expect(stroke).toHaveCount(1);
      await chooseTool(frame, input, "Lasso");
      await input.touch([await strokePoint(page, stroke, 0.5)]);
      await expect.poll(async () => (await editorDebug(page)).selection.length).toBe(1);
      const extent = () =>
        stroke.evaluate((path) => {
          const { x, y, width, height } = path.getBoundingClientRect();
          return { x, y, width, height };
        });
      const before = await extent();
      const point = await strokePoint(page, stroke, 0.25);
      await input.penDown(point);
      await new Promise((resolve) => setTimeout(resolve, 900));
      await expect(
        frame.locator('[data-point-target="move"]'),
        "the pen held on a point of the selected stroke did not take hold of that point",
      ).toHaveCount(1);
      for (let i = 1; i <= 12; i++) await input.penMove({ x: point.x, y: point.y + i * 10 });
      await input.penUp({ x: point.x, y: point.y + 120 });
      await expect
        .poll(async () => (await extent()).height - before.height, {
          message: "the pen held on a point and then dragged did not pull that point out of the stroke",
        })
        .toBeGreaterThan(40);
      const after = await extent();
      assert.ok(
        Math.abs(after.x - before.x) < 1 && Math.abs(after.y - before.y) < 1 && Math.abs(after.width - before.width) < 1,
        `the stroke moved or changed width: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`,
      );
      await expect(selectedPoints(frame)).toHaveCount(1);
      await page.locator(".document-bar").getByRole("button", { name: "Undo", exact: true }).click();
      await expect.poll(async () => (await extent()).height).toBe(before.height);
      await input.touch([(await emptyCanvasGesture(frame, [{ x: 0, y: 0 }]))[0]]);
      await input.touch([await strokePoint(page, stroke, 0.5)]);
      await expect(frame.getByRole("button", { name: "Edit Points", exact: true })).toBeVisible();
      const grip = await strokePoint(page, stroke, 0.25);
      await input.penStroke(Array.from({ length: 13 }, (_, i) => ({ x: grip.x, y: grip.y + i * 10 })));
      await expect.poll(async () => (await extent()).y - before.y).toBeGreaterThan(80);
      assert.ok(Math.abs((await extent()).height - before.height) < 1);
    },
  );
});
