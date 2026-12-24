import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  fitDiagram,
  pasteCode,
  strokePoint,
  TabletInput,
} from "./tablet";
import { drawCoordinates, lastPath, page, simplifyStroke, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `simplifies a stroke to anchors a pen can pick apart, also at its slow and hooked ends, in ${tablet.name}`,
      async function () {
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        const x0 = viewport.x + viewport.width * 0.2,
          y0 = viewport.y + viewport.height * 0.4,
          width = viewport.width * 0.5;
        const points = Array.from({ length: 60 }, (_, i) => {
          const t = (1 - Math.cos((Math.PI * i) / 59)) / 2;
          return { x: x0 + width * t, y: y0 + 60 * Math.sin(2 * Math.PI * t) };
        });
        const last = points.at(-1)!;
        points.push({ x: last.x + 2, y: last.y + 3 }, { x: last.x + 1, y: last.y + 5 });
        await input.penStroke(points);
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/\\draw/);
        await simplifyStroke(frame, input, lastPath(frame));
        const draw = (await editorDebug(page)).source.match(/\\draw[^;]*;/g)!.at(-1)!;
        assert.match(draw, /\.\. controls/, "Accept did not apply the simplified curve");
        const anchors = drawCoordinates(draw).filter((_, i) => i % 3 === 0);
        const pxPerCm =
          28.4528 *
          (await frame
            .locator("svg [data-source-id]")
            .last()
            .evaluate((path: SVGGraphicsElement) => path.getScreenCTM()!.a));
        const gaps = anchors
          .slice(1)
          .map(
            (anchor, i) => Math.hypot(anchor.x - anchors[i].x, anchor.y - anchors[i].y) * pxPerCm,
          );
        assert.ok(
          gaps.every((gap) => gap >= 12),
          `Anchors crowd: gaps ${gaps.map((gap) => gap.toFixed(1)).join(", ")} px in ${draw}`,
        );
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `keeps a simplified stroke's ends where the pen drew them when no point is within reach, in ${tablet.name}`,
      async function () {
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
        \draw (0,0) -- (4,0);
        \draw (0,3) -- (4,3);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        await expect(frame.locator('svg [data-source-id="path:1"]').first()).toBeAttached();
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        const reference = frame.locator('svg [data-source-id="path:0"]').first();
        const origin = await strokePoint(page, reference, 0);
        const pxPerCm = ((await strokePoint(page, reference, 1)).x - origin.x) / 4;
        const start = { x: 0.4, y: 1.4 },
          end = { x: 3.5, y: 1.9 };
        const points = Array.from({ length: 22 }, (_, i) => {
          const t = i / 21;
          const x = start.x + (end.x - start.x) * t;
          const y = start.y + (end.y - start.y) * t - 0.2 * Math.sin(Math.PI * t);
          return { x: origin.x + x * pxPerCm, y: origin.y - y * pxPerCm };
        });
        await input.penStroke(points);
        await expect.poll(async () => (await editorDebug(page)).source.match(/\\draw/g)?.length).toBe(3);
        await simplifyStroke(frame, input, lastPath(frame));
        const draw = (await editorDebug(page)).source.match(/\\draw[^;]*;/g)!.at(-1)!;
        assert.match(draw, /\.\. controls/, "Accept did not apply the simplified curve");
        const ends = drawCoordinates(draw);
        for (const [name, drawn, fitted] of [
          ["start", start, ends[0]],
          ["end", end, ends.at(-1)!],
        ] as const) {
          const offset = Math.hypot(fitted.x - drawn.x, fitted.y - drawn.y);
          assert.ok(
            offset <= 0.1,
            `The fitted ${name} moved ${offset.toFixed(2)} cm from where the pen drew it: ${draw}`,
          );
        }
      },
    );
  }
});
