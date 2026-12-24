import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  pasteCode,
  strokePoint,
  TabletInput,
} from "./tablet";
import { chooseTool, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `shows a tapped element's source in the code pane, even one opened afterward, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const code = page.getByRole("button", { name: "Code: left sidebar", exact: true });
        await code.click();
        const authored = String.raw`\begin{tikzpicture}
\draw (2,8) -- (12,14);
\draw (8,-6) circle (3cm);
\end{tikzpicture}`;
        await pasteCode(page, authored);
        const frame = editorFrame(page);
        await expect(frame.locator("[data-source-id]")).toHaveCount(2);
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const codeSelection = () =>
          page.locator(".cm-editor").evaluate((editor) => {
            const highlights = [...editor.querySelectorAll(".cm-selectionBackground")].map((node) =>
              node.getBoundingClientRect(),
            );
            return [...editor.querySelectorAll(".cm-line")]
              .filter((line) => {
                const text = document.createRange();
                text.selectNodeContents(line);
                const box = text.getBoundingClientRect();
                return (
                  box.width > 0 &&
                  highlights.some(
                    (mark) =>
                      mark.top < box.bottom &&
                      mark.bottom > box.top &&
                      mark.left <= box.left + 1 &&
                      mark.right >= box.right - 1,
                  )
                );
              })
              .map((line) => line.textContent)
              .join("\n");
          });
        await chooseTool(frame, input, "Lasso");
        await input.touch([
          await strokePoint(page, frame.locator("circle[data-source-id]").first(), 0.5),
        ]);
        await expect
          .poll(codeSelection, { message: "touch tap on the circle" })
          .toBe(String.raw`\draw (8,-6) circle (3cm);`);
        await editorReady(page);
        const linePoint = await strokePoint(page, frame.locator("path[data-source-id]").first(), 0.25);
        const lineId = await frame.locator("path[data-source-id]").first().getAttribute("data-source-id");
        const pick = await page.evaluate(({ point, targetId }) => {
          const iframe = document.querySelector<HTMLIFrameElement>('iframe[title="TikZ visual editor"]')!;
          const box = iframe.getBoundingClientRect();
          const doc = iframe.contentDocument!;
          const center = doc.elementFromPoint(point.x - box.left, point.y - box.top)?.outerHTML.slice(0, 200);
          for (let radius = 0; radius <= 8; radius++) {
            for (let dy = -radius; dy <= radius; dy++) {
              for (let dx = -radius; dx <= radius; dx++) {
                if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
                const element = doc.elementFromPoint(point.x - box.left + dx, point.y - box.top + dy);
                if (element?.getAttribute("data-hit-region-target-id") === targetId) {
                  return { point: { x: point.x + dx, y: point.y + dy }, center };
                }
              }
            }
          }
          return { point: null, center };
        }, { point: linePoint, targetId: lineId });
        assert.ok(pick.point, `Line has no hit region near its stroke: ${pick.center}`);
        await input.penStroke([pick.point, pick.point]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual([lineId]);
        await expect
          .poll(codeSelection, { message: "pen tap on the line" })
          .toBe(String.raw`\draw (2,8) -- (12,14);`);
        assert.equal((await editorDebug(page)).source, authored);
        await code.click();
        await expect(page.locator(".cm-content")).toBeHidden();
        await input.touch([
          await strokePoint(page, frame.locator("circle[data-source-id]").first(), 0.5),
        ]);
        await code.click();
        await expect
          .poll(codeSelection, { message: "circle tapped while the code pane was closed" })
          .toBe(String.raw`\draw (8,-6) circle (3cm);`);
      },
    );
  }
});
