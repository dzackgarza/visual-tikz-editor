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
  storyScreenshot,
  TabletInput,
} from "./tablet";
import { chooseShape, documentHistory, page, story, useWorkbench, zoomControl } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  this.timeout(240_000);
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `names the snap target it chooses, object points before alignment before the lattice, at two zooms and on a scaled lattice, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const figure = (options: string) => String.raw`\begin{tikzpicture}${options}
\draw (0,0) -- (10,0);
\draw (0,0) -- (0,10);
\draw (2.3,1.4) -- (5.3,3.4);
\draw (3,5.3) -- (7,5.3);
\draw (5.4,3) -- (5.4,7);
\draw (8.4,7.6) circle (0.9);
\draw (3,9.6) circle (0.6);
\end{tikzpicture}`;
        const load = async (source: string) => {
          await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
          await pasteCode(page, source);
          await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
          await expect.poll(async () => (await editorDebug(page)).source.trim()).toBe(source);
          await editorReady(page);
        };
        await load(figure(""));
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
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
        const lattice = async () => {
          const [[origin, xTen], [, yTen]] = [await ends("path:0"), await ends("path:1")];
          return (x: number, y: number) => ({
            x:
              frameBox.x +
              origin.x +
              ((xTen.x - origin.x) * x) / 10 +
              ((yTen.x - origin.x) * y) / 10,
            y:
              frameBox.y +
              origin.y +
              ((xTen.y - origin.y) * x) / 10 +
              ((yTen.y - origin.y) * y) / 10,
          });
        };
        const target = frame.locator("[data-snap-target]").first();
        const draws = async () => ((await editorDebug(page)).source.match(/\\draw/g) ?? []).length;
        const draw = async (
          start: { x: number; y: number },
          startTarget: string,
          end: { x: number; y: number },
          endTarget: string,
        ) => {
          await chooseShape(frame, input, "Line");
          await input.penHover(start);
          await expect(target).toHaveAttribute("data-snap-target", startTarget);
          await input.penDown(start);
          await input.penMove({ x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 });
          await input.penMove(end);
          await expect(target).toHaveAttribute("data-snap-target", endTarget);
          await input.penUp(end);
          await expect.poll(draws).toBe(8);
          const added = (await editorDebug(page)).source
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line.startsWith("\\draw"))
            .at(-1)!;
          await tap(documentHistory("Undo"));
          await expect.poll(draws).toBe(7);
          return [...added.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
        };
        await fitDiagram(frame, input);
        let at = await lattice();
        assert.deepEqual(
          await draw(at(2.3, 1.4), "Endpoint", at(6, 1), "Lattice"),
          [2.3, 1.4, 6, 1],
          "The line does not start at the endpoint it named",
        );
        await chooseShape(frame, input, "Line");
        await input.penHover(at(2.3, 1.4));
        await expect(target).toHaveAttribute("data-snap-target", "Endpoint");
        await storyScreenshot(page, `snap-target-${tablet.name}`);
        assert.deepEqual(
          await draw(at(8.4, 7.6), "Centre", at(6, 1), "Lattice"),
          [8.4, 7.6, 6, 1],
          "The line does not start at the circle centre it named",
        );
        assert.deepEqual(
          await draw(at(5.4, 5.3), "Intersection", at(6, 1), "Lattice"),
          [5.4, 5.3, 6, 1],
          "The line does not start at the crossing it named",
        );
        assert.deepEqual(
          await draw(at(6, 8.5), "Aligned with top", at(6, 1), "Lattice"),
          [6, 8.5, 6, 1],
          "The line does not start on the alignment guide it named",
        );
        const shy = { x: at(2.3, 1.4).x - 12, y: at(2.3, 1.4).y };
        assert.deepEqual(
          await draw(shy, "Lattice", at(6, 1), "Lattice"),
          [2, 1, 6, 1],
          "A pointer out of reach of the endpoint is still pulled to it",
        );
        await load(figure("[x=2cm,y=2cm]"));
        await fitDiagram(frame, input);
        const zoom = zoomControl(frame);
        const fitZoom = await zoom.innerText();
        await tap(zoom);
        await tap(frame.getByRole("button", { name: "50%", exact: true }));
        await tap(zoom);
        await expect(zoom).toHaveText("50%");
        assert.notEqual(fitZoom, "50%", "The preset zoom is the fit zoom");
        at = await lattice();
        assert.deepEqual(
          await draw(at(2.3, 1.4), "Endpoint", at(6, 1), "Lattice"),
          [2.3, 1.4, 6, 1],
          "On the scaled lattice the line does not start at the endpoint it named",
        );
        const shyScaled = { x: at(2.3, 1.4).x - 12, y: at(2.3, 1.4).y };
        assert.deepEqual(
          await draw(shyScaled, "Lattice", at(6, 1), "Lattice"),
          [2, 1, 6, 1],
          "On the scaled lattice a pointer out of reach of the endpoint is still pulled to it",
        );
      },
    );
  }
});
