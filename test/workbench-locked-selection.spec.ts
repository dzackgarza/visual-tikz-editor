import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  fitDiagram,
  stableCenter,
  strokePoint,
  TabletInput,
} from "./tablet";
import { author, canvasSettled, chooseTool, figureAxes, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `a locked selection survives a tap that misses; Edit Points dims and locks the rest, in ${tablet.name}`,
      async function () {
        await author(String.raw`\begin{tikzpicture}
\draw (0,0) -- (10,0);
\draw (0,0) -- (0,10);
\draw (1,6) .. controls (2,8) and (4,8) .. (5,6) -- (7,7);
\draw (2,2) rectangle (5,4);
\path[use as bounding box] (-2,-2) rectangle (12,12);
\end{tikzpicture}`);
        const frame = editorFrame(page);
        const curve = frame.locator('svg [data-source-id="path:2"]').first();
        const rectangle = frame.locator('svg [data-source-id="path:3"]').first();
        await expect(rectangle).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const at = await figureAxes(frame);
        await chooseTool(frame, input, "Lasso");
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        const source = async () => (await editorDebug(page)).source;
        const selection = async () => [...(await editorDebug(page)).selection].sort();
        const menu = frame.getByRole("toolbar", { name: "Selection", exact: true });

        await input.penStroke([await strokePoint(page, rectangle, 0.1)]);
        await expect.poll(selection).toEqual(["path:3"]);
        const lock = menu.getByRole("button", { name: "Lock", exact: true });
        await tap(lock);
        await expect(lock).toHaveAttribute("aria-pressed", "true");
        await input.penStroke([at(10, 10)]);
        await canvasSettled(frame);
        assert.deepEqual(await selection(), ["path:3"], "A tap that missed cleared the locked selection");
        await tap(lock);
        await expect(lock).toHaveAttribute("aria-pressed", "false");
        await input.penStroke([at(10, 10)]);
        await expect.poll(selection, { message: "A tap that missed kept the unlocked selection" }).toEqual([]);

        await input.penStroke([await strokePoint(page, curve, 0.3)]);
        await expect.poll(selection).toEqual(["path:2"]);
        await tap(menu.getByRole("button", { name: "Edit Points", exact: true }));
        await expect(menu.getByRole("button", { name: "Done", exact: true })).toBeVisible();
        const paintedOpacity = (element: Locator) =>
          element.evaluate((node) => {
            let opacity = 1;
            for (let at: Element | null = node; at !== null; at = at.parentElement) {
              opacity *= Number(getComputedStyle(at).opacity);
            }
            return opacity;
          });
        await expect
          .poll(() => paintedOpacity(rectangle), { message: "Edit Points did not dim the rest of the figure" })
          .toBeLessThan(0.75);
        assert.equal(await paintedOpacity(curve), 1, "Edit Points dimmed the curve it edits");
        const written = await source();
        const grip = await strokePoint(page, rectangle, 0.1);
        await input.penStroke(Array.from({ length: 8 }, (_, i) => ({ x: grip.x + i * 10, y: grip.y })));
        await canvasSettled(frame);
        assert.equal(await source(), written, "A drag in Edit Points moved the dimmed rectangle");
        await input.penStroke([grip]);
        await canvasSettled(frame);
        assert.deepEqual(await selection(), ["path:2"], "A tap in Edit Points selected the dimmed rectangle");
        assert.equal(
          await frame.locator('[data-hover-highlight="path:3"]').count(),
          0,
          "The pen over the dimmed rectangle marks it as if it could take it",
        );
      },
    );
  }
});
