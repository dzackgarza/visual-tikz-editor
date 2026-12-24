import { expect } from "@playwright/test";
import {
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  pasteCode,
  stableCenter,
  strokePoint,
  TABLET_VIEWPORTS,
  TabletInput,
} from "./tablet";
import { chooseTool, context, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of TABLET_VIEWPORTS) {
    story(
      { viewport: tablet },
      `copies and pastes an element through long presses in ${tablet.name}`,
      async function () {
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}\draw (0,0) circle (2cm);\end{tikzpicture}`);
        const frame = editorFrame(page);
        await expect(frame.locator("circle[data-source-id]")).toHaveCount(1);
        const input = await TabletInput.attach(page);
        await chooseTool(frame, input, "Lasso");
        await fitDiagram(frame, input);
        await input.longPress(
          await strokePoint(page, frame.locator("circle[data-source-id]").first(), 0.5),
        );
        await input.touch([
          await stableCenter(
            frame.getByRole("menu").first().getByRole("menuitem", { name: "Copy", exact: true }),
          ),
        ]);
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        await input.longPress({
          x: viewport.x + viewport.width * 0.85,
          y: viewport.y + viewport.height * 0.2,
        });
        await input.touch([
          await stableCenter(
            frame.getByRole("menu").first().getByRole("menuitem", { name: "Paste", exact: true }),
          ),
        ]);
        await expect
          .poll(async () => ((await editorDebug(page)).source.match(/circle/g) ?? []).length)
          .toBe(2);
      },
    );
  }
});
