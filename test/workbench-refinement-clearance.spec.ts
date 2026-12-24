import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  dockGripPoint,
  editorFrame,
  editorReady,
  stableCenter,
  BEHAVIOUR_VIEWPORTS,
  TabletInput,
  waveAcross,
  WEEKLY,
} from "./tablet";
import {
  chooseTool,
  curveRefinement,
  documentPanelButton,
  drawingToolbar,
  openSimplify,
  page,
  story,
  useWorkbench,
} from "./workbench-story";

/**
 * The fork picks the corner from the area that the rail and an open panel leave free, and unit tests
 * cover that choice (test/web/freehand-popup-place.spec.ts). A push proves here that the area counts
 * both the rail and the panel, with the rail at the left, where it leaves the least width.
 */
const DOCKS = WEEKLY ? (["bottom", "right", "top", "left"] as const) : (["left"] as const);

describe("standalone workbench host boundary", function () {
  this.timeout(240_000);
  useWorkbench({ domSnapshots: false });

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `keeps the curve refinement clear of its stroke, the rail, and Properties, docked ${DOCKS.join(", ")}, in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        const rail = drawingToolbar(frame);
        const panel = frame.getByRole("complementary", { name: "Properties", exact: true });
        const result = curveRefinement(frame);
        type Box = { x: number; y: number; width: number; height: number };
        const clear = (a: Box, b: Box) =>
          Math.min(a.x + a.width, b.x + b.width) <= Math.max(a.x, b.x) ||
          Math.min(a.y + a.height, b.y + b.height) <= Math.max(a.y, b.y);
        const freeArea = (occupants: Box[]): Box => {
          let [left, top, right, bottom] = [
            viewport.x,
            viewport.y,
            viewport.x + viewport.width,
            viewport.y + viewport.height,
          ];
          for (const box of occupants) {
            const gaps = [
              box.x - left,
              right - box.x - box.width,
              box.y - top,
              bottom - box.y - box.height,
            ];
            const nearest = gaps.indexOf(Math.min(...gaps));
            if (nearest === 0) {
              left = box.x + box.width;
            }
            if (nearest === 1) {
              right = box.x;
            }
            if (nearest === 2) {
              top = box.y + box.height;
            }
            if (nearest === 3) {
              bottom = box.y;
            }
          }
          return { x: left, y: top, width: right - left, height: bottom - top };
        };
        const dockTargets = {
          bottom: { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height - 10 },
          right: { x: viewport.x + viewport.width - 10, y: viewport.y + viewport.height / 2 },
          top: { x: viewport.x + viewport.width / 2, y: viewport.y + 10 },
          left: { x: viewport.x + 10, y: viewport.y + viewport.height / 2 },
        };
        for (const dock of DOCKS) {
          const target = dockTargets[dock];
          const from = await dockGripPoint(rail);
          await input.touch(
            Array.from({ length: 13 }, (_, i) => ({
              x: from.x + ((target.x - from.x) * i) / 12,
              y: from.y + ((target.y - from.y) * i) / 12,
            })),
          );
          await expect(rail).toHaveAttribute("data-dock", dock);
          for (const withPanel of [false, true]) {
            if (withPanel) {
              await input.touch([
                await stableCenter(documentPanelButton("Properties")),
              ]);
              await expect(panel).toBeVisible();
            }
            const occupants = [
              (await rail.boundingBox())!,
              ...(withPanel ? [(await panel.boundingBox())!] : []),
            ];
            const free = freeArea(occupants);
            for (const [fx, fy] of [
              [0.06, 0.08],
              [0.5, 0.7],
            ] as const) {
              const label = `${dock} dock${withPanel ? " with Properties" : ""}, stroke at (${fx}, ${fy})`;
              const ids = () =>
                frame
                  .locator('svg [data-source-id^="path:"]')
                  .evaluateAll((nodes) => [
                    ...new Set(nodes.map((node) => node.getAttribute("data-source-id")!)),
                  ]);
              const before = await ids();
              const points = waveAcross(free, fx, fy, Math.min(110, free.width * 0.4));
              await chooseTool(frame, input, "Pen");
              await input.penStroke(points);
              await expect
                .poll(async () => (await ids()).length, `${label}: the stroke did not render`)
                .toBe(before.length + 1);
              const added = (await ids()).find((id) => !before.includes(id))!;
              await openSimplify(frame, input, frame.locator(`svg [data-source-id="${added}"]`).first());
              const xs = points.map((point) => point.x),
                ys = points.map((point) => point.y);
              const stroke = {
                x: Math.min(...xs),
                y: Math.min(...ys),
                width: Math.max(...xs) - Math.min(...xs),
                height: Math.max(...ys) - Math.min(...ys),
              };
              const popup = (await result.boundingBox())!;
              assert.ok(
                clear(popup, stroke),
                `${label}: the curve refinement ${JSON.stringify(popup)} covers its stroke ${JSON.stringify(stroke)}`,
              );
              assert.ok(
                clear(popup, (await rail.boundingBox())!),
                `${label}: the curve refinement covers the rail`,
              );
              if (withPanel) {
                assert.ok(
                  clear(popup, (await panel.boundingBox())!),
                  `${label}: the curve refinement covers Properties`,
                );
              }
              await page.keyboard.press("Escape");
              await expect(result).toHaveCount(0);
            }
            if (withPanel) {
              await input.touch([
                await stableCenter(
                  panel.getByRole("button", { name: "Close properties", exact: true }),
                ),
              ]);
              await expect(panel).toHaveCount(0);
            }
          }
        }
      },
    );
  }
});
