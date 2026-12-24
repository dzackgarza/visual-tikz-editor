import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  stableCenter,
  TabletInput,
} from "./tablet";
import {
  activeToolMenu,
  canvasFreeArea,
  chooseTool,
  drawCoordinates,
  page,
  serveWorkbench,
  story,
  toolbarItem,
  url,
  useWorkbench,
  workbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `Simplification in cm and Keep original stroke in the Pen's Active Tool Menu apply to each stroke as it is drawn, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const pen = toolbarItem(frame, "Pen");
        const menu = activeToolMenu(frame);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        await chooseTool(frame, input, "Lasso");
        await expect(pen, "The Pen was already active").toHaveAttribute("aria-pressed", "false");
        await tap(pen);
        await expect(pen).toHaveAttribute("aria-pressed", "true");
        await tap(pen);
        await expect(menu).toBeVisible();
        const simplification = menu.getByRole("slider", { name: "Simplification", exact: true });
        const keepOriginal = menu.getByRole("checkbox", { name: "Keep original stroke", exact: true });
        await expect(simplification, "The Pen has no Simplification option").toBeVisible();
        await expect(keepOriginal, "The Pen has no Keep original stroke option").toBeVisible();
        await expect(keepOriginal, "Original strokes are not kept by default").toBeChecked();
        await simplification.fill("0.5");
        await expect(menu.getByText("0.50 cm", { exact: true })).toBeVisible();
        await tap(pen);
        await expect(menu).toHaveCount(0);
        const setSimplification = async (value: string) => {
          await tap(pen);
          await expect(menu).toBeVisible();
          await menu.getByRole("slider", { name: "Simplification", exact: true }).fill(value);
          await tap(pen);
          await expect(menu).toHaveCount(0);
        };

        const area = await canvasFreeArea(frame);
        const statements = async () =>
          Array.from((await editorDebug(page)).source.matchAll(/^[ \t]*\\draw.*$/gm), (match) => match[0].trim());
        const draw = async (fy: number, baseline: number) => {
          const y = area.top + fy * (area.bottom - area.top);
          const points = Array.from({ length: 41 }, (_, i) => ({
            x: area.left + 0.2 * (area.right - area.left) + i * 0.015 * (area.right - area.left),
            y: y + (i % 2 === 0 ? -8 : 8),
          }));
          await input.penStroke(points);
          await expect.poll(async () => (await statements()).length, { message: "The stroke added no draw statement" }).toBe(baseline + 1);
          return (await statements()).find((statement) => !baselineStatements.includes(statement))!;
        };
        let baselineStatements = await statements();
        const simple = await draw(0.25, baselineStatements.length);
        const simplePoints = drawCoordinates(simple).length;
        await setSimplification("0");
        baselineStatements = await statements();
        const unsimplified = await draw(0.6, baselineStatements.length);
        const unsimplifiedPoints = drawCoordinates(unsimplified).length;
        assert.ok(
          simplePoints < unsimplifiedPoints,
          `Simplification did not reduce the stroke: ${simplePoints} against ${unsimplifiedPoints} points`,
        );
        const records = async () => ((await editorDebug(page)).source.match(/% workbench-ink:/g) ?? []).length;
        assert.equal(await records(), 2, "The kept strokes lost their original records");

        await tap(pen);
        await expect(menu).toBeVisible();
        await keepOriginal.uncheck();
        await tap(pen);
        await expect(menu).toHaveCount(0);
        baselineStatements = await statements();
        await draw(0.8, baselineStatements.length);
        assert.equal(await records(), 2, "The new stroke kept an original after Keep original stroke was cleared");
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `the Pen's Simplification and Keep original stroke survive a restart and apply to the next stroke, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        let frame = editorFrame(page);
        let input = await TabletInput.attach(page);
        let menu = activeToolMenu(frame);
        const tap = async (target: Locator) => input.touch([await stableCenter(target)]);
        const simplification = () => menu.getByRole("slider", { name: "Simplification", exact: true });
        const keepOriginal = () => menu.getByRole("checkbox", { name: "Keep original stroke", exact: true });
        const statements = async () =>
          Array.from((await editorDebug(page)).source.matchAll(/^[ \t]*\\draw.*$/gm), (match) => match[0].trim());
        const markerCount = async () => ((await editorDebug(page)).source.match(/% workbench-ink:/g) ?? []).length;
        const strokePoints = (area: { left: number; top: number; right: number; bottom: number }) =>
          Array.from({ length: 41 }, (_, i) => ({
            x: area.left + 0.2 * (area.right - area.left) + i * 0.015 * (area.right - area.left),
            y: area.top + 0.4 * (area.bottom - area.top) + (i % 2 === 0 ? -8 : 8),
          }));

        await chooseTool(frame, input, "Pen");
        await tap(toolbarItem(frame, "Pen"));
        await expect(menu).toBeVisible();
        await simplification().fill("0");
        await tap(toolbarItem(frame, "Pen"));
        await expect(menu).toHaveCount(0);
        const unsimplifiedPoints = strokePoints(await canvasFreeArea(frame));
        await input.penStroke(unsimplifiedPoints);
        await expect.poll(async () => (await statements()).length, { message: "The baseline stroke added no draw statement" }).toBe(1);
        const unsimplifiedDrawn = drawCoordinates((await statements())[0]).length;
        assert.ok(unsimplifiedDrawn > 2, `The baseline stroke is already simplified: ${unsimplifiedDrawn} points`);

        await tap(toolbarItem(frame, "Pen"));
        await expect(menu).toBeVisible();
        await simplification().fill("2");
        await keepOriginal().uncheck();
        await expect(simplification(), "The Simplification did not take its nondefault value").toHaveValue("2");
        await expect(keepOriginal(), "Keep original stroke did not clear").not.toBeChecked();
        await tap(toolbarItem(frame, "Pen"));
        await expect(menu).toHaveCount(0);

        const configHome = workbench.configHome;
        await workbench.stop();
        await serveWorkbench(process.env, configHome);
        await page.goto(url);
        await editorReady(page);
        frame = editorFrame(page);
        input = await TabletInput.attach(page);
        menu = activeToolMenu(frame);

        await chooseTool(frame, input, "Pen");
        await tap(toolbarItem(frame, "Pen"));
        await expect(menu, "The Pen's options did not open after the restart").toBeVisible();
        await expect(
          menu.getByRole("slider", { name: "Simplification", exact: true }),
          "The Pen's Simplification did not survive the restart",
        ).toHaveValue("2");
        await expect(
          menu.getByRole("checkbox", { name: "Keep original stroke", exact: true }),
          "Keep original stroke did not survive the restart",
        ).not.toBeChecked();
        await tap(toolbarItem(frame, "Pen"));
        await expect(menu).toHaveCount(0);

        const markersBefore = await markerCount();
        const drawsBefore = (await statements()).length;
        const points = strokePoints(await canvasFreeArea(frame));
        await input.penStroke(points);
        await expect.poll(async () => (await statements()).length, { message: "The stroke added no draw statement" }).toBe(drawsBefore + 1);
        const drawn = drawCoordinates((await statements()).at(-1)!).length;
        assert.ok(
          drawn < unsimplifiedDrawn,
          `The persisted Simplification did not reduce the next stroke: ${drawn} points against ${unsimplifiedDrawn} unsimplified`,
        );
        assert.equal(
          await markerCount(),
          markersBefore,
          "The next stroke kept an original after Keep original stroke was cleared before the restart",
        );
      },
    );
  }
});
