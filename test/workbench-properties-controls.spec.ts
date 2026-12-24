import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  fitDiagram,
  pasteCode,
  stableCenter,
  storyScreenshot,
  strokePoint,
  TabletInput,
} from "./tablet";
import { chooseTool, documentPanelButton, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `offers touch-sized floating Properties controls with no tabs in ${tablet.name}`,
      async function () {
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const source = String.raw`\begin{tikzpicture}
\draw (0,0) rectangle (4,6);
\end{tikzpicture}`;
        await pasteCode(page, source);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        await chooseTool(frame, input, "Lasso");
        await fitDiagram(frame, input);
        const panel = frame.getByRole("complementary", { name: "Properties", exact: true });
        const checkControls = async (baseline: number) => {
          const controls = panel.locator(
            'button,input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),select,textarea',
          );
          await expect(panel).toBeVisible();
          await expect.poll(async () => (await controls.filter({ visible: true }).count()) >= baseline).toBe(true);
          let checked = 0;
          for (const control of await controls.all()) {
            if (!(await control.isVisible())) {
              continue;
            }
            await stableCenter(control);
            const box = (await control.boundingBox())!;
            assert.ok(
              box.width >= 44 && box.height >= 44,
              `${await control.evaluate((element) => element.outerHTML)} is ${box.width}×${box.height}, below a finger target`,
            );
            checked++;
          }
          assert.ok(checked >= baseline, `The panel showed ${checked} controls, fewer than ${baseline}`);
          const body = panel.locator(".embed-inspector-content");
          assert.ok(
            await body.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
            "Properties controls overflow horizontally",
          );
        };
        await tap(documentPanelButton("Properties"));
        await checkControls(3);
        await expect(panel.getByRole("tab")).toHaveCount(0);
        await tap(panel.getByRole("button", { name: "Close properties", exact: true }));
        await input.touch([
          await strokePoint(page, frame.locator('svg [data-source-id="path:0"]').first(), 0.06),
        ]);
        await tap(documentPanelButton("Properties"));
        await checkControls(4);
        assert.equal(
          (await editorDebug(page)).source,
          source,
          "Reaching the controls changed the drawing",
        );
        await storyScreenshot(page, `floating-properties-${tablet.name}`);
      },
    );
  }
});
