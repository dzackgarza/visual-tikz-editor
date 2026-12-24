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
  storyScreenshot,
  TabletInput,
} from "./tablet";
import {
  activeToolMenu,
  author,
  chooseShape,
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
      `Undo during a construction takes back its last point and leaves the document, in ${tablet.name}`,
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
        const draws = async () =>
          (await source())
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line.startsWith("\\draw"));
        const angle = (raw: string) => {
          const pair = /atan2\(([-\d.]+),([-\d.]+)\)([+-]\d+)?/.exec(raw);
          return pair
            ? (Math.atan2(Number(pair[1]), Number(pair[2])) * 180) / Math.PI + (pair[3] === undefined ? 0 : Number(pair[3]))
            : Number(raw.replace(/[{}]/g, ""));
        };
        const sweep = (arc: string) =>
          angle(/end angle=(\{[^}]*\}|[-\d.]+)/.exec(arc)![1]) -
          angle(/start angle=(\{[^}]*\}|[-\d.]+)/.exec(arc)![1]);
        const undo = page.getByRole("button", { name: "Undo", exact: true });

        await chooseShape(frame, input, "Circle on a diameter");
        await input.penStroke([at(-6, -2)]);
        await input.penStroke([at(-2, -2)]);
        await expect.poll(async () => (await draws()).length, { message: "The circle is not in the source" }).toBe(3);
        const withCircle = await source();

        await chooseShape(frame, input, "Arc through three points");
        await input.penStroke([at(6, 0)]);
        await input.penStroke([at(8, 2)]);
        await expect(undo, "Undo is disabled during a construction").toBeEnabled();
        await undo.click();
        await page.waitForTimeout(300);
        assert.equal(await source(), withCircle, "Undo during the construction changed the source");
        await input.penStroke([at(8, -2)]);
        assert.equal(await source(), withCircle, "The tap after Undo was not taken as the second point");
        await input.penStroke([at(10, 0)]);
        await expect.poll(async () => (await draws()).length, { message: "The arc is not in the source" }).toBe(4);
        const arc = (await draws())[3];
        assert.match(arc, /\(6,0\) arc\[/, arc);
        assert.ok(
          Math.abs(sweep(arc) - 180) < 1e-6,
          `The arc sweeps ${sweep(arc)} degrees, not 180 through (8,-2): ${arc}`,
        );
        const withArc = await source();

        await input.penStroke([at(2, 6)]);
        await input.penStroke([at(4, 8)]);
        await undo.click();
        await undo.click();
        await page.waitForTimeout(300);
        assert.equal(await source(), withArc, "Two Undos during the construction changed the source");
        await undo.click();
        await expect.poll(source, { message: "Undo after the construction ended did not take back the arc" }).toBe(withCircle);
        await editorReady(page);
        await input.penStroke([at(6, 0)]);
        await input.penStroke([at(8, 2)]);
        await input.penStroke([at(10, 0)]);
        await expect.poll(async () => (await draws()).length, { message: "The arc after the ended construction is not in the source" }).toBe(4);
        const fresh = (await draws())[3];
        assert.match(fresh, /\(6,0\) arc\[/, fresh);
        assert.ok(Math.abs(sweep(fresh) + 180) < 1e-6, `The arc sweeps ${sweep(fresh)} degrees, not -180: ${fresh}`);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `the Shapes Active Tool Menu takes a circle or an arc by numbers for the chosen construction, in ${tablet.name}`,
      async function () {
        await author(String.raw`\begin{tikzpicture}
\end{tikzpicture}`);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const shapes = toolbarItem(frame, "Shapes");
        const menu = activeToolMenu(frame);
        await input.touch([await stableCenter(shapes)]);
        const choose = async (construction: string) => {
          await input.touch([await stableCenter(shapes)]);
          await expect(menu).toBeVisible();
          await input.touch([await stableCenter(menu.getByRole("option", { name: construction, exact: true }))]);
          await expect(menu).toHaveCount(0);
          await input.touch([await stableCenter(shapes)]);
          await expect(menu).toBeVisible();
        };
        const enter = async (values: Record<string, string>, insert: string) => {
          for (const [label, value] of Object.entries(values)) {
            await menu.getByRole("textbox", { name: label, exact: true }).fill(value);
          }
          await input.touch([await stableCenter(menu.getByRole("button", { name: insert, exact: true }))]);
        };
        const fields = () => menu.getByRole("textbox").evaluateAll((boxes) => boxes.map((box) => box.getAttribute("aria-label")));
        const source = async () => (await editorDebug(page)).source;

        await choose("Circle");
        assert.deepEqual(await fields(), ["Centre X", "Centre Y", "Radius"]);
        await enter({ "Centre X": "1", "Centre Y": "2", Radius: "2" }, "Insert circle");
        await expect
          .poll(source, { message: "The circle entered by centre and radius is not in the source" })
          .toMatch(/\\draw \(1,2\) circle \(2(cm)?\);/);

        await choose("Arc");
        assert.deepEqual(await fields(), ["Centre X", "Centre Y", "Radius", "Start angle (°)", "End angle (°)"]);
        await storyScreenshot(page, `shapes-numeric-arc-${tablet.name}`);
        await enter({ "Centre X": "0", "Centre Y": "0", Radius: "2", "Start angle (°)": "0", "End angle (°)": "90" }, "Insert arc");
        await expect
          .poll(source, { message: "The arc entered by centre, radius, and angles is not in the source" })
          .toMatch(/\\draw \(2,0\) arc\[start angle=\{?0\}?, end angle=\{?90\}?, radius=\{?2(cm)?\}?\];/);

        await choose("Arc through three points");
        assert.deepEqual(await fields(), ["Point 1 X", "Point 1 Y", "Point 2 X", "Point 2 Y", "Point 3 X", "Point 3 Y"]);
        await enter(
          { "Point 1 X": "2", "Point 1 Y": "0", "Point 2 X": "0", "Point 2 Y": "2", "Point 3 X": "-2", "Point 3 Y": "0" },
          "Insert arc",
        );
        await expect
          .poll(source, { message: "The arc entered by three points is not in the source" })
          .toMatch(/\\draw \(2,0\) arc\[start angle=\{?0\}?, end angle=\{?180\}?, radius=\{?2(cm)?\}?\];/);
      },
    );
  }
});
