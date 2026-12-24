import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  stableCenter,
  storyScreenshot,
  strokePoint,
  TabletInput,
  waveAcross,
} from "./tablet";
import {
  chooseTool,
  curveRefinement,
  lastPath,
  openSimplify,
  page,
  story,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `shows every recorded sample and every fitted anchor of the curve refinement on the canvas in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        const result = curveRefinement(frame);
        const segments = async () =>
          ((await editorDebug(page)).source.match(/\.\. controls/g) ?? []).length;
        const before = await segments();
        await input.penStroke(waveAcross(viewport, 0.45, 0.4, 160));
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/\\draw/);
        await openSimplify(frame, input, lastPath(frame));
        const drawn = async () => ({
          samples: await frame.getByTestId("freehand-raw-samples").locator("circle").count(),
          anchors: await frame.getByTestId("freehand-fitted-anchors").locator("circle").count(),
        });
        const written = async () => (await segments()) - before + 1;
        await expect
          .poll(async () => (await drawn()).anchors === (await written()) && (await written()) > 1, {
            message: "The canvas does not show the anchors of the curve the source holds",
          })
          .toBe(true);
        const samples = (await drawn()).samples;
        assert.ok(samples > (await written()), "The canvas shows fewer samples than anchors");
        await storyScreenshot(page, `freehand-samples-${tablet.name}`);
        const fitted = await written();
        await result.getByRole("slider", { name: "Simplification", exact: true }).fill("1.2");
        await expect
          .poll(async () => (await written()) !== fitted && (await drawn()).anchors === (await written()), {
            message: "After refitting, the canvas does not show the anchors of the new curve",
          })
          .toBe(true);
        assert.equal((await drawn()).samples, samples, "Refitting changed the recorded samples");
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `refines a selected curve with Simplify, Simplify again, Cancel, Accept, and Restore original in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const viewport = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        const wave = Array.from({ length: 60 }, (_, i) => ({
          x: viewport.x + viewport.width * 0.35 + i * 6,
          y: viewport.y + viewport.height * 0.45 + Math.sin(i / 4) * 30,
        }));
        await input.penStroke(wave);
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/\\draw/);
        await chooseTool(frame, input, "Lasso");
        const ids = await frame
          .locator('svg [data-source-id^="path:"]')
          .evaluateAll((nodes) => [
            ...new Set(nodes.map((node) => node.getAttribute("data-source-id")!)),
          ]);
        const curve = frame.locator(`svg [data-source-id="${ids[ids.length - 1]}"]`).first();
        await input.touch([await strokePoint(page, curve, 0.3)]);
        await expect.poll(async () => (await editorDebug(page)).selection.length).toBe(1);
        const whole = frame.getByRole("button", { name: "Done", exact: true });
        if (await whole.isVisible()) {
          await input.touch([await stableCenter(whole)]);
        }
        const anchors = async () =>
          ((await editorDebug(page)).source.match(/\.\.\s+controls\b|--/g) ?? []).length + 1;
        const accepted = (await editorDebug(page)).source;
        const counts = [await anchors()];
        const refinement = frame.getByRole("dialog", { name: "Curve refinement" });
        const openRefinement = async () => {
          await input.touch([
            await stableCenter(frame.getByRole("button", { name: "Simplify", exact: true })),
          ]);
          await expect(refinement).toBeVisible();
        };
        await openRefinement();
        await expect(
          refinement.getByRole("slider", { name: "Simplification", exact: true }),
        ).toBeVisible();
        await expect
          .poll(anchors, { timeout: 30_000, message: "Simplify previewed no simpler curve" })
          .toBeLessThan(counts[0]);
        counts.push(await anchors());
        const again = refinement.getByRole("button", { name: "Simplify again", exact: true });
        for (let step = 0; step < 8 && (await again.isEnabled()); step++) {
          await input.touch([await stableCenter(again)]);
          await expect
            .poll(anchors, {
              timeout: 30_000,
              message: `Simplify again step ${step + 1} did not change the curve (anchors ${counts.join(" → ")})`,
            })
            .not.toBe(counts[counts.length - 1]);
          counts.push(await anchors());
        }
        await expect(again, `Simplify again still enabled after anchors ${counts.join(" → ")}`).toBeDisabled();
        assert.ok(
          counts.length >= 3,
          `Simplify could not be repeated: anchors ${counts.join(" → ")}`,
        );
        assert.ok(
          counts.every((count, index) => index === 0 || count < counts[index - 1]),
          `anchors ${counts.join(" → ")}`,
        );
        assert.ok(
          counts[counts.length - 1] >= 2,
          `Simplification collapsed the curve: ${counts.join(" → ")}`,
        );
        await input.touch([
          await stableCenter(refinement.getByRole("button", { name: "Cancel", exact: true })),
        ]);
        await expect(refinement).toHaveCount(0);
        await expect
          .poll(async () => (await editorDebug(page)).source, {
            message: "Cancel left the simplified preview",
          })
          .toBe(accepted);
        await openRefinement();
        await expect.poll(anchors, { timeout: 30_000 }).toBeLessThan(counts[0]);
        const previewed = await anchors();
        await input.touch([
          await stableCenter(refinement.getByRole("button", { name: "Accept", exact: true })),
        ]);
        await expect(refinement).toHaveCount(0);
        assert.equal(await anchors(), previewed, "Accept did not commit the previewed curve");
        await page.keyboard.press("Control+z");
        await expect
          .poll(async () => (await editorDebug(page)).source, {
            message: "One Undo did not reverse the accepted simplification",
          })
          .toBe(accepted);
        await expect.poll(async () => (await editorDebug(page)).selection.length).toBe(1);
        await openRefinement();
        await input.touch([
          await stableCenter(refinement.getByRole("button", { name: "Accept", exact: true })),
        ]);
        await expect(refinement).toHaveCount(0);
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/\.\. controls/);
        await openRefinement();
        await input.touch([
          await stableCenter(
            refinement.getByRole("button", { name: "Restore original", exact: true }),
          ),
        ]);
        await expect(refinement).toHaveCount(0);
        await expect
          .poll(
            async () => {
              const source = (await editorDebug(page)).source;
              return !/\.\. controls/.test(source) && (source.match(/--/g) ?? []).length > 5;
            },
            { message: "Restore original did not bring back the recorded stroke" },
          )
          .toBe(true);
      },
    );
  }
});
