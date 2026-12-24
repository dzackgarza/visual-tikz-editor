import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorFrame,
  editorReady,
  layoutBox,
  pasteCode,
  TabletInput,
  waveAcross,
} from "./tablet";
import {
  barMenu,
  context,
  copyTikz,
  documentHistory,
  page,
  story,
  toolbarItem,
  touchpadPinch,
  useWorkbench,
  viewControls,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  story(
    { viewport: { width: 768, height: 1024 } },
    "keeps authored source through a render error and recovers in the dark tablet workspace",
    async function () {
      await editorReady(page);
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      await page.emulateMedia({ colorScheme: "dark" });
      const valid = String.raw`\begin{tikzpicture}\draw[blue] (0,0) circle (1cm);\end{tikzpicture}`;
      await pasteCode(page, valid);
      await page.getByRole("button", { name: "Preview: right sidebar", exact: true }).click();
      await expect(page.locator(".tikz-view-status")).toContainText("Up to date", {
        timeout: 40000,
      });
      const invalid = valid.replace("\\draw", "\\thisCommandDoesNotExist\\draw");
      await pasteCode(page, invalid);
      await expect(page.locator(".tikz-compiler-preview-error")).toBeVisible({ timeout: 40000 });
      assert.equal(await page.locator(".cm-content").innerText(), invalid);
      await page.screenshot({ path: "test-results/workbench/dark-tablet-render-error.png" });
      await pasteCode(page, valid);
      await expect(page.locator(".tikz-view-status")).toContainText("Up to date", {
        timeout: 40000,
      });
      await expect(page.locator(".tikz-compiler-preview-error")).toHaveCount(0);
      await page.getByRole("button", { name: "Canvas: right sidebar", exact: true }).click();
      await expect(
        page.frameLocator('iframe[title="TikZ visual editor"]').locator("circle[data-source-id]"),
      ).toBeInViewport();
      assert.equal(await page.locator(".cm-content").innerText(), valid);
    },
  );

  story(
    {},
    "a tikzcd that Quiver exported, with its link comment and its display-math brackets, opens in Quiver and renders",
    async function () {
      await pasteCode(
        page,
        [
          "% https://q.uiver.app/#q=WzAsMixbMCwwLCJBIl0sWzEsMCwiQiJdLFswLDFdXQ==",
          String.raw`\[\begin{tikzcd}`,
          "\tA & B",
          "\t" + String.raw`\arrow[from=1-1, to=1-2]`,
          String.raw`\end{tikzcd}\]`,
        ].join("\n"),
      );
      await expect(page.frameLocator('iframe[title="Quiver diagram editor"]').locator(".vertex")).toHaveCount(2, {
        timeout: 30_000,
      });
      assert.deepEqual(await viewControls(), ["Code: left sidebar", "Preview: right sidebar", "Quiver: right sidebar"]);
      await expect(page.locator('iframe[title="TikZ visual editor"]')).toHaveCount(0);
      await expect(page.locator(".workspace").getByRole("alert")).toHaveCount(0);
      await page.getByRole("button", { name: "Preview: right sidebar", exact: true }).click();
      await expect(page.locator(".tikz-view-status")).toContainText("Up to date", { timeout: 40_000 });
      await expect(page.locator(".tikz-compiler-preview-error")).toHaveCount(0);
      await expect(page.locator(".tikz-figure-viewer")).toBeVisible();
      await page.screenshot({ path: "test-results/workbench/quiver-export-rendered.png" });
    },
  );

  story(
    { document: String.raw`\begin{tikzpicture}\draw (0,0) circle (1);\draw (3,0) circle (1);\end{tikzpicture}` },
    "a touchpad pinch that the desktop shell reports zooms the render view by its ratio, about its place",
    async function () {
      await page.getByRole("button", { name: "Preview: right sidebar", exact: true }).click();
      await expect(page.locator(".tikz-view-status")).toContainText("Up to date", { timeout: 40_000 });
      const figure = page.locator(".tikz-figure-viewer .viewer-canvas img");
      await expect(figure).toBeVisible();
      const opened = await layoutBox(figure);
      const place = { x: opened.x + opened.width / 4, y: opened.y + (opened.height * 3) / 4 };
      for (const ratio of [1.25, 1.2, 4 / 3]) {
        await touchpadPinch({ ratio, ...place });
      }
      await expect
        .poll(async () => (await layoutBox(figure)).width / opened.width, {
          message: "The pinch did not zoom the rendered figure to twice its size",
        })
        .toBeCloseTo(2, 2);
      const zoomed = await layoutBox(figure);
      assert.ok(
        Math.abs(zoomed.x + zoomed.width / 4 - place.x) <= 1 && Math.abs(zoomed.y + (zoomed.height * 3) / 4 - place.y) <= 1,
        `The place under the pinch moved: ${JSON.stringify({ opened, zoomed })}`,
      );
      const bar = await layoutBox(page.locator(".document-bar"));
      await touchpadPinch({ ratio: 2, x: bar.x + bar.width / 2, y: bar.y + bar.height / 2 });
      await touchpadPinch({ ratio: 0.5, ...place });
      await expect
        .poll(async () => (await layoutBox(figure)).width / opened.width, {
          message: "The pinch did not zoom the rendered figure back",
        })
        .toBeCloseTo(1, 2);
    },
  );

  it("copies the final drawing immediately after switching to rendered view", async function () {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.evaluate(() => navigator.clipboard.writeText("before drawing"));
    const frame = page.frameLocator('iframe[title="TikZ visual editor"]');
    const canvas = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
    await page.mouse.move(canvas.x + canvas.width * 0.4, canvas.y + canvas.height / 2);
    await page.mouse.down();
    await page.mouse.move(canvas.x + canvas.width * 0.4 + 90, canvas.y + canvas.height / 2 + 25, {
      steps: 12,
    });
    const render = (await page
      .getByRole("button", { name: "Preview: right sidebar", exact: true })
      .boundingBox())!;
    const share = (await barMenu("share").button.boundingBox())!;
    await page.mouse.up();
    await page.mouse.click(render.x + render.width / 2, render.y + render.height / 2);
    await page.mouse.click(share.x + share.width / 2, share.y + share.height / 2);
    await page.evaluate(() => {
      [...document.querySelectorAll<HTMLElement>('.document-bar [role="menuitem"]')]
        .find((item) => item.textContent?.trim() === "Copy TikZ")!
        .click();
    });
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain("workbench-ink:");
    const authored = String.raw`\begin{tikzpicture}\draw[red] (0,0) rectangle (4,3);\end{tikzpicture}`;
    await pasteCode(page, authored);
    await copyTikz();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(authored);
  });

  const renderSwitchAuthored = String.raw`\begin{tikzpicture}
% Retain this comment and the authored macro even if the canvas does not interpret it.
\pgfmathsetmacro{\unused}{3+4}
\draw[blue] (0,0) circle (1cm);
\end{tikzpicture}`;

  async function authorAndRender(width: number, height: number): Promise<void> {
    await editorReady(page);
    await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
    await pasteCode(page, renderSwitchAuthored);
    await editorReady(page);
    await page.getByRole("button", { name: "Preview: right sidebar", exact: true }).click();
    await expect(page.locator(".tikz-view-status")).toContainText("Up to date", { timeout: 40000 });
    assert.equal(await page.locator(".cm-content").innerText(), renderSwitchAuthored);
    await page.screenshot({ path: `test-results/workbench/rendered-${width}x${height}.png` });
    await page.getByRole("button", { name: "Canvas: right sidebar", exact: true }).click();
  }

  story(
    { viewport: { width: 1280, height: 1024 } },
    "retains authored source and its drawing tool through rendered-view switches with a desktop mouse",
    async function () {
      await authorAndRender(1280, 1024);
      const viewport = editorFrame(page).locator('[data-canvas-viewport="true"]');
      const bounds = (await viewport.boundingBox())!;
      await page.mouse.move(bounds.x + bounds.width / 3, bounds.y + bounds.height / 2);
      await page.mouse.down();
      await page.mouse.move(bounds.x + bounds.width / 3 + 100, bounds.y + bounds.height / 2 + 25, {
        steps: 16,
      });
      await page.mouse.up();
      await expect(page.locator(".cm-content")).toContainText("workbench-ink:");
      await viewport.press("Control+z");
      await expect.poll(() => page.locator(".cm-content").innerText()).toBe(renderSwitchAuthored);
    },
  );

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `retains authored source and its drawing tool through rendered-view switches by pen in ${tablet.name}`,
      async function () {
        await authorAndRender(tablet.width, tablet.height);
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        await expect(toolbarItem(frame, "Pen")).toHaveAttribute("aria-pressed", "true");
        const bounds = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
        await input.penStroke(waveAcross(bounds, 0.45, 0.5, 100));
        await expect(page.locator(".cm-content")).toContainText("workbench-ink:");
        await expect(toolbarItem(frame, "Pen")).toHaveAttribute("aria-pressed", "true");
        await documentHistory("Undo").click();
        await expect.poll(() => page.locator(".cm-content").innerText()).toBe(renderSwitchAuthored);
      },
    );
  }
});
