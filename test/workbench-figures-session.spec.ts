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
  settledCenter,
  stableCenter,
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
  this.timeout(240_000);
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `carries one two-figure document through edits in each figure, the whole history, and a TeX compile in ${tablet.name}`,
      async function () {
        const firstAuthored = String.raw`\begin{tikzpicture}
% the first figure
\draw (1,1) -- (4,1);
\end{tikzpicture}`;
        const secondAuthored = String.raw`\begin{tikzpicture}
% the second figure
\draw (2,2) rectangle (6,5);
\end{tikzpicture}`;
        const authored = `${firstAuthored}\n\n${secondAuthored}`;
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, authored);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        const strip = frame.getByRole("toolbar", { name: "Selection", exact: true });
        const source = async () => (await editorDebug(page)).source;
        const steps: string[] = [authored];
        const last = () => steps[steps.length - 1];
        const step = async (message: string) => {
          await expect.poll(source, { message }).not.toBe(last());
          steps.push(await source());
        };
        const figures = (text: string) => {
          const cut = text.indexOf("\\end{tikzpicture}") + "\\end{tikzpicture}".length;
          return [text.slice(0, cut), text.slice(cut)];
        };
        await expect.poll(source).toBe(authored);

        await tap(frame.getByRole("button", { name: "Figure 1", exact: true }));
        await fitDiagram(frame, input);
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        await chooseShape(frame, input, "Line");
        const lineY = viewport.y + viewport.height * 0.25;
        const lineFrom = viewport.x + viewport.width * 0.2;
        await input.penStroke([
          { x: lineFrom, y: lineY },
          { x: lineFrom + 160, y: lineY },
        ]);
        await step("The constructed line is not in the source");
        assert.equal(figures(last())[1], `\n\n${secondAuthored}`, last());
        assert.equal((figures(last())[0].match(/\\draw[^;]*--[^;]*;/g) ?? []).length, 2, last());
        const firstWithLine = figures(last())[0];

        await tap(frame.getByRole("button", { name: "Figure 2", exact: true }));
        await fitDiagram(frame, input);
        const rectangle = frame.locator("svg [data-source-id]").first();
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([await strokePoint(page, rectangle, 0.1)]);
        await expect.poll(async () => (await editorDebug(page)).selection.length).toBe(1);
        await tap(toolbarItem(frame, "Colour 3: red"));
        await step("The stroke color is not in the source");
        await input.penStroke([(await emptyCanvasGesture(frame))[0]]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual([]);
        await chooseTool(frame, input, "Fill");
        await tap(toolbarItem(frame, "Colour 2: blue!20"));
        await input.penStroke([await settledCenter(rectangle)]);
        await step("The fill is not in the source");
        assert.equal(figures(last())[0], firstWithLine, last());
        assert.match(figures(last())[1], /\\draw\[red, fill=blue!20\] \(2,2\) rectangle \(6,5\);/);
        const secondEdited = figures(last())[1];

        await tap(frame.getByRole("button", { name: "Figure 1", exact: true }));
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        await input.penStroke([await strokePoint(page, frame.locator('svg [data-source-id="path:0"]').first(), 0.1)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);
        await tap(strip.getByRole("button", { name: "More", exact: true }));
        await tap(frame.getByRole("menu").first().getByRole("menuitem", { name: "Delete", exact: true }));
        await step("The deleted line is still in the source");
        const final = last();
        assert.ok(!figures(final)[0].includes("\\draw (1,1) -- (4,1);"), final);
        assert.ok(figures(final)[0].includes("% the first figure"), final);
        assert.equal(figures(final)[1], secondEdited, final);

        for (const earlier of steps.slice(0, -1).reverse()) {
          await tap(documentHistory("Undo"));
          await expect.poll(source, { message: "Undo did not restore the step before" }).toBe(earlier);
        }
        for (const later of steps.slice(1)) {
          await tap(documentHistory("Redo"));
          await expect.poll(source, { message: "Redo did not restore the step after" }).toBe(later);
        }

        await page.getByRole("button", { name: "Preview: right sidebar", exact: true }).click();
        await expect(page.locator(".tikz-view-status")).toContainText("Up to date", { timeout: 40000 });
        assert.ok((await page.locator(".tikz-figure-viewer-source").first().getAttribute("src")) !== null);
        assert.equal(await source(), final);
      },
    );
  }
});
