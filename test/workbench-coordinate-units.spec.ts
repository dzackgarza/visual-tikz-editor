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
  strokePoint,
  TabletInput,
} from "./tablet";
import { chooseTool, documentPanelButton, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `states geometry in figure coordinates, with no unit word, in Properties and Repeat in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
        \draw (2,1) -- (8,3);
        \draw[step=1] (-6,-6) grid (-2,-2);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const [line, grid] = [
          frame.locator('svg [data-source-id="path:0"]').first(),
          frame.locator('svg [data-source-id="path:1"]').first(),
        ];
        await expect(line).toBeVisible();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const panel = frame.getByRole("complementary", { name: "Properties", exact: true });
        const unitWord = /\d\s*(cm|px)\b|\((cm|px|units)\)|\bunits\b/;
        await chooseTool(frame, input, "Lasso");
        await input.touch([await strokePoint(page, line, 0.5)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);
        await input.touch([
          await stableCenter(documentPanelButton("Properties")),
        ]);
        await expect(panel).toBeVisible();
        await expect(panel.getByText("Line width", { exact: true })).toBeVisible();
        const lineText = await panel.innerText();
        assert.doesNotMatch(lineText, unitWord, `Line inspector: ${lineText.match(unitWord)?.[0]}`);
        await input.touch([await strokePoint(page, grid, 0.5)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:1"]);
        const step = panel.getByRole("spinbutton", { name: "Step", exact: true });
        await expect(step, "The grid's step is not in figure coordinates").toHaveValue("1");
        await step.fill("2");
        await step.press("Enter");
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/step=2(?![\d.])/);
        const gridText = await panel.innerText();
        assert.doesNotMatch(gridText, unitWord, `Grid inspector: ${gridText.match(unitWord)?.[0]}`);
        await input.touch([
          await stableCenter(frame.getByRole("button", { name: "Close properties", exact: true })),
        ]);
        await expect(panel).toHaveCount(0);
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
        const repeatText = await repeat.innerText();
        assert.doesNotMatch(repeatText, unitWord, `Repeat: ${repeatText.match(unitWord)?.[0]}`);
      },
    );
  }
});
