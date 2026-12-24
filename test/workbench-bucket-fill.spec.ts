import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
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
import { chooseTool, documentHistory, page, story, toolbarItem, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `fills a closed shape with one pen tap of the bucket, as one undo step, in ${tablet.name}`,
      async function () {
        const authored = String.raw`\begin{tikzpicture}
\draw (2,2) rectangle (6,5);
\draw (7,2) -- (9,2);
\end{tikzpicture}`;
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, authored);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        const source = async () => (await editorDebug(page)).source;
        await expect.poll(source).toBe(authored);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Fill");
        await tap(toolbarItem(frame, "Colour 2: blue!20"));
        const box = (await frame.locator('svg [data-source-id="path:0"]').first().boundingBox())!;
        await input.penStroke([{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]);
        const filled = String.raw`\begin{tikzpicture}
\draw[fill=blue!20] (2,2) rectangle (6,5);
\draw (7,2) -- (9,2);
\end{tikzpicture}`;
        await expect.poll(source, { message: "The tap did not fill the rectangle" }).toBe(filled);
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        await input.penHover({ x: viewport.x + viewport.width - 30, y: viewport.y + viewport.height - 30 });
        await chooseTool(frame, input, "Lasso");
        await expect.poll(async () => (await editorDebug(page)).tool).toBe("select");
        assert.equal(await source(), filled, "The fill left the source with the bucket");
        await tap(documentHistory("Undo"));
        await expect.poll(source).toBe(authored);
        await tap(documentHistory("Redo"));
        await expect.poll(source).toBe(filled);
        await tap(documentHistory("Undo"));
        await expect.poll(source).toBe(authored);
        await chooseTool(frame, input, "Fill");
        const inside = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        await input.penHover({ x: inside.x - 6, y: inside.y });
        await input.penHover(inside);
        await expect.poll(source, { message: "The hover did not preview the fill" }).toBe(filled);
        await input.penStroke([inside]);
        await input.penHover({ x: viewport.x + viewport.width - 30, y: viewport.y + viewport.height - 30 });
        await chooseTool(frame, input, "Lasso");
        await expect.poll(async () => (await editorDebug(page)).tool).toBe("select");
        assert.equal(await source(), filled, "The previewed fill left the source with the bucket");
        await tap(documentHistory("Undo"));
        await expect.poll(source).toBe(authored);
      },
    );
  }
});
