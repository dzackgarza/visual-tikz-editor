import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import { BEHAVIOUR_VIEWPORTS, editorReady, pasteCode, stableCenter, TabletInput } from "./tablet";
import { context, copyTikz, page, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  it("copies the completed Quiver edit immediately after switching to rendered view", async function () {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await pasteCode(page, String.raw`\begin{tikzcd}A \arrow[r] & B\end{tikzcd}`);
    const frame = page.frameLocator('iframe[title="Quiver diagram editor"]');
    await frame.locator(".vertex").nth(1).click();
    await frame.locator(".label-input").evaluate(async (input: HTMLInputElement) => {
      input.value = "ClipboardFinal";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      const shell = window.parent.document;
      const buttons = [...shell.querySelectorAll("button")];
      buttons.find((button) => button.getAttribute("aria-label") === "Preview: right sidebar")!.click();
      buttons.find((button) => button.getAttribute("aria-label") === "Share and Export")!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      [...shell.querySelectorAll<HTMLElement>('.document-bar [role="menuitem"]')]
        .find((item) => item.textContent?.trim() === "Copy TikZ")!
        .click();
    });
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain("ClipboardFinal");
    const newer = String.raw`\begin{tikzcd}NewerAuthored \arrow[r] & Source\end{tikzcd}`;
    await pasteCode(page, newer);
    await copyTikz();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(newer);
  });

  for (const width of [1280, 768]) {
    story(
      { viewport: { width, height: 1024 } },
      `edits a Quiver diagram and retains source and selection across views at ${width}px`,
      async function () {
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const authored = String.raw`\begin{tikzcd}A \arrow[r, "f"] & B\end{tikzcd}`;
        await pasteCode(page, authored);
        await expect(
          page.getByRole("button", { name: "Quiver: right sidebar", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        await editorReady(page);
        await page.getByRole("button", { name: "Preview: right sidebar", exact: true }).click();
        await expect(page.locator(".tikz-view-status")).toContainText("Up to date", {
          timeout: 30000,
        });
        assert.equal(await page.locator(".cm-content").innerText(), authored);
        await page.getByRole("button", { name: "Quiver: right sidebar", exact: true }).click();
        if (width === 768) {
          await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        }
        const frame = page.frameLocator('iframe[title="Quiver diagram editor"]');
        await frame.locator(".vertex").nth(1).click();
        await frame.locator(".label-input").fill("C");
        await expect(page.locator(".cm-content")).toContainText("C");
        await page.getByRole("button", { name: "Preview: right sidebar", exact: true }).click();
        await expect(page.locator(".tikz-view-status")).toContainText("Up to date", {
          timeout: 30000,
        });
        await page.screenshot({ path: `test-results/workbench/quiver-render-${width}.png` });
        await page.getByRole("button", { name: "Quiver: right sidebar", exact: true }).click();
        await expect(frame.locator(".label-input")).toHaveValue("C");
        await frame.locator(".label-input").press("Control+z");
        await expect(frame.locator(".vertex").nth(1)).toContainText("B");
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `carries one Quiver diagram through two relabelled vertices, a TeX compile, view switches, and the whole history in ${tablet.name}`,
      async function () {
        const authored = String.raw`\begin{tikzcd}A \arrow[r, "f"] & B\end{tikzcd}`;
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, authored);
        await expect(page.getByRole("button", { name: "Quiver: right sidebar", exact: true })).toHaveAttribute("aria-pressed", "true");
        const code = () => page.locator(".cm-content").innerText();
        const frame = page.frameLocator('iframe[title="Quiver diagram editor"]');
        const input = await TabletInput.attach(page);
        const vertex = (index: number) => frame.locator(".vertex").nth(index);
        await expect(vertex(1)).toContainText("B");
        const relabel = async (index: number, label: string) => {
          await input.touch([await stableCenter(vertex(index))]);
          await frame.locator(".label-input").fill(label);
          await expect.poll(code).toContain(label);
          return code();
        };
        const first = await relabel(1, "C");
        const second = await relabel(0, "D");
        assert.match(second, /^\\begin\{tikzcd\}\s*D & C\s*\\arrow\["f", from=1-1, to=1-2\]\s*\\end\{tikzcd\}$/);

        await page.getByRole("button", { name: "Preview: right sidebar", exact: true }).click();
        await expect(page.locator(".tikz-view-status")).toContainText("Up to date", { timeout: 40000 });
        assert.equal(await code(), second);
        await page.getByRole("button", { name: "Quiver: right sidebar", exact: true }).click();
        await expect(vertex(0)).toContainText("D");
        await expect(vertex(1)).toContainText("C");

        const bar = page.locator(".document-bar");
        const press = async (name: "Undo" | "Redo", message: string, restored: (text: string) => boolean) => {
          await input.touch([await stableCenter(bar.getByRole("button", { name, exact: true }))]);
          await expect.poll(async () => restored(await code()), { message }).toBe(true);
        };
        await press("Undo", "Undo did not restore the first relabel", (text) => text === first);
        await press("Undo", "Undo did not restore the authored bytes", (text) => text === authored);
        await expect(vertex(1)).toContainText("B");
        await press("Redo", "Redo did not restore the first relabel", (text) => text === first);
        await press("Redo", "Redo did not restore the second relabel", (text) => text === second);
        await expect(vertex(0)).toContainText("D");
      },
    );
  }
});
