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
  strokePoint,
  TabletInput,
} from "./tablet";
import { chooseTool, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `repeats an element from its long press in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}\draw (2,1) -- (8,3);\end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const line = frame.locator('svg [data-source-id="path:0"]').first();
        await expect(line).toBeVisible();
        const input = await TabletInput.attach(page);
        await chooseTool(frame, input, "Lasso");
        await fitDiagram(frame, input);
        await input.longPress(await strokePoint(page, line, 0.5));
        await input.touch([
          await stableCenter(
            frame
              .getByRole("menu")
              .first()
              .getByRole("menuitem", { name: "Repeat...", exact: true }),
          ),
        ]);
        const repeat = frame.getByTestId("repeat-modal");
        await expect(repeat).toBeVisible();
        await frame.getByTestId("repeat-columns-input").fill("3");
        await input.touch([await stableCenter(frame.getByTestId("repeat-confirm-button"))]);
        await expect
          .poll(
            async () => ((await editorDebug(page)).source.match(/\\draw|\\foreach/g) ?? []).length,
          )
          .toBeGreaterThan(1);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `offers touch-sized Repeat dialog controls in ${tablet.name}`,
      async function () {
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}\draw (-4,-2) -- (4,2);\end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        await chooseTool(frame, input, "Lasso");
        await fitDiagram(frame, input);
        await input.longPress(
          await strokePoint(page, frame.locator('svg [data-source-id="path:0"]').first(), 0.5),
        );
        await tap(
          frame.getByRole("menu").first().getByRole("menuitem", { name: "Repeat...", exact: true }),
        );
        const repeat = frame.getByTestId("repeat-modal");
        await expect(repeat).toBeVisible();
        for (const control of await repeat.locator("button,input").all()) {
          await stableCenter(control);
          const box = (await control.boundingBox())!;
          assert.ok(
            box.width >= 44 && box.height >= 44,
            `Repeat control is ${box.width}×${box.height}, below a finger target`,
          );
        }
        await storyScreenshot(page, `repeat-touch-${tablet.name}`);
        await tap(repeat.getByRole("button", { name: "Close repeat dialog", exact: true }));
        await expect(repeat).toHaveCount(0);
      },
    );
  }
});
