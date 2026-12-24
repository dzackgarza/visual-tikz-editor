import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import { editorDebug, editorFrame, layoutBox, stableCenter, TabletInput } from "./tablet";
import {
  author,
  chooseTool,
  figurePoint,
  page,
  snappingRules,
  snapToggle,
  story,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  story(
    {},
    "the zoom readout opens Zoom to Fit, Zoom to Selection, Normal Size, and 10–1000 %; zooming changes neither source nor selection; Snap toggles and Snapping rules opens Lattice, Objects, Alignment, Angle",
    async function () {
      await author(String.raw`\begin{tikzpicture}
\draw (0,0) rectangle (2,1);
\draw (3,0) circle (0.5);
\end{tikzpicture}`);
      const frame = editorFrame(page);
      const input = await TabletInput.attach(page);
      const canvas = await layoutBox(frame.locator('[data-canvas-viewport="true"]'));
      const readout = frame.getByRole("button", { name: /^Zoom: \d+ %$/ });
      await expect(readout).toHaveAccessibleName("Zoom: 100 %");
      const readoutBox = await layoutBox(readout);
      assert.ok(
        canvas.x + canvas.width - (readoutBox.x + readoutBox.width) < 120 &&
          canvas.y + canvas.height - (readoutBox.y + readoutBox.height) < 120,
        "The zoom readout is not at the canvas's lower trailing corner",
      );
      await input.touch([await stableCenter(frame.getByRole("button", { name: "Zoom in", exact: true }))]);
      await expect(readout).not.toHaveAccessibleName("Zoom: 100 %");
      await input.touch([await stableCenter(frame.getByRole("button", { name: "Zoom out", exact: true }))]);
      await expect(readout).toHaveAccessibleName("Zoom: 100 %");

      await chooseTool(frame, input, "Lasso");
      const corners = await Promise.all(
        [[-0.3, -0.3], [2.3, -0.3], [2.3, 1.3], [-0.3, 1.3], [-0.3, -0.2]].map(([x, y]) => figurePoint(frame, x, y)),
      );
      await input.penStroke(corners);
      const selection = async () => [...(await editorDebug(page)).selection].sort();
      await expect.poll(selection).toEqual(["path:0"]);
      const source = (await editorDebug(page)).source;

      const menuItems = [
        "Zoom to Fit",
        "Zoom to Selection",
        "Normal Size",
        ...[10, 20, 50, 100, 200, 500, 1000].map((percent) => `${percent} %`),
      ];
      for (const item of menuItems) {
        await input.touch([await stableCenter(readout)]);
        const menu = frame.getByRole("menu", { name: "Zoom" });
        await expect(menu.getByRole("menuitem")).toHaveText(menuItems);
        await input.touch([await stableCenter(menu.getByRole("menuitem", { name: item, exact: true }))]);
        await expect(menu).toHaveCount(0);
        if (item.endsWith(" %")) await expect(readout).toHaveAccessibleName(`Zoom: ${item}`);
        if (item === "Normal Size") await expect(readout).toHaveAccessibleName("Zoom: 100 %");
        assert.equal((await editorDebug(page)).source, source, `${item} changed the source`);
        assert.deepEqual(await selection(), ["path:0"], `${item} changed the selection`);
      }

      const snap = snapToggle(frame);
      const snapBox = await layoutBox(snap);
      assert.ok(
        snapBox.x - canvas.x < 120 && canvas.y + canvas.height - (snapBox.y + snapBox.height) < 120,
        "Snap is not at the canvas's lower leading corner",
      );
      const pressed = await snap.getAttribute("aria-pressed");
      await input.touch([await stableCenter(snap)]);
      await expect(snap).toHaveAttribute("aria-pressed", pressed === "true" ? "false" : "true");
      await input.touch([await stableCenter(snappingRules(frame))]);
      const rules = frame.getByRole("dialog").filter({ has: frame.getByRole("button", { name: "Lattice", exact: true }) });
      for (const rule of ["Lattice", "Objects", "Alignment", "Angle"]) {
        await expect(rules.getByRole("button", { name: rule, exact: true })).toHaveAttribute("aria-pressed", /true|false/);
      }
    },
  );
});
