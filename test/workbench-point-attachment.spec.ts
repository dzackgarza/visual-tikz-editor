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
  type Point,
  stableCenter,
  storyScreenshot,
  strokePoint,
  TabletInput,
} from "./tablet";
import {
  chooseShape,
  chooseTool,
  documentHistory,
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
      `attaches an arrow end to a node, a label to a line, and a stroke to a point, each named before commit, and moves them with their hosts as one undo step, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const figure = String.raw`\begin{tikzpicture}
\draw (0,0) -- (10,0);
\draw (0,0) -- (0,10);
\node[draw] (A) at (2,6) {A};
\draw (5,3) -- (9,3);
\draw (3.37,8.61) -- (7.23,9.29);
\end{tikzpicture}`;
        const load = async (text: string) => {
          await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
          await pasteCode(page, text);
          await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
          await expect.poll(async () => (await editorDebug(page)).source.trim()).toBe(text);
          await editorReady(page);
        };
        await load(figure);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        await expect(frame.locator('svg [data-source-id="path:4"]').first()).toBeVisible();
        await fitDiagram(frame, input);
        const frameBox = (await page.locator('iframe[title="TikZ visual editor"]').boundingBox())!;
        const ends = async (id: string) =>
          frame
            .locator(`svg [data-source-id="${id}"]`)
            .first()
            .evaluate((path: SVGGeometryElement) => {
              const m = path.getScreenCTM()!;
              return [0, path.getTotalLength()].map((length) => {
                const p = path.getPointAtLength(length);
                return { x: p.x * m.a + p.y * m.c + m.e, y: p.x * m.b + p.y * m.d + m.f };
              });
            });
        const [[origin, xTen], [, yTen]] = [await ends("path:0"), await ends("path:1")];
        const at = (x: number, y: number) => ({
          x:
            frameBox.x + origin.x + ((xTen.x - origin.x) * x) / 10 + ((yTen.x - origin.x) * y) / 10,
          y:
            frameBox.y + origin.y + ((xTen.y - origin.y) * x) / 10 + ((yTen.y - origin.y) * y) / 10,
        });
        const unit = Math.hypot(xTen.x - origin.x, xTen.y - origin.y) / 10;
        const tap = async (locator: Locator) => {
          await input.touch([await stableCenter(locator)]);
        };
        const undo = documentHistory("Undo");
        const source = async () => (await editorDebug(page)).source;
        const sourceIds = async () =>
          frame
            .locator("svg [data-source-id]")
            .evaluateAll((elements) => elements.map((element) => element.getAttribute("data-source-id")!));
        const newSourceId = async (before: string[]) =>
          (await sourceIds()).find((id) => !before.includes(id))!;
        const centerOf = async (id: string) => {
          const box = (await frame.locator(`svg [data-source-id="${id}"]`).first().boundingBox())!;
          return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        };
        const labelId = async () =>
          (await editorDebug(page)).scene!.elements.find(
            (element) => element.pathAttachment?.hostPathSourceId === "path:3",
          )!.sourceRef.sourceId;
        const target = frame.locator("[data-snap-target]");
        const targetLabel = async () => target.first().getAttribute("data-snap-target");
        const onNode = async (point: Point) => {
          const box = (await frame.locator('svg path[data-source-id="path:2"]').first().boundingBox())!;
          const x = point.x + frameBox.x, y = point.y + frameBox.y;
          return x >= box.x - 2 && x <= box.x + box.width + 2 && y >= box.y - 2 && y <= box.y + box.height + 2;
        };
        const drag = async (from: Point, to: Point) => {
          await input.penDown(from);
          for (let step = 1; step <= 10; step++) {
            await input.penMove({
              x: from.x + ((to.x - from.x) * step) / 10,
              y: from.y + ((to.y - from.y) * step) / 10,
            });
          }
          await input.penUp(to);
        };

        await chooseShape(frame, input, "Arrow");
        const nodeCenter = await centerOf("path:2");
        await input.penHover(nodeCenter);
        await expect.poll(targetLabel, { message: "Hovering the node did not name it" }).toBe("A");
        const before = await sourceIds();
        await drag(at(6, 6), nodeCenter);
        await expect
          .poll(source, { message: "The arrow end was not written against the node" })
          .toMatch(/\\draw\[[^\]]*->[^\]]*\]\s*\(6,6\) -- \(A(?:\.[a-z ]+)?\);/);
        await editorReady(page);
        const arrowId = await newSourceId(before);
        await storyScreenshot(page, `attached-arrow-${tablet.name}`);

        await chooseTool(frame, input, "Text");
        await expect(toolbarItem(frame, "Text")).toHaveAttribute("aria-pressed", "true");
        await input.penHover(at(7, 3));
        await expect.poll(targetLabel, { message: "Hovering the line did not name it" }).toBe("On line");
        await input.penStroke([at(7, 3)]);
        await expect(frame.getByTestId("canvas-text-edit-textarea"), "The label is not in edit").toBeFocused();
        await page.keyboard.type("m");
        await expect
          .poll(source, { message: "The label was not attached to the line" })
          .toMatch(/\\draw \(5,3\) -- \(9,3\) node\[midway[^\]]*\] \{m\};/);
        await editorReady(page);
        await expect.poll(labelId, { message: "The label is not a path-attached node" }).toMatch(/./);
        const label = await labelId();
        await expect(frame.locator(`svg [data-source-id="${label}"]`).first()).toBeVisible();
        await storyScreenshot(page, `attached-label-${tablet.name}`);

        await chooseTool(frame, input, "Pen");
        const host = frame.locator('svg [data-source-id="path:4"]').first();
        const start = await strokePoint(page, host, 0);
        await input.penHover(start);
        await expect(frame.locator('[data-point-target="attach"]')).toBeVisible();
        const beforeStroke = await sourceIds();
        await input.penStroke(
          Array.from({ length: 12 }, (_, i) => ({
            x: start.x + i * 6,
            y: start.y - i * 5 + Math.sin(i) * 3,
          })),
        );
        await expect
          .poll(source, { message: "The host point was not named" })
          .toMatch(/\\draw \(3\.37,8\.61\) coordinate \(p1\) -- \(7\.23,9\.29\);/);
        assert.match(await source(), /\\draw(?:\[[^\]]*\])?\s*\(p1\)/, "The stroke does not start at the named point");
        await page.keyboard.press("Escape");
        await editorReady(page);
        const strokeId = await newSourceId(beforeStroke);
        const attached = await source();

        await chooseTool(frame, input, "Lasso");
        const arrowEndBefore = (await ends(arrowId))[1];
        const grip = await strokePoint(page, frame.locator('svg path[data-source-id="path:2"]').first(), 0.5);
        const lift = { x: at(2, 8).x - at(2, 6).x, y: at(2, 8).y - at(2, 6).y };
        await drag(grip, { x: grip.x + lift.x, y: grip.y + lift.y });
        await expect.poll(source, { message: "The node did not move" }).toMatch(/\\node\[draw\] \(A\) at \(2,8\) \{A\};/);
        await editorReady(page);
        const arrowEndAfter = (await ends(arrowId))[1];
        assert.ok(
          (await onNode(arrowEndAfter)) && arrowEndAfter.y < arrowEndBefore.y - unit,
          `The arrow end did not follow the node: ${JSON.stringify({ arrowEndBefore, arrowEndAfter, unit })}`,
        );
        assert.match(await source(), /\(6,6\) -- \(A(?:\.[a-z ]+)?\);/, "Moving the node rewrote the arrow");
        await tap(undo);
        await expect.poll(source, { message: "One undo did not restore the node move" }).toBe(attached);
        await editorReady(page);

        await input.touch([at(9, 8)]);
        const labelBefore = await centerOf(label);
        await drag(at(6, 3), at(6, 2));
        await expect.poll(source, { message: "The line did not move" }).toMatch(/\\draw \(5,2\) -- \(9,2\) node\[/);
        await editorReady(page);
        const labelAfter = await centerOf(label);
        assert.ok(
          Math.abs(labelAfter.y - (labelBefore.y + unit)) < 3 && Math.abs(labelAfter.x - labelBefore.x) < 3,
          `The label did not follow the line: ${JSON.stringify({ labelBefore, labelAfter, unit })}`,
        );
        await tap(undo);
        await expect.poll(source, { message: "One undo did not restore the line move" }).toBe(attached);
        await editorReady(page);

        await chooseTool(frame, input, "Pen");
        const clear = (await emptyCanvasGesture(frame, [{ x: 0, y: 0 }]))[0];
        const point = await strokePoint(page, host, 0);
        await input.fingerDown(clear);
        await drag(point, { x: point.x - 30, y: point.y + 30 });
        await input.fingerUp();
        await expect
          .poll(source, { message: "The held finger did not make the pen move the point" })
          .not.toContain("(3.37,8.61)");
        await editorReady(page);
        assert.match(await source(), /coordinate \(p1\) -- \(7\.23,9\.29\);/, "Moving the point lost its name");
        const hostStart = (await ends("path:4"))[0];
        const strokeStart = (await ends(strokeId))[0];
        assert.ok(
          Math.hypot(hostStart.x - strokeStart.x, hostStart.y - strokeStart.y) < 1.5,
          `The stroke did not follow the point: ${JSON.stringify({ hostStart, strokeStart })}`,
        );
        await tap(undo);
        await expect.poll(source, { message: "One undo did not restore the point move" }).toBe(attached);

        await load(attached);
        await fitDiagram(frame, input);
        const arrowEnd = (await ends(arrowId))[1];
        assert.ok(await onNode(arrowEnd), `After reopening, the arrow end is not at the node: ${JSON.stringify({ arrowEnd })}`);
        const [lineStart, lineEnd] = await ends("path:3");
        const lineMiddle = { x: (lineStart.x + lineEnd.x) / 2 + frameBox.x, y: (lineStart.y + lineEnd.y) / 2 + frameBox.y };
        const reopenedLabel = await centerOf(label);
        assert.ok(
          Math.hypot(reopenedLabel.x - lineMiddle.x, reopenedLabel.y - lineMiddle.y) < Math.hypot(lineEnd.x - lineStart.x, lineEnd.y - lineStart.y) / 4,
          `After reopening, the label is not on the line: ${JSON.stringify({ reopenedLabel, lineMiddle })}`,
        );
      },
    );
  }
});
