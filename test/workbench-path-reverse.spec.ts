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
import { chooseTool, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `reverses a path from its long-press menu in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}\draw (-4,-2) -- (4,2);\end{tikzpicture}`);
        const frame = editorFrame(page);
        const line = frame.locator("[data-source-id]").first();
        await expect(line).toBeVisible();
        const input = await TabletInput.attach(page);
        await chooseTool(frame, input, "Lasso");
        await fitDiagram(frame, input);
        await input.longPress(await strokePoint(page, line, 0.5));
        const menu = frame.getByRole("menu").first();
        await input.touch([await stableCenter(menu.getByRole("menuitem", { name: /^Path/ }))]);
        await input.touch([
          await stableCenter(frame.getByRole("menuitem", { name: "Reverse Path", exact: true })),
        ]);
        await expect
          .poll(async () => (await editorDebug(page)).source)
          .toMatch(/\(4,2\) -- \(-4,-2\)/);
      },
    );
  }
});
