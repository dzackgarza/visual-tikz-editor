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
  strokePoint,
  TabletInput,
} from "./tablet";
import { chooseTool, documentHistory, page, story, toolbarItem, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `carries one session through a recolored shape, a moved point, a bucket fill, a label, the whole history, and a TeX compile in ${tablet.name}`,
      async function () {
        const authored = String.raw`\begin{tikzpicture}
% a comment the editor must keep
\draw (2,2) rectangle (6,5);
\draw (1,1) -- (4,1);
\end{tikzpicture}`;
        await editorReady(page);
        await page
          .getByRole("button", { name: "Code: left sidebar", exact: true })
          .click();
        await pasteCode(page, authored);
        await page
          .getByRole("button", { name: "Code: left sidebar", exact: true })
          .click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) =>
          input.touch([await stableCenter(locator)]);
        const strip = frame.getByRole("toolbar", {
          name: "Selection",
          exact: true,
        });
        const source = async () => (await editorDebug(page)).source;
        const steps: string[] = [authored];
        const last = () => steps[steps.length - 1];
        const step = async (message: string) => {
          await expect.poll(source, { message }).not.toBe(last());
          steps.push(await source());
        };
        await expect.poll(source).toBe(authored);
        await fitDiagram(frame, input);
        const rectangle = frame
          .locator('svg [data-source-id="path:0"]')
          .first();
        const line = frame.locator('svg [data-source-id="path:1"]').first();

        await chooseTool(frame, input, "Lasso");
        await input.penStroke([await strokePoint(page, rectangle, 0.1)]);
        await expect
          .poll(async () => (await editorDebug(page)).selection)
          .toEqual(["path:0"]);
        await tap(toolbarItem(frame, "Colour 3: red"));
        await step("The stroke color is not in the source");
        assert.match(
          last(),
          /\\draw\[[^\]]*\bred\b[^\]]*\] \(2,2\) rectangle \(6,5\);/,
        );

        await input.penStroke([await strokePoint(page, line, 0.5)]);
        await expect
          .poll(async () => (await editorDebug(page)).selection)
          .toEqual(["path:1"]);
        await tap(
          strip.getByRole("button", { name: "Edit Points", exact: true }),
        );
        await expect(
          strip.getByRole("button", { name: "Done", exact: true }),
        ).toBeVisible();
        const handle = (await frame
          .locator(
            'rect[data-handle-kind="move-handle"][data-source-id="path:1"]',
          )
          .first()
          .boundingBox())!;
        const end = {
          x: handle.x + handle.width / 2,
          y: handle.y + handle.height / 2,
        };
        await input.penDown(end);
        for (let i = 1; i <= 15; i++)
          await input.penMove({ x: end.x - i * 8, y: end.y });
        await input.penUp({ x: end.x - 120, y: end.y });
        await step("The moved point is not in the source");
        assert.ok(!last().includes("\\draw (1,1) -- (4,1);"), last());
        assert.match(last(), /\\draw \([^)]*\) -- \([^)]*\);/);
        assert.ok(
          /\(1,1\) -- |-- \(4,1\)/.test(last()),
          `Both ends of the line moved:\n${last()}`,
        );

        const box = (await rectangle.boundingBox())!;
        await tap(strip.getByRole("button", { name: "Done", exact: true }));
        await input.penStroke([(await emptyCanvasGesture(frame))[0]]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual([]);
        await chooseTool(frame, input, "Fill");
        await tap(toolbarItem(frame, "Colour 2: blue!20"));
        await input.penStroke([
          { x: box.x + box.width / 2, y: box.y + box.height / 2 },
        ]);
        await step("The fill is not in the source");
        assert.match(last(), /blue/);

        await chooseTool(frame, input, "Text");
        await expect(toolbarItem(frame, "Text")).toHaveAttribute("aria-pressed", "true");
        await input.penStroke([{ x: box.x + box.width / 2, y: box.y - 40 }]);
        await expect(frame.getByTestId("canvas-text-edit-textarea"), "The label is not in edit").toBeFocused();
        await page.keyboard.type("L");
        await expect.poll(source, { message: "The typed key is not the label" }).toMatch(/\{L\};/);
        await step("The label is not in the source");
        const final = last();
        assert.match(final, /\\node/);
        assert.ok(final.includes("% a comment the editor must keep"), final);
        const finalPicture = await frame
          .locator("svg [data-source-id]")
          .count();

        for (const earlier of steps.slice(0, -1).reverse()) {
          await tap(documentHistory("Undo"));
          await expect
            .poll(source, { message: "Undo did not restore the step before" })
            .toBe(earlier);
        }
        for (const later of steps.slice(1)) {
          await tap(documentHistory("Redo"));
          await expect
            .poll(source, { message: "Redo did not restore the step after" })
            .toBe(later);
        }
        await expect(frame.locator("svg [data-source-id]")).toHaveCount(
          finalPicture,
        );

        await page
          .getByRole("button", { name: "Preview: right sidebar", exact: true })
          .click();
        await expect(page.locator(".tikz-view-status")).toContainText(
          "Up to date",
          { timeout: 40000 },
        );
        assert.ok(
          (await page
            .locator(".tikz-figure-viewer-source")
            .getAttribute("src")) !== null,
        );
        assert.equal(await source(), final);
      },
    );
  }
});
