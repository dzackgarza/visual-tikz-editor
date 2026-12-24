import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  pasteCode,
  stableCenter,
  TabletInput,
} from "./tablet";
import { chooseTool, documentHistory, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `scales a lasso-selected pair by 2 from a corner of their frame in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const authored = String.raw`\begin{tikzpicture}
\draw (0,0) -- (10,0);
\draw (0,0) -- (0,10);
\draw (2,2) circle (1);
\draw (6,2) circle (1);
\path[use as bounding box] (-10,-10) rectangle (15,15);
\end{tikzpicture}`;
        await pasteCode(page, authored);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:3"]').first()).toBeVisible();
        const input = await TabletInput.attach(page);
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
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([at(8, 3.6), at(0.5, 3.6), at(0.5, 0.5), at(8, 0.5), at(8, 3.5)]);
        await expect
          .poll(async () => [...(await editorDebug(page)).selection].sort())
          .toEqual(["path:2", "path:3"]);
        await chooseTool(frame, input, "Lasso");
        await expect
          .poll(async () => [...(await editorDebug(page)).selection].sort())
          .toEqual(["path:2", "path:3"]);
        const corner = at(7, 3);
        const handles = await frame
          .locator('[data-handle-kind="group-scale"]')
          .evaluateAll((nodes) =>
            nodes.map((node) => {
              const box = node.getBoundingClientRect();
              return {
                role: node.getAttribute("data-resize-role"),
                x: box.x + box.width / 2,
                y: box.y + box.height / 2,
              };
            }),
          );
        const nearest = handles
          .map((entry) => ({ ...entry, x: entry.x + frameBox.x, y: entry.y + frameBox.y }))
          .sort(
            (a, b) =>
              Math.hypot(a.x - corner.x, a.y - corner.y) -
              Math.hypot(b.x - corner.x, b.y - corner.y),
          )[0];
        assert.ok(
          nearest !== undefined && Math.hypot(nearest.x - corner.x, nearest.y - corner.y) < 16,
          `No frame corner handle at (7,3) for the pair: ${JSON.stringify(handles)}`,
        );
        const target = at(13, 5);
        await input.penDown(nearest);
        for (let i = 1; i <= 10; i++) {
          await input.penMove({
            x: nearest.x + ((target.x - nearest.x) * i) / 10,
            y: nearest.y + ((target.y - nearest.y) * i) / 10,
          });
        }
        await input.penUp(target);
        const unit = Math.hypot(at(1, 0).x - at(0, 0).x, at(1, 0).y - at(0, 0).y);
        const circle = async (id: string) =>
          frame
            .locator(`svg [data-source-id="${id}"]`)
            .first()
            .evaluate((path: SVGGraphicsElement, offset) => {
              const box = path.getBBox();
              const m = path.getScreenCTM()!;
              const left = box.x * m.a + box.y * m.c + m.e;
              const right = (box.x + box.width) * m.a + (box.y + box.height) * m.c + m.e;
              const top = box.x * m.b + box.y * m.d + m.f;
              const bottom = (box.x + box.width) * m.b + (box.y + box.height) * m.d + m.f;
              return { x: offset.x + (left + right) / 2, y: offset.y + (top + bottom) / 2, width: Math.abs(right - left) };
            }, { x: frameBox.x, y: frameBox.y });
        for (const [id, x, y] of [
          ["path:2", 3, 3],
          ["path:3", 11, 3],
        ] as const) {
          await expect
            .poll(
              async () => Math.round(((await circle(id)).width / unit) * 10) / 10,
              `${id} is not 4 units across`,
            )
            .toBe(4);
          const centre = await circle(id);
          const expected = at(x, y);
          assert.ok(
            Math.hypot(centre.x - expected.x, centre.y - expected.y) < 4,
            `${id} centre at ${JSON.stringify(centre)}, expected (${x},${y}) at ${JSON.stringify(expected)}: ${(await editorDebug(page)).source}`,
          );
        }
        await input.penStroke([await stableCenter(documentHistory("Undo"))]);
        await expect.poll(async () => (await editorDebug(page)).source).toBe(authored);
        await editorReady(page);
        await expect.poll(async () => [...(await editorDebug(page)).selection].sort()).toEqual(["path:2", "path:3"]);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `rotates a lasso-selected pair a quarter turn about their centre in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
        \draw (0,0) -- (10,0);
        \draw (0,0) -- (0,10);
        \draw (2,2) circle (1);
        \draw (6,2) circle (1);
        \path[use as bounding box] (-10,-10) rectangle (15,15);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:3"]').first()).toBeVisible();
        const input = await TabletInput.attach(page);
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
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([at(8, 3.6), at(0.5, 3.6), at(0.5, 0.5), at(8, 0.5), at(8, 3.5)]);
        await expect
          .poll(async () => [...(await editorDebug(page)).selection].sort())
          .toEqual(["path:2", "path:3"]);
        await chooseTool(frame, input, "Lasso");
        await expect
          .poll(async () => [...(await editorDebug(page)).selection].sort())
          .toEqual(["path:2", "path:3"]);
        const centre = at(4, 2);
        const handles = await frame.getByTestId("canvas-rotate-handle").evaluateAll((nodes) =>
          nodes.map((node) => {
            const box = node.getBoundingClientRect();
            return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          }),
        );
        const start =
          handles.length > 0
            ? { x: handles[0].x + frameBox.x, y: handles[0].y + frameBox.y }
            : at(4, 4.5);
        const radius = Math.hypot(start.x - centre.x, start.y - centre.y);
        const from = Math.atan2(centre.y - start.y, start.x - centre.x);
        const path = Array.from({ length: 12 }, (_, i) => {
          const angle = from + ((Math.PI / 2) * i) / 11;
          return { x: centre.x + radius * Math.cos(angle), y: centre.y - radius * Math.sin(angle) };
        });
        await input.penDown(path[0]);
        for (const point of path.slice(1)) {
          await input.penMove(point);
        }
        await input.penUp(path[path.length - 1]);
        const centreOf = async (id: string) => {
          const box = (await frame.locator(`svg [data-source-id="${id}"]`).first().boundingBox())!;
          return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        };
        const near = (a: { x: number; y: number }, b: { x: number; y: number }) =>
          Math.hypot(a.x - b.x, a.y - b.y) < 6;
        await expect
          .poll(
            async () =>
              near(await centreOf("path:2"), at(4, 0)) && near(await centreOf("path:3"), at(4, 4)),
            { message: "The pair did not turn a quarter about (4,2)" },
          )
          .toBe(true);
      },
    );
  }
});
