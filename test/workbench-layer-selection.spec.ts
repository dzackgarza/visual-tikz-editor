import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import { editorFrame, fitDiagram, pasteCode, stableCenter, TABLET_VIEWPORTS, TabletInput } from "./tablet";
import {
  chooseTool,
  documentPanelButton,
  page,
  sidePanel,
  story,
  useWorkbench,
  zoomControl,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of TABLET_VIEWPORTS) {
    story(
      { viewport: tablet },
      `keeps selection actions usable beside Layers when the selection fills the canvas in ${tablet.name}`,
      async function () {
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
        \begin{scope}[name=Long foreground layer]
        \draw (-100,-100) rectangle (100,100);
        \end{scope}
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        await input.touch([
          await stableCenter(
            documentPanelButton("Layers"),
          ),
        ]);
        const panel = sidePanel(frame, "Layers");
        const title = panel.getByRole("button", {
          name: "Long foreground layer layer",
          exact: true,
        });
        const badge = title.getByText("Layer", { exact: true });
        await expect(badge).toBeVisible();
        assert.ok(
          await badge.evaluate((node) => {
            const box = node.getBoundingClientRect();
            const parent = node.parentElement!.getBoundingClientRect();
            return box.left >= parent.left && box.right <= parent.right;
          }),
          "The Layer badge is clipped by the title",
        );
        await chooseTool(frame, input, "Lasso");
        const zoom = zoomControl(frame);
        await input.touch([await stableCenter(zoom)]);
        await input.touch([
          await stableCenter(frame.getByRole("button", { name: "200%", exact: true })),
        ]);
        await input.touch([await stableCenter(zoom)]);
        await input.touch([
          await stableCenter(panel.getByRole("button", { name: "Rectangle", exact: true })),
        ]);
        const actions = frame.getByRole("button", { name: "More", exact: true });
        await expect(actions).toBeInViewport({ ratio: 1 });
        const control = (await actions.boundingBox())!;
        const aside = (await panel.boundingBox())!;
        assert.ok(control.width >= 44 && control.height >= 44);
        assert.ok(
          control.x + control.width <= aside.x ||
            control.x >= aside.x + aside.width ||
            control.y + control.height <= aside.y ||
            control.y >= aside.y + aside.height,
          "The selection strip overlaps Layers",
        );
        await input.touch([await stableCenter(actions)]);
        await expect(frame.getByRole("menuitem", { name: "Delete", exact: true })).toBeVisible();
        await page.screenshot({ path: `test-results/workbench/layers-cramped-${tablet.name}.png` });
      },
    );
  }
});
