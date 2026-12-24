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
import {
  activeToolMenu,
  chooseShape,
  chooseTool,
  page,
  setSnapRule,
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
      `each construction on lattice points emits its TikZ and shows no sentence at any stage, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
        \draw (0,0) -- (10,0);
        \draw (0,0) -- (0,10);
        \path[use as bounding box] (-10,-10) rectangle (15,15);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:1"]').first()).toBeAttached();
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
        const source = async () => (await editorDebug(page)).source;
        const sentences = () =>
          frame.locator("body").evaluate((body) =>
            (body as HTMLElement).innerText
              .split("\n")
              .map((line) => line.trim())
              .filter((line) => line.length > 30 || /[.!?]$/.test(line)),
          );
        const shapes = toolbarItem(frame, "Shapes");
        const menu = activeToolMenu(frame);
        await setSnapRule(frame, input, "Lattice", true);

        await chooseTool(frame, input, "Shapes");
        await input.touch([await stableCenter(shapes)]);
        await expect(menu).toBeVisible();
        const families = await menu.getByRole("group").evaluateAll((groups) =>
          groups.map((group) => ({
            family: group.getAttribute("aria-label"),
            choices: [...group.querySelectorAll<HTMLElement>('[role="option"]')].map((choice) => ({
              name: choice.innerText.split("\n").at(-1),
              drawn: choice.querySelector("svg") !== null || choice.innerText.split("\n").length > 1,
            })),
          })),
        );
        const drawn = (...names: string[]) => names.map((name) => ({ name, drawn: true }));
        assert.deepEqual(families, [
          { family: "Lines and arrows", choices: drawn("Point", "Line", "Arrow", "Path") },
          { family: "Curves", choices: drawn("Curve") },
          { family: "Circles and arcs", choices: drawn("Circle", "Circle on a diameter", "Circle through three points", "Arc", "Arc through three points") },
          { family: "Shapes", choices: drawn("Rectangle", "Ellipse", "Node shape") },
          { family: "Diagrams", choices: drawn("Grid", "Matrix", "Image") },
        ]);
        assert.deepEqual(await sentences(), [], "The Shapes menu shows a sentence");
        await input.touch([await stableCenter(shapes)]);
        await expect(menu).toHaveCount(0);

        const constructions: [string, "tap" | "drag", string][] = [
          ["Point", "tap", String.raw`\fill (3,3) circle (0.04cm);`],
          ["Line", "drag", String.raw`\draw (2,2) -- (5,4);`],
          ["Arrow", "drag", String.raw`\draw[->] (2,2) -- (5,4);`],
          ["Circle", "drag", String.raw`\draw (2,2) circle ({sqrt(13)*1cm});`],
          ["Rectangle", "drag", String.raw`\draw (2,2) rectangle (5,4);`],
          ["Ellipse", "drag", String.raw`\draw (3.5,3) ellipse [x radius=1.5cm, y radius=1cm];`],
          ["Grid", "drag", String.raw`\draw (2,2) grid (5,4);`],
        ];
        for (const [name, gesture, statement] of constructions) {
          await chooseShape(frame, input, name);
          const before = await source();
          if (gesture === "tap") {
            await input.penStroke([at(3, 3)]);
          } else {
            const from = at(2, 2), to = at(5, 4);
            await input.penDown(from);
            for (let step = 1; step <= 6; step += 1) {
              await input.penMove({ x: from.x + ((to.x - from.x) * step) / 6, y: from.y + ((to.y - from.y) * step) / 6 });
              if (step === 3) {
                assert.deepEqual(await sentences(), [], `${name} shows a sentence during its gesture`);
              }
            }
            await input.penUp(to);
          }
          await expect.poll(source, { message: `${name} wrote nothing` }).not.toBe(before);
          const added = (await source()).split("\n").filter((line) => !before.split("\n").includes(line)).map((line) => line.trim());
          assert.deepEqual(added, [statement], name);
          assert.deepEqual(await sentences(), [], `${name} shows a sentence after its gesture`);
          await page.getByRole("button", { name: "Undo", exact: true }).click();
          await expect.poll(source, { message: `One Undo did not remove the ${name}` }).toBe(before);
          await editorReady(page);
        }

        const text = toolbarItem(frame, "Text");
        await chooseTool(frame, input, "Text");
        await input.touch([await stableCenter(text)]);
        await expect(menu).toBeVisible();
        assert.deepEqual(
          await menu.getByRole("option").evaluateAll((choices) => choices.map((choice) => (choice as HTMLElement).innerText.split("\n").at(-1))),
          ["Text", "Equation"],
        );
        await input.touch([await stableCenter(menu.getByRole("option", { name: "Equation", exact: true }))]);
        await expect(frame.getByTestId("equation-modal"), "Equation did not open the equation editor").toBeVisible();
      },
    );
  }
});
