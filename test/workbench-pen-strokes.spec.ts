import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  stableCenter,
  TabletInput,
  waveAcross,
} from "./tablet";
import {
  activeToolMenu,
  canvasFreeArea,
  chooseTool,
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
      `states the pen's options in its Active Tool Menu without pixels in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        await chooseTool(frame, input, "Pen");
        assert.equal((await editorDebug(page)).tool, "addFreehand");
        await input.touch([await stableCenter(toolbarItem(frame, "Pen"))]);
        const menu = activeToolMenu(frame);
        await expect(menu.getByRole("slider", { name: "Width", exact: true })).toBeVisible();
        const text = await menu.innerText();
        assert.doesNotMatch(
          text,
          /\d\s*px\b/,
          `The pen's options state pixels: ${text.match(/[^\n]*\d\s*px[^\n]*/)?.[0]}`,
        );
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `keeps every stroke drawn and erased in quick succession in ${tablet.name}`,
      async function () {
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        const draws = async () => ((await editorDebug(page)).source.match(/\\draw/g) ?? []).length;
        await input.penStroke(waveAcross(viewport, 0.45, 0.2, 120));
        await input.penStroke(waveAcross(viewport, 0.45, 0.4, 120));
        await input.penStroke(waveAcross(viewport, 0.45, 0.6, 120));
        await expect
          .poll(draws, { message: "A stroke drawn while the canvas redrew was lost" })
          .toBe(3);
        await input.touch([
          await stableCenter(
            frame
              .locator("[data-diagram-tools]")
              .getByRole("button", { name: "Eraser", exact: true }),
          ),
        ]);
        await input.penStroke(
          Array.from({ length: 12 }, (_, i) => ({
            x: viewport.x + viewport.width * 0.52,
            y: viewport.y + viewport.height * (0.15 + i * 0.05),
          })),
        );
        await expect
          .poll(draws, { message: "An eraser sweep right after a stroke did not erase" })
          .toBe(6);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `the pen marks on first contact and the source gains a path; a width chosen in the Pen's Active Tool Menu applies to the next stroke as it is drawn, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const pen = toolbarItem(frame, "Pen");
        await chooseTool(frame, input, "Lasso");
        await input.touch([await stableCenter(pen)]);
        await expect(pen).toHaveAttribute("aria-pressed", "true");
        await expect(activeToolMenu(frame)).toHaveCount(0);
        const area = await canvasFreeArea(frame);
        const box = { x: area.left, y: area.top, width: area.right - area.left, height: area.bottom - area.top };
        const preview = frame.locator('[data-tool-preview="freehand"]');
        const draws = async () => ((await editorDebug(page)).source.match(/\\draw/g) ?? []).length;
        const stroke = async (fy: number): Promise<number> => {
          const points = waveAcross(box, 0.3, fy, 120);
          await input.penDown(points[0]);
          for (const point of points.slice(1, 4)) {
            await input.penMove(point);
          }
          await expect(preview, "The pen left no mark before it lifted").toHaveCount(1);
          const shown = await preview
            .locator("line, path")
            .first()
            .evaluate(
              (element: SVGGraphicsElement) =>
                parseFloat(getComputedStyle(element).strokeWidth) * element.getScreenCTM()!.a,
            );
          for (const point of points.slice(4)) {
            await input.penMove(point);
          }
          await input.penUp(points.at(-1)!);
          return shown;
        };
        const before = await draws();
        await stroke(0.25);
        await expect
          .poll(draws, { message: "The stroke added no path to the source" })
          .toBeGreaterThan(before);
        await input.touch([await stableCenter(pen)]);
        const menu = activeToolMenu(frame);
        await expect(menu).toBeVisible();
        await expect(menu.getByRole("slider", { name: "Width", exact: true })).toBeVisible();
        const width = menu.getByRole("spinbutton", { name: "Width value", exact: true });
        await width.fill("2");
        await width.press("Enter");
        await input.touch([await stableCenter(pen)]);
        await expect(menu).toHaveCount(0);
        const pixelsPerPoint = await frame
          .locator('[data-canvas-viewport="true"]')
          .evaluate((element) => element.querySelector<SVGSVGElement>("svg[viewBox]")!.getScreenCTM()!.a);
        const shown = await stroke(0.55);
        assert.ok(
          Math.abs(shown - 2 * pixelsPerPoint) <= 0.15 * 2 * pixelsPerPoint,
          `The mark is ${shown} px wide while the pen draws, not 2 pt (${2 * pixelsPerPoint} px)`,
        );
        await expect
          .poll(async () => ((await editorDebug(page)).source.match(/line width=2pt/g) ?? []).length, {
            message: "The next stroke does not carry the width chosen in the Active Tool Menu",
          })
          .toBe(1);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `line style, opacity, and smoothing chosen in the Pen's Active Tool Menu apply to the next stroke as it is drawn, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const pen = toolbarItem(frame, "Pen");
        await input.touch([await stableCenter(pen)]);
        await expect(pen).toHaveAttribute("aria-pressed", "true");
        const area = await canvasFreeArea(frame);
        const preview = frame.locator('[data-tool-preview="freehand"]');
        const statements = async () =>
          Array.from((await editorDebug(page)).source.matchAll(/^[ \t]*\\draw.*$/gm), (match) => match[0].trim());
        const zigzag = async (fy: number) => {
          const y = area.top + fy * (area.bottom - area.top);
          const points = Array.from({ length: 41 }, (_, i) => ({
            x: area.left + 0.2 * (area.right - area.left) + i * 0.015 * (area.right - area.left),
            y: y + (i % 2 === 0 ? -8 : 8),
          }));
          const before = await statements();
          await input.penDown(points[0]);
          for (const point of points.slice(1, 6)) {
            await input.penMove(point);
          }
          await expect(preview, "The pen left no mark before it lifted").toHaveCount(1);
          const shown = await preview
            .locator("line, path")
            .first()
            .evaluate((element: SVGGraphicsElement) => ({
              dashes: getComputedStyle(element).strokeDasharray,
              opacity: parseFloat(getComputedStyle(element).strokeOpacity),
            }));
          for (const point of points.slice(6)) {
            await input.penMove(point);
          }
          await input.penUp(points.at(-1)!);
          await expect
            .poll(async () => (await statements()).length, { message: "The stroke added no path to the source" })
            .toBe(before.length + 1);
          const written = (await statements()).find((statement) => !before.includes(statement))!;
          return { shown, written };
        };
        const roughness = (statement: string) => {
          const ys = Array.from(statement.matchAll(/\([-\d.e]+pt,([-\d.e]+)pt\)/g), (match) => Number(match[1]));
          return ys.slice(1, -1).reduce((sum, y, i) => sum + Math.abs(ys[i] - 2 * y + ys[i + 2]), 0);
        };
        const plain = await zigzag(0.25);
        assert.equal(plain.shown.dashes, "none", "The default pen draws a dashed mark");
        assert.doesNotMatch(plain.written, /opacity|dashed|dotted/, `The default stroke writes a style: ${plain.written}`);

        await input.touch([await stableCenter(pen)]);
        const menu = activeToolMenu(frame);
        await expect(menu).toBeVisible();
        await menu.getByRole("listbox", { name: "Line style" }).getByRole("option", { name: "Dashed", exact: true }).click();
        await menu.getByRole("slider", { name: "Opacity", exact: true }).fill("0.5");
        await menu.getByRole("slider", { name: "Smoothing", exact: true }).fill("1");
        await expect(
          menu.getByText("1.00", { exact: true }),
          "Smoothing is not shown as a fraction from 0 to 1",
        ).toBeVisible();
        await expect(
          menu.getByText("1.00 cm", { exact: true }),
          "Smoothing is wrongly stated in centimetres; it is a fraction from 0 to 1",
        ).toHaveCount(0);
        await input.touch([await stableCenter(pen)]);
        await expect(menu).toHaveCount(0);

        const styled = await zigzag(0.6);
        assert.notEqual(styled.shown.dashes, "none", "The pen does not draw dashed while the stroke is drawn");
        assert.ok(Math.abs(styled.shown.opacity - 0.5) < 0.01, `The mark shows opacity ${styled.shown.opacity}, not 0.5`);
        assert.match(styled.written, /\bdashed\b/, `The stroke does not write the dashed style: ${styled.written}`);
        assert.match(styled.written, /draw opacity=0\.5\b/, `The stroke does not write opacity 0.5: ${styled.written}`);
        assert.ok(
          roughness(styled.written) < 0.5 * roughness(plain.written),
          `Smoothing does not smooth the written stroke: roughness ${roughness(styled.written)} against ${roughness(plain.written)} unsmoothed`,
        );
        assert.ok(
          (await statements()).includes(plain.written),
          "Options chosen after a stroke changed that earlier stroke",
        );
      },
    );
  }
});
