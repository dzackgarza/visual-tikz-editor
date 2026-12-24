import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  layoutBox,
  pasteCode,
  stableCenter,
  storyScreenshot,
  strokePoint,
  TabletInput,
} from "./tablet";
import {
  author,
  barMenu,
  chooseTool,
  documentPanelButton,
  page,
  story,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `Properties shows the figure with nothing selected and the object after a selection, in ${tablet.name}`,
      async function () {
        await author(String.raw`\begin{tikzpicture}
\draw (0,0) -- (4,2);
\path[use as bounding box] (-2,-2) rectangle (8,6);
\end{tikzpicture}`);
        const frame = editorFrame(page);
        const line = frame.locator('svg [data-source-id="path:0"]').first();
        await expect(line).toBeAttached();
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        await fitDiagram(frame, input);
        const properties = frame.getByRole("complementary", { name: "Properties", exact: true });
        const selection = async () => [...(await editorDebug(page)).selection];
        const showsFigure = async () => {
          await expect(properties.getByLabel("X scale", { exact: true })).toBeVisible();
          await expect(properties.getByText("Figure Bounds", { exact: true })).toBeVisible();
          await expect(properties.getByText("New strokes", { exact: true })).toHaveCount(0);
        };

        await tap(documentPanelButton("Properties"));
        await expect(properties).toBeVisible();
        await showsFigure();

        await chooseTool(frame, input, "Pen");
        await showsFigure();

        await chooseTool(frame, input, "Lasso");
        await input.penStroke([await strokePoint(page, line, 0.5)]);
        await expect.poll(selection, { message: "A tap did not select the line" }).toEqual(["path:0"]);
        await expect(properties.getByRole("heading", { name: "Properties", exact: true })).toHaveCount(1);
        await expect(properties.getByText(/^Selected /u)).toHaveCount(0);
        await expect(properties.getByText("Stroke", { exact: true }).first()).toBeVisible();
        await expect(properties.getByText("Figure Bounds", { exact: true })).toHaveCount(0);
        await storyScreenshot(page, `properties-object-${tablet.name}`);

        const canvas = await layoutBox(frame.locator('[data-canvas-viewport="true"]'));
        await input.penStroke([{ x: canvas.x + canvas.width * 0.15, y: canvas.y + canvas.height * 0.15 }]);
        await expect.poll(selection, { message: "A tap on empty canvas kept the selection" }).toEqual([]);
        await showsFigure();

        await barMenu("title").button.click();
        await expect(page.getByRole("button", { name: "Document Properties…", exact: true })).toHaveCount(0);
        await page.keyboard.press("Escape");
        await page.keyboard.press("Control+Shift+D");
        await expect(frame.getByTestId("document-properties")).toHaveCount(0);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `selects a circle and shows Properties as one titled style-first panel with colour wells and paint-type buttons in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const authored = String.raw`\begin{tikzpicture}
\draw (2,2) circle (1.2);
\end{tikzpicture}`;
        await pasteCode(page, authored);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);

        await chooseTool(frame, input, "Lasso");
        const target = frame.locator('svg [data-source-id="path:0"]').first();
        await expect(target).toBeVisible();
        const box = await target.boundingBox();
        assert.ok(box);
        const pad = 10;
        await input.penStroke([
          { x: box.x - pad, y: box.y - pad },
          { x: box.x + box.width + pad, y: box.y - pad },
          { x: box.x + box.width + pad, y: box.y + box.height + pad },
          { x: box.x - pad, y: box.y + box.height + pad },
          { x: box.x - pad, y: box.y - pad },
        ]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);

        await input.touch([await stableCenter(documentPanelButton("Properties"))]);
        const properties = frame.getByRole("complementary", { name: "Properties", exact: true });
        await expect(properties).toBeVisible();
        await expect(properties.getByRole("heading", { name: "Properties", exact: true })).toHaveCount(1);
        await expect(properties.getByText("Selected circle", { exact: true })).toHaveCount(0);
        await expect(properties.getByText("Selected path", { exact: true })).toHaveCount(0);
        await expect(properties.getByText("CIRCLE", { exact: true })).toHaveCount(0);
        await expect(properties.getByText("Transform", { exact: true })).toHaveCount(0);

        await expect.poll(async () => {
          const text = (await properties.innerText()).toUpperCase();
          const stroke = text.indexOf("STROKE");
          const fill = text.indexOf("FILL");
          const shadow = text.indexOf("SHADOW");
          return stroke >= 0 && fill > stroke && shadow > fill;
        }).toBe(true);

        const paintTypeGroup = properties.getByRole("group", { name: "Paint type", exact: true }).first();
        for (const name of ["None", "Flat", "Linear gradient", "Radial gradient", "Pattern"]) {
          await expect(paintTypeGroup.getByRole("button", { name, exact: true }).first()).toBeAttached();
        }

        const readCode = async (): Promise<string> => (await editorDebug(page)).source;
        const ensureCircleSelected = async (): Promise<void> => {
          const sel = (await editorDebug(page)).selection;
          if (!sel.includes("path:0")) {
            await frame.getByRole("button", { name: "Lasso", exact: true }).click();
            await page.waitForTimeout(200);
            const target = frame.locator('svg [data-source-id="path:0"]').first();
            const box = await target.boundingBox();
            assert.ok(box);
            const pad = 10;
            const pts = [
              { x: box.x - pad, y: box.y - pad },
              { x: box.x + box.width + pad, y: box.y - pad },
              { x: box.x + box.width + pad, y: box.y + box.height + pad },
              { x: box.x - pad, y: box.y + box.height + pad },
              { x: box.x - pad, y: box.y - pad },
            ];
            await page.mouse.move(pts[0].x, pts[0].y);
            await page.mouse.down();
            for (const p of pts.slice(1)) await page.mouse.move(p.x, p.y, { steps: 10 });
            await page.mouse.up();
            await expect.poll(async () => (await editorDebug(page)).selection).toContain("path:0");
          }
          const propsNow = frame.getByRole("complementary", { name: "Properties", exact: true });
          if (!(await propsNow.isVisible().catch(() => false))) {
            await page.locator(".document-bar").getByRole("button", { name: "Properties", exact: true }).click();
            await expect(propsNow).toBeVisible();
          }
        };

        await paintTypeGroup.getByRole("button", { name: "Flat", exact: true }).click();
        const fillColorButton = properties.getByRole("button", { name: "Fill color", exact: true });
        await expect(fillColorButton).toBeVisible();
        await fillColorButton.scrollIntoViewIfNeeded();
        const fillBtnBox = await fillColorButton.boundingBox();
        assert.ok(fillBtnBox);
        await page.mouse.click(fillBtnBox.x + fillBtnBox.width / 2, fillBtnBox.y + fillBtnBox.height / 2);
        const exactXcolor = frame.getByLabel("Exact xcolor", { exact: true });
        await expect(exactXcolor).toBeVisible();
        await exactXcolor.fill("red!50!blue");
        await frame.getByRole("button", { name: "Apply", exact: true }).click();
        await expect.poll(readCode).toContain("fill=red!50!blue");

        const closeColorPickers = async (): Promise<void> => {
          await frame.locator("body").evaluate(() => {
            for (const trigger of Array.from(document.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"][aria-expanded="true"]'))) {
              if (["Fill color", "Stroke color", "Text color"].includes(trigger.getAttribute("aria-label") ?? "")) {
                trigger.click();
              }
            }
          });
          await expect(frame.getByLabel("Exact xcolor", { exact: true })).toHaveCount(0);
        };
        await closeColorPickers();

        await ensureCircleSelected();
        await closeColorPickers();
        const properties2 = frame.getByRole("complementary", { name: "Properties", exact: true });
        await expect(properties2).toBeVisible();

        const clickPaintType = async (name: string): Promise<void> => {
          await ensureCircleSelected();
          await closeColorPickers();
          await expect.poll(async () => {
            return await frame.locator("body").evaluate((_, label) => {
              const panel = document.querySelector('[role="complementary"][aria-label="Properties"]');
              const root = (panel ?? document.body) as HTMLElement;
              const fill = Array.from(root.querySelectorAll("*")).find((n) => n.textContent?.trim() === "FILL");
              if (fill) (fill as HTMLElement).scrollIntoView({ block: "center" });
              const groups = Array.from(root.querySelectorAll('[role="group"][aria-label="Paint type"]'));
              const candidates = (groups.length > 0 ? groups : [root]).flatMap((g) =>
                Array.from(g.querySelectorAll("button")),
              );
              const btn = candidates.find(
                (b) => b.getAttribute("aria-label") === label,
              ) as HTMLButtonElement | undefined;
              if (btn) {
                btn.click();
                return "clicked";
              }
              return `missing groups=${groups.length} labels=${candidates
                .map((b) => b.getAttribute("aria-label") || b.textContent?.trim() || "")
                .join("|")} picker=${!!document.querySelector('input[aria-label="Exact xcolor"]')}`;
            }, name);
          }, { timeout: 15000 }).toBe("clicked");
        };

        await clickPaintType("Linear gradient");
        await expect.poll(async () => {
          const code = await readCode();
          return code.includes("fill=red!50!blue") && code.includes("shade") && code.includes("shading=axis");
        }).toBe(true);

        await clickPaintType("None");
        await expect.poll(readCode).toContain("fill=none");

        await clickPaintType("Radial gradient");
        await expect.poll(async () => {
          const code = await readCode();
          return code.includes("shade") && code.includes("shading=radial");
        }).toBe(true);

        await clickPaintType("Pattern");
        await expect.poll(async () => {
          const code = await readCode();
          return code.includes("pattern=") && !code.includes("shade");
        }).toBe(true);

        await ensureCircleSelected();
        const properties3 = frame.getByRole("complementary", { name: "Properties", exact: true });
        await expect(properties3).toBeVisible();
        const strokeColorButton = properties3.getByRole("button", { name: "Stroke color", exact: true });
        await expect(strokeColorButton).toBeVisible();
        await strokeColorButton.scrollIntoViewIfNeeded();
        const strokeBtnBox = await strokeColorButton.boundingBox();
        assert.ok(strokeBtnBox);
        await page.mouse.click(strokeBtnBox.x + strokeBtnBox.width / 2, strokeBtnBox.y + strokeBtnBox.height / 2);
        const strokeExact = frame.getByLabel("Exact xcolor", { exact: true });
        await expect(strokeExact).toBeVisible();
        await strokeExact.fill("green!30!black");
        await frame.getByRole("button", { name: "Apply", exact: true }).click();
        await expect.poll(async () => /\\draw\[[^\]]*green!30!black[^\]]*\]/.test(await readCode())).toBe(true);
        await closeColorPickers();

        await ensureCircleSelected();
        const properties4 = frame.getByRole("complementary", { name: "Properties", exact: true });
        await expect(properties4).toBeVisible();
        await clickPaintType("Flat");
        const fillColorButton2 = properties4.getByRole("button", { name: "Fill color", exact: true });
        await expect(fillColorButton2).toBeVisible();
        await fillColorButton2.scrollIntoViewIfNeeded();
        const fillBtnBox2 = await fillColorButton2.boundingBox();
        assert.ok(fillBtnBox2);
        await page.mouse.click(fillBtnBox2.x + fillBtnBox2.width / 2, fillBtnBox2.y + fillBtnBox2.height / 2);
        await expect(frame.getByLabel("Exact xcolor", { exact: true })).toBeVisible();
        await frame.getByRole("button", { name: "none", exact: true }).click();
        await expect.poll(readCode).toContain("fill=none");
        await closeColorPickers();

        const disclosure = properties.getByRole("button", { name: "More options", exact: true }).first();
        await expect(disclosure).toBeVisible();
        await expect(properties.getByText("more options..", { exact: true })).toHaveCount(0);
        await expect(properties.getByText("+ gradient", { exact: true })).toHaveCount(0);
        await expect(properties.getByText("+ pattern", { exact: true })).toHaveCount(0);
        await disclosure.click();
        await expect(properties.getByRole("button", { name: "Fewer options", exact: true }).first()).toBeVisible();
      },
    );
  }
});
