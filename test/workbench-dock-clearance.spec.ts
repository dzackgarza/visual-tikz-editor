import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  dockGripPoint,
  editorFrame,
  editorReady,
  stableCenter,
  TABLET_VIEWPORTS,
  TabletInput,
} from "./tablet";
import { drawingToolbar, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of TABLET_VIEWPORTS) {
    story(
      { viewport: tablet },
      `keeps the rail and its popups off the rulers, and the popups off the rail, docked bottom by default, docked left, and floating in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const rail = drawingToolbar(frame);
        await expect(rail).toBeVisible();
        const frameBox = (await page.locator('iframe[title="TikZ visual editor"]').boundingBox())!;
        const rulers = await Promise.all(
          ["canvas-top-ruler", "canvas-left-ruler"].map(async (id) => ({
            id,
            box: (await frame.getByTestId(id).boundingBox())!,
          })),
        );
        const clear = (
          what: string,
          box: { x: number; y: number; width: number; height: number },
          others: typeof rulers = [],
        ) => {
          for (const ruler of [...rulers, ...others]) {
            const overlapX =
              Math.min(box.x + box.width, ruler.box.x + ruler.box.width) -
              Math.max(box.x, ruler.box.x);
            const overlapY =
              Math.min(box.y + box.height, ruler.box.y + ruler.box.height) -
              Math.max(box.y, ruler.box.y);
            assert.ok(overlapX <= 0 || overlapY <= 0, `${what} covers ${ruler.id}`);
          }
        };
        const drag = async (to: { x: number; y: number }) => {
          const from = await dockGripPoint(rail);
          await input.touch(
            Array.from({ length: 13 }, (_, i) => ({
              x: from.x + ((to.x - from.x) * i) / 12,
              y: from.y + ((to.y - from.y) * i) / 12,
            })),
          );
        };
        const placements = [
          { dock: "bottom", to: null },
          { dock: "left", to: { x: frameBox.x + 20, y: frameBox.y + frameBox.height / 2 } },
          { dock: "floating", to: { x: frameBox.x + 130, y: frameBox.y + 150 } },
        ] as const;
        for (const placement of placements) {
          if (placement.to) {
            await drag(placement.to);
          }
          await expect(rail).toHaveAttribute("data-dock", placement.dock);
          clear(`the ${placement.dock} rail`, (await rail.boundingBox())!);
          for (const name of ["Shapes", "Text", /^Colour 1: /] as const) {
            const button =
              typeof name === "string"
                ? rail.getByRole("button", { name, exact: true })
                : rail.getByRole("button", { name });
            if ((await button.getAttribute("aria-pressed")) !== "true") {
              await input.touch([await stableCenter(button)]);
              await expect(button).toHaveAttribute("aria-pressed", "true");
            }
            await input.touch([await stableCenter(button)]);
            const popup = frame.getByRole("dialog", {
              name: typeof name === "string" ? "Active Tool Menu" : "Colour options",
            });
            await expect(popup).toBeVisible();
            clear(
              `the ${String(name)} popup of the ${placement.dock} rail`,
              (await popup.boundingBox())!,
              [{ id: "the rail", box: (await rail.boundingBox())! }],
            );
            await input.touch([await stableCenter(button)]);
            await expect(
              popup,
              `the ${String(name)} popup of the ${placement.dock} rail stays open after a second tap`,
            ).toHaveCount(0);
          }
        }
      },
    );
  }
});
