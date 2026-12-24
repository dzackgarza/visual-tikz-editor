import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  pasteCode,
  TabletInput,
} from "./tablet";
import { chooseShape, page, setSnapRule, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `snaps a free arc's end to the nearby common angle by pen in ${tablet.name}`,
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
        await setSnapRule(frame, input, "Lattice", false);
        await chooseShape(frame, input, "Arc");
        assert.equal((await editorDebug(page)).tool, "addArc");
        for (const point of [at(0, 0), at(6, 0), at(-5.955, 0.731)]) {
          await input.penStroke([point]);
        }
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/arc/);
        const arc = (await editorDebug(page)).source
          .split("\n")
          .find((line) => line.includes("arc"))!;
        const angle = (raw: string) => {
          const pair = /atan2\(([-\d.]+),([-\d.]+)\)([+-]\d+)?/.exec(raw);
          return pair
            ? (Math.atan2(Number(pair[1]), Number(pair[2])) * 180) / Math.PI + Number(pair[3] ?? 0)
            : Number(raw.replace(/[{}]/g, ""));
        };
        const end = angle(/end angle=(\{[^}]*\}|[-\d.]+)/.exec(arc)![1]);
        assert.ok(
          Math.abs(end - 180) < 1e-6,
          `The free arc ends at ${end} degrees, not 180: ${arc}`,
        );
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `sweeps an arc the way the pen went round, past a half circle, in ${tablet.name}`,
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
        await chooseShape(frame, input, "Arc");
        await input.penStroke([at(0, 0)]);
        await input.penStroke([at(3, 0)]);
        for (let degrees = 10; degrees <= 260; degrees += 10) {
          const radians = (degrees * Math.PI) / 180;
          await input.penHover(at(3 * Math.cos(radians), 3 * Math.sin(radians)));
        }
        await input.penStroke([at(0, -3)]);
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/arc/);
        const arc = (await editorDebug(page)).source
          .split("\n")
          .find((line) => line.includes("arc"))!;
        const angle = (raw: string) => {
          const pair = /atan2\(([-\d.]+),([-\d.]+)\)([+-]\d+)?/.exec(raw);
          return pair
            ? (Math.atan2(Number(pair[1]), Number(pair[2])) * 180) / Math.PI + Number(pair[3] ?? 0)
            : Number(raw.replace(/[{}]/g, ""));
        };
        const start = angle(/start angle=(\{[^}]*\}|[-\d.]+)/.exec(arc)![1]);
        const end = angle(/end angle=(\{[^}]*\}|[-\d.]+)/.exec(arc)![1]);
        assert.ok(
          Math.abs(end - start - 270) < 1e-6,
          `The arc sweeps ${end - start} degrees, not 270 counterclockwise: ${arc}`,
        );
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `builds circles on a diameter and through three points, and an arc through three points, by pen in ${tablet.name}`,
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
        const construct = async (choice: string, taps: { x: number; y: number }[]) => {
          await chooseShape(frame, input, choice);
          const before = ((await editorDebug(page)).source.match(/\\draw/g) ?? []).length;
          for (const tap of taps) {
            await input.penStroke([tap]);
          }
          await expect
            .poll(async () => ((await editorDebug(page)).source.match(/\\draw/g) ?? []).length)
            .toBe(before + 1);
          const lines = (await editorDebug(page)).source
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line.startsWith("\\draw"));
          return lines[lines.length - 1];
        };
        const three = await construct("Circle through three points", [
          at(0, 3),
          at(3, 0),
          at(0, -3),
        ]);
        assert.match(three, /\(0,0\) circle \(3cm\)/, three);
        const diameter = await construct("Circle on a diameter", [at(-6, -2), at(-2, -2)]);
        assert.match(diameter, /\(-4,-2\) circle \(2cm\)/, diameter);
        const arc = await construct("Arc through three points", [at(6, 0), at(8, 2), at(10, 0)]);
        const angle = (raw: string) => {
          const pair = /atan2\(([-\d.]+),([-\d.]+)\)([+-]\d+)?/.exec(raw);
          return pair
            ? (Math.atan2(Number(pair[1]), Number(pair[2])) * 180) / Math.PI + Number(pair[3] ?? 0)
            : Number(raw.replace(/[{}]/g, ""));
        };
        assert.match(arc, /\(6,0\) arc\[/, arc);
        assert.match(arc, /radius=\{2cm\}/, arc);
        const sweep =
          angle(/end angle=(\{[^}]*\}|[-\d.]+)/.exec(arc)![1]) -
          angle(/start angle=(\{[^}]*\}|[-\d.]+)/.exec(arc)![1]);
        assert.ok(
          Math.abs(sweep + 180) < 1e-6,
          `The arc through (8,2) sweeps ${sweep} degrees, not -180: ${arc}`,
        );
      },
    );
  }
});
