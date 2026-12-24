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
  stableCenter,
  strokePoint,
  TabletInput,
  waveAcross,
} from "./tablet";
import { chooseTool, documentHistory, openSettings, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `starts a new stroke near a raw stroke's end and leaves that stroke unchanged in ${tablet.name}`,
      async function () {
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        const draws = async () =>
          Array.from((await editorDebug(page)).source.matchAll(/\\draw(?:\{[^}]*\}|[^;{])*;/g), (match) => match[0]);
        await input.penStroke(waveAcross(viewport, 0.3, 0.4, 120));
        await expect.poll(async () => (await draws()).length).toBe(1);
        const [first] = await draws();
        const end = await strokePoint(page, frame.locator("svg [data-source-id]").first(), 1);
        await input.penStroke(
          Array.from({ length: 16 }, (_, i) => ({
            x: end.x + 4 + i * 6,
            y: end.y - 3 - i * 5 + Math.sin(i) * 2,
          })),
        );
        await expect
          .poll(async () => (await draws()).length, {
            message: "The stroke near the end did not draw a new stroke",
          })
          .toBe(2);
        const [old, added] = await draws();
        const named = /^(.*) coordinate \((p\d+)\);$/.exec(old);
        assert.ok(named, `The new stroke did not attach to the end: ${old}`);
        assert.equal(`${named[1]};`, first, "The stroke near the end changed the stroke it started near");
        assert.ok(added.includes(`(${named[2]})`), `The new stroke does not start at (${named[2]}): ${added}`);
        const second = frame.locator('svg [data-source-id="path:1"]').first();
        await expect(second, "The canvas does not draw the new stroke").toBeVisible();
        await page.waitForTimeout(1000);
        await expect(second, "The canvas stopped drawing the new stroke").toBeVisible();
        assert.equal((await draws()).length, 2, "The new stroke left the source");
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `draws from an existing point with the pen, and moves it under a held finger or a held pen, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}\draw (0.37,0.61) -- (4.23,2.29);\end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => {
          await input.touch([await stableCenter(locator)]);
        };
        const line = frame.locator('svg [data-source-id="path:0"]').first();
        await expect(line).toBeVisible();
        await fitDiagram(frame, input);
        const source = async () => (await editorDebug(page)).source;
        const draws = async () => Array.from((await source()).matchAll(/\\draw(?:\{[^}]*\}|[^;{])*;/g), (match) => match[0]);
        const named = String.raw`\draw (0.37,0.61) coordinate (p1) -- (4.23,2.29);`;
        const settings = await openSettings();
        await tap(settings.getByTestId("settings-category-canvas"));
        await expect(settings.getByRole("slider", { name: /^Hold to move a point/ })).toHaveValue(
          "450",
        );
        await tap(settings.getByRole("button", { name: "Close settings" }));
        await chooseTool(frame, input, "Pen");
        const start = await strokePoint(page, line, 0);
        await input.penHover(start);
        await expect(frame.locator('[data-point-target="attach"]')).toBeVisible();
        await input.penStroke(
          Array.from({ length: 12 }, (_, i) => ({
            x: start.x + i * 6,
            y: start.y + i * 4 + Math.sin(i) * 3,
          })),
        );
        await expect
          .poll(async () => (await draws()).length, {
            message: "The stroke from the point did not draw",
          })
          .toBe(2);
        const stroke = (await draws())[1];
        assert.match(stroke, /^\s*\\draw(?:\[[^\]]*\])?\s*\(p1\)/, `The stroke did not start at the point: ${stroke}`);
        assert.equal((await draws())[0].trim(), named, "Drawing from the point moved it");
        const drawn = await source();
        const clear = (await emptyCanvasGesture(frame, [{ x: 0, y: 0 }]))[0];
        const endPoint = () => strokePoint(page, line, 1);
        const end = await endPoint();
        await input.fingerDown(clear);
        await input.penDown(end);
        for (let step = 1; step <= 8; step++) {
          await input.penMove({ x: end.x - step * 5, y: end.y + step * 5 });
        }
        await input.penUp({ x: end.x - 40, y: end.y + 40 });
        await input.fingerUp();
        await expect
          .poll(async () => (await draws()).length, {
            message: "The modified pen drag drew a stroke",
          })
          .toBe(2);
        await expect
          .poll(async () => (await draws())[0], {
            message: "The held finger did not make the pen move the point",
          })
          .not.toContain("(4.23,2.29)");
        assert.match((await draws())[0], /\(0\.37,0\.61\)/, "Moving the end moved the start");
        await tap(documentHistory("Undo"));
        await expect.poll(source).toBe(drawn);
        const heldEnd = await endPoint();
        await input.penDown(heldEnd);
        await expect(frame.locator('[data-point-target="move"]')).toBeVisible({ timeout: 2000 });
        for (let step = 1; step <= 8; step++) {
          await input.penMove({ x: heldEnd.x + step * 5, y: heldEnd.y - step * 4 });
        }
        await input.penUp({ x: heldEnd.x + 40, y: heldEnd.y - 32 });
        await expect
          .poll(async () => (await draws())[0], { message: "The held pen did not move the point" })
          .not.toContain("(4.23,2.29)");
        assert.equal((await draws()).length, 2, "The held pen drew a stroke");
        await tap(documentHistory("Undo"));
        await expect.poll(source).toBe(drawn);
        await input.doubleTap(await endPoint());
        assert.equal((await draws())[0].trim(), named, "A double tap moved the point");
      },
    );
  }
});
