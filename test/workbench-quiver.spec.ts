import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import { editorReady, layoutBox } from "./tablet";
import { barMenu, barMenuItem, page, story, touchpadPinch, url, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  story(
    {},
    "Quiver's Undo shortcut takes back a label typed letter by letter as one step of the document",
    async function () {
      const bar = page.locator(".document-bar");
      const code = page.locator(".cm-content");
      const diagram = String.raw`\begin{tikzcd}A \arrow[r] & B\end{tikzcd}`;
      await code.fill(diagram);
      const quiver = page.frameLocator('iframe[title="Quiver diagram editor"]');
      await expect(quiver.locator(".vertex")).toHaveCount(2, { timeout: 30_000 });
      await expect(quiver.locator('.toolbar .action[data-name="undo"]')).toHaveCount(0);
      await expect(quiver.locator('.toolbar .action[data-name="redo"]')).toHaveCount(0);

      await quiver.locator(".vertex").nth(1).click();
      const label = quiver.locator(".label-input");
      await label.click();
      await page.keyboard.press("Control+A");
      await label.pressSequentially("Typed", { delay: 150 });
      await expect.poll(() => code.innerText(), { message: "The Quiver label did not reach the source" }).toContain("Typed");
      const relabelled = await code.innerText();
      await expect(bar.getByRole("button", { name: "Undo", exact: true })).toBeEnabled();

      await page.keyboard.press("Escape");
      await page.keyboard.press("Control+z");
      await expect.poll(() => code.innerText(), { message: "Quiver's Undo did not take back the whole label" }).toBe(diagram);
      await expect(quiver.locator(".vertex").nth(1)).toContainText("B");
      await expect(bar.getByRole("button", { name: "Redo", exact: true })).toBeEnabled();
      await page.keyboard.press("Control+Shift+z");
      await expect.poll(() => code.innerText(), { message: "Quiver's Redo did not restore the label" }).toBe(relabelled);
      await expect(bar.getByRole("button", { name: "Redo", exact: true })).toBeDisabled();

      await bar.getByRole("button", { name: "Undo", exact: true }).click();
      await expect.poll(() => code.innerText(), { message: "The document's Undo took back only part of the label" }).toBe(diagram);
    },
  );

  story({}, "a touchpad pinch that the desktop shell reports zooms Quiver by its ratio", async function () {
    await page.locator(".cm-content").fill(String.raw`\begin{tikzcd}A \arrow[r] & B\end{tikzcd}`);
    const quiver = page.frameLocator('iframe[title="Quiver diagram editor"]');
    await expect(quiver.locator(".vertex")).toHaveCount(2, { timeout: 30_000 });
    const frame = await layoutBox(page.locator('iframe[title="Quiver diagram editor"]'));
    const place = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };
    const gap = async () => {
      const [first, second] = await quiver
        .locator(".vertex")
        .evaluateAll((vertices) => vertices.map((vertex) => vertex.getBoundingClientRect().x));
      return second - first;
    };
    const opened = await gap();
    for (const ratio of [1.25, 1.2, 4 / 3]) {
      await touchpadPinch({ ratio, ...place });
    }
    await expect
      .poll(async () => (await gap()) / opened, { message: "The pinch did not zoom Quiver to twice its size" })
      .toBeCloseTo(2, 2);
    await touchpadPinch({ ratio: 0.5, ...place });
    await expect.poll(async () => (await gap()) / opened, { message: "The pinch did not zoom Quiver back" }).toBeCloseTo(1, 2);
  });

  async function addQuiverVertex(at: { x: number; y: number }): Promise<void> {
    const focusPoint = page.frameLocator('iframe[title="Quiver diagram editor"]').locator(".focus-point");
    await page.mouse.click(at.x, at.y);
    await expect(focusPoint, "The press was not on an empty cell of Quiver").toHaveClass(/revealed/);
    await page.mouse.click(at.x, at.y);
  }

  story({}, "the first vertex that presses add in the Quiver view reaches the source", async function () {
    const code = page.locator(".cm-content");
    await code.fill(String.raw`\begin{tikzcd}A \arrow[r] & B\end{tikzcd}`);
    const quiver = page.frameLocator('iframe[title="Quiver diagram editor"]');
    await expect(quiver.locator(".vertex")).toHaveCount(2, { timeout: 30_000 });
    const box = await layoutBox(page.locator('iframe[title="Quiver diagram editor"]'));
    await addQuiverVertex({ x: box.x + box.width * 0.75, y: box.y + box.height * 0.75 });
    await expect(quiver.locator(".vertex")).toHaveCount(3);
    await expect
      .poll(() => code.innerText(), { message: "The vertex that Quiver shows did not reach the source" })
      .toContain(String.raw`\bullet`);
  });

  story({}, "Undo after a label and a new vertex in Quiver takes back only the vertex", async function () {
    const bar = page.locator(".document-bar");
    const code = page.locator(".cm-content");
    await code.fill(String.raw`\begin{tikzcd}A \arrow[r] & B\end{tikzcd}`);
    const quiver = page.frameLocator('iframe[title="Quiver diagram editor"]');
    await expect(quiver.locator(".vertex")).toHaveCount(2, { timeout: 30_000 });
    await quiver.locator(".vertex").nth(1).click();
    const label = quiver.locator(".label-input");
    await label.click();
    await page.keyboard.press("Control+A");
    await label.pressSequentially("Typed", { delay: 150 });
    await expect.poll(() => code.innerText(), { message: "The Quiver label did not reach the source" }).toContain("Typed");
    await page.keyboard.press("Escape");
    const box = await layoutBox(page.locator('iframe[title="Quiver diagram editor"]'));
    await addQuiverVertex({ x: box.x + box.width * 0.75, y: box.y + box.height * 0.75 });
    await expect(quiver.locator(".vertex")).toHaveCount(3);
    await expect
      .poll(() => code.innerText(), { message: "The vertex that Quiver shows did not reach the source" })
      .toContain(String.raw`\bullet`);

    await bar.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(() => code.innerText(), { message: "Undo did not take back the vertex" }).not.toContain(String.raw`\bullet`);
    assert.ok((await code.innerText()).includes("Typed"), "Undo took back the label together with the vertex");
    await expect(quiver.locator(".vertex")).toHaveCount(2);
  });

  story(
    { initialPage: "blank" },
    "a press in the Quiver view closes the title menu and places nothing",
    async function () {
      await page.goto(url);
      await editorReady(page);
      const file = barMenu("title");
      await file.button.click();
      await barMenuItem("New tikzcd").click();
      const quiver = page.locator('iframe[title="Quiver diagram editor"]');
      await expect(quiver).toBeVisible({ timeout: 30_000 });
      const focusPoint = page.frameLocator('iframe[title="Quiver diagram editor"]').locator(".focus-point");
      await expect(focusPoint).not.toHaveClass(/revealed/);
      await file.button.click();
      await expect(file.list).toBeVisible();
      const box = await layoutBox(quiver);
      const cell = { x: box.x + box.width * 0.75, y: box.y + box.height * 0.75 };
      await page.mouse.click(cell.x, cell.y);
      await expect(file.list, "The title menu stayed open after a press in the Quiver view").toHaveCount(0);
      await expect(focusPoint, "The press that closed File also showed Quiver's focus point").not.toHaveClass(
        /revealed/,
      );
      await page.mouse.click(cell.x, cell.y);
      await expect(focusPoint, "A press on an empty cell did not show Quiver's focus point").toHaveClass(/revealed/);
    },
  );

  story(
    { initialPage: "blank" },
    "a press on a control of Quiver closes the title menu, and the control acts",
    async function () {
      await page.goto(url);
      await editorReady(page);
      const file = barMenu("title");
      await file.button.click();
      await barMenuItem("New tikzcd").click();
      await expect(page.locator('iframe[title="Quiver diagram editor"]')).toBeVisible({ timeout: 30_000 });
      const grid = page
        .frameLocator('iframe[title="Quiver diagram editor"]')
        .locator('button.action[data-name="hide-grid"]');
      await expect(grid.locator(".name")).toHaveText("Hide grid");
      await file.button.click();
      await expect(file.list).toBeVisible();
      await grid.click();
      await expect(file.list, "The title menu stayed open after a press on a control of Quiver").toHaveCount(0);
      await expect(grid.locator(".name"), "The control that took the closing press did not act").toHaveText(
        "Show grid",
      );
    },
  );
});
