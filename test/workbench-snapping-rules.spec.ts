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
  TabletInput,
} from "./tablet";
import {
  chooseShape,
  documentHistory,
  drawingToolbar,
  page,
  setSnapRule,
  snappingRules,
  type SnapRule,
  snapToggle,
  story,
  useWorkbench,
  zoomControl,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `shows one snapping toggle, with lattice, object, alignment and angle rules behind it, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
        \draw (0,0) -- (10,0);
        \draw (0,0) -- (0,10);
        \node[draw] (A) at (5,5) {A};
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const node = frame.locator('svg [data-source-id="path:2"]').first();
        await expect(node).toBeAttached();
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        await fitDiagram(frame, input);
        const rail = drawingToolbar(frame);
        const popup = frame.getByRole("dialog", { name: "Tool options" });
        await expect(snapToggle(frame)).toHaveAttribute("aria-pressed", "true");
        const snap = snappingRules(frame);
        await expect(
          rail.getByRole("button", { name: "Lock to lattice", exact: true }),
        ).toHaveCount(0);
        await expect(
          rail.getByRole("button", { name: "Constrain geometry", exact: true }),
        ).toHaveCount(0);
        const zoom = zoomControl(frame);
        await tap(zoom);
        await expect(popup.getByRole("button", { name: "Grid", exact: true })).toBeVisible();
        for (const name of ["Lattice", "Objects", "Alignment", "Angle"]) {
          await expect(popup.getByRole("button", { name, exact: true })).toHaveCount(0);
        }
        await tap(zoom);
        await expect(popup).toHaveCount(0);
        await tap(snap);
        const rule = (name: SnapRule) => popup.getByRole("button", { name, exact: true });
        for (const [name, pressed] of [
          ["Lattice", "true"],
          ["Objects", "true"],
          ["Alignment", "true"],
          ["Angle", "false"],
        ] as const) {
          await expect(rule(name)).toHaveAttribute("aria-pressed", pressed);
        }
        await storyScreenshot(page, `snap-control-${tablet.name}`);
        await tap(rule("Lattice"));
        await tap(rule("Objects"));
        await tap(rule("Alignment"));
        await tap(rule("Angle"));
        const canvas = (await editorDebug(page)).settings.canvas;
        assert.deepEqual(
          {
            latticeLock: canvas.latticeLock,
            snapObjects: canvas.snapObjects,
            snapAlignment: canvas.snapAlignment,
            constrainGeometry: canvas.constrainGeometry,
          },
          { latticeLock: false, snapObjects: false, snapAlignment: false, constrainGeometry: true },
        );
        await tap(rule("Angle"));
        await tap(rule("Objects"));
        await expect(rule("Objects")).toHaveAttribute("aria-pressed", "true");
        await tap(snap);
        await expect(popup).toHaveCount(0);
        const drawFromNodeEdge = async () => {
          const box = (await node.boundingBox())!;
          await chooseShape(frame, input, "Line");
          const from = { x: box.x + box.width, y: box.y + box.height / 2 };
          await input.penStroke([
            from,
            { x: from.x + 60, y: from.y + 40 },
            { x: from.x + 120, y: from.y + 80 },
          ]);
          const draws = async () =>
            ((await editorDebug(page)).source.match(/\\draw/g) ?? []).length;
          await expect.poll(draws).toBe(3);
          const added = (await editorDebug(page)).source
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line.startsWith("\\draw"))
            .at(-1)!;
          await tap(documentHistory("Undo"));
          await expect.poll(draws).toBe(2);
          return added;
        };
        const attached = await drawFromNodeEdge();
        assert.match(
          attached,
          /\(A(\.[a-z ]+)?\)/,
          `With Objects on, the line is not attached to the node: ${attached}`,
        );
        await setSnapRule(frame, input, "Objects", false);
        const loose = await drawFromNodeEdge();
        assert.doesNotMatch(
          loose,
          /\(A[.)]/,
          `With Objects off, the line is still attached to the node: ${loose}`,
        );
      },
    );
  }
});
