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
import { activeToolMenu, documentHistory, page, story, toolbarItem, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `with Whole stroke the eraser removes the entire stroke it touches, and with Partial it keeps the parts outside the sweep, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const authored = String.raw`\begin{tikzpicture}
\draw (-4,-4) -- (-4,4);
\draw (4,-4) -- (4,4);
\end{tikzpicture}`;
        await pasteCode(page, authored);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        await expect(frame.locator("[data-source-id]")).toHaveCount(2);
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const eraser = toolbarItem(frame, "Eraser");
        const menu = activeToolMenu(frame);
        await input.touch([await stableCenter(eraser)]);
        await input.touch([await stableCenter(eraser)]);
        await expect(menu).toBeVisible();
        await input.touch([await stableCenter(menu.getByRole("option", { name: "Whole stroke", exact: true }))]);
        await input.touch([await stableCenter(eraser)]);
        await expect(menu).toHaveCount(0);

        const strokes = async () =>
          (await frame.locator("[data-source-id]").evaluateAll((nodes) =>
            nodes.map((node) => {
              const box = node.getBoundingClientRect();
              return { x: box.x + box.width / 2, top: box.y, bottom: box.y + box.height };
            }),
          )).sort((a, b) => a.x - b.x);
        const sweepAcrossMiddle = async (x: number, top: number, bottom: number) => {
          const frameBox = (await page.locator('iframe[title="TikZ visual editor"]').boundingBox())!;
          const mid = frameBox.y + (top + bottom) / 2;
          await input.penStroke(Array.from({ length: 9 }, (_, i) => ({ x: frameBox.x + x, y: mid - 20 + i * 5 })));
        };

        const [left, right] = await strokes();
        await sweepAcrossMiddle(left.x, left.top, left.bottom);
        await expect
          .poll(async () => (await editorDebug(page)).source, {
            message: "Whole stroke mode did not remove the entire touched stroke",
          })
          .not.toContain("(-4,-4) -- (-4,4)");
        await expect.poll(async () => (await editorDebug(page)).source).toContain(String.raw`\draw (4,-4) -- (4,4);`);

        await input.touch([await stableCenter(documentHistory("Undo"))]);
        await expect.poll(async () => (await editorDebug(page)).source).toBe(authored);

        await input.touch([await stableCenter(eraser)]);
        await expect(menu).toBeVisible();
        await input.touch([await stableCenter(menu.getByRole("option", { name: "Partial", exact: true }))]);
        await input.touch([await stableCenter(eraser)]);
        await expect(menu).toHaveCount(0);

        const [leftAgain] = await strokes();
        await sweepAcrossMiddle(leftAgain.x, leftAgain.top, leftAgain.bottom);
        const statements = async () =>
          Array.from((await editorDebug(page)).source.matchAll(/^[ \t]*\\draw.*$/gm), (match) => match[0].trim());
        await expect
          .poll(async () => (await statements()).length, {
            message: "Partial mode did not keep the parts outside the sweep",
          })
          .toBe(3);
        const leftPieces = (await statements()).filter((text) => text.includes("(-4,"));
        assert.equal(leftPieces.length, 2, `The partially erased stroke is not two pieces: ${leftPieces.join(" ")}`);
        assert.ok((await statements()).includes(String.raw`\draw (4,-4) -- (4,4);`), "Partial mode erased an untouched stroke");
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `erases only the swept part of each stroke a pen sweep crosses, as one undo step, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const authored = String.raw`\begin{tikzpicture}
\draw (-6,-4) -- (-6,4);
\draw (-2,-4) -- (-2,4);
\draw (2,-4) .. controls (4,-4) and (0,4) .. (2,4);
\draw (6,-4) -- (6,4);
\end{tikzpicture}`;
        await pasteCode(page, authored);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        await expect(frame.locator("[data-source-id]")).toHaveCount(4);
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        await input.touch([
          await stableCenter(frame.getByRole("button", { name: "Eraser", exact: true })),
        ]);
        const strokes = await frame.locator("[data-source-id]").evaluateAll((nodes) =>
          nodes.map((node) => {
            const box = node.getBoundingClientRect();
            return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          }),
        );
        const [left, , curve, right] = [...strokes].sort((a, b) => a.x - b.x);
        const frameBox = (await page.locator('iframe[title="TikZ visual editor"]').boundingBox())!;
        const y = frameBox.y + left.y;
        const from = frameBox.x + left.x - 20,
          to = frameBox.x + (curve.x + right.x) / 2;
        await input.penStroke(
          Array.from({ length: 16 }, (_, i) => ({ x: from + (i * (to - from)) / 15, y })),
        );
        const statements = async () =>
          Array.from((await editorDebug(page)).source.matchAll(/\\draw(?:\{[^}]*\}|[^;{])*;/g), (match) => match[0]);
        await expect
          .poll(async () => (await statements()).length, {
            message: "The sweep did not leave two pieces of each stroke it crossed",
          })
          .toBe(7);
        const points = (statement: string) =>
          [...statement.matchAll(/\((-?[\d.]+),\s*(-?[\d.]+)\)/g)].map((match) => ({
            x: Number(match[1]),
            y: Number(match[2]),
          }));
        const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
        const drawn = await statements();
        for (const x of [-6, -2]) {
          const pieces = drawn
            .filter(
              (text) =>
                !text.includes("controls") && points(text).every((point) => near(point.x, x)),
            )
            .map((text) =>
              points(text)
                .map((point) => point.y)
                .sort((a, b) => a - b),
            );
          assert.equal(
            pieces.length,
            2,
            `The line at x = ${x} is not two pieces: ${drawn.join(" ")}`,
          );
          const [lower, upper] = pieces.sort((a, b) => a[0] - b[0]);
          assert.ok(
            near(lower[0], -4) && lower[1] < 0 && lower[1] > -1,
            `The lower piece of x = ${x} is ${lower}`,
          );
          assert.ok(
            near(upper[1], 4) && upper[0] > 0 && upper[0] < 1,
            `The upper piece of x = ${x} is ${upper}`,
          );
        }
        const curvePieces = drawn.filter((text) => text.includes("controls")).map(points);
        assert.equal(curvePieces.length, 2, `The curve is not two pieces: ${drawn.join(" ")}`);
        const [first, second] = curvePieces.sort((a, b) => a[0].y - b[0].y);
        assert.ok(
          near(first[0].x, 2) &&
            near(first[0].y, -4) &&
            first.at(-1)!.y < 0 &&
            first.at(-1)!.y > -1,
          `The first curve piece is ${JSON.stringify(first)}`,
        );
        assert.ok(
          near(second.at(-1)!.x, 2) &&
            near(second.at(-1)!.y, 4) &&
            second[0].y > 0 &&
            second[0].y < 1,
          `The second curve piece is ${JSON.stringify(second)}`,
        );
        assert.ok(
          drawn.includes(String.raw`\draw (6,-4) -- (6,4);`),
          "The sweep changed the stroke it did not cross",
        );
        await input.touch([
          await stableCenter(
            documentHistory("Undo"),
          ),
        ]);
        await expect.poll(async () => (await editorDebug(page)).source).toBe(authored);
      },
    );
  }
});
