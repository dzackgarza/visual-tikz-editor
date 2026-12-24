import { existsSync } from "node:fs";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type FrameLocator } from "@playwright/test";
import {
  barMenuItem,
  chooseFile,
  diagramPath,
  fileMenu,
  page,
  saveNextTo,
  startServer,
  url,
  useNativeFiles,
  workbench,
} from "./native-files-story";
import { BEHAVIOUR_VIEWPORTS, editorReady, pasteCode } from "./tablet";

describe("standalone native file workflow", function () {
  useNativeFiles("files-layers");

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    it(`a hidden, locked layer reopens hidden and locked, and the source holds only its scope with name=, in ${tablet.name}`, async function () {
      await page.setViewportSize(tablet);
      const authored = String.raw`\begin{tikzpicture}
\coordinate (anchor) at (0,0);
\begin{scope}[name=Rear]
\draw (anchor) -- (4,0);
\end{scope}
\begin{scope}[name=Front]
\draw (0,2) -- (4,2);
\end{scope}
\end{tikzpicture}`;
      saveNextTo(join(await mkdtemp(join(tmpdir(), "workbench-layer-reopen-")), "layered.tikz"));
      await page.request.post(`${url}api/new`, { data: "tikzpicture" });
      await page.goto(url);
      await editorReady(page);
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      await pasteCode(page, authored);
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      const layersButton = page.locator(".document-bar").getByRole("button", { name: "Layers", exact: true });
      const layersPanel = (frame: FrameLocator) => frame.getByRole("complementary", { name: "Layers", exact: true });
      const frame = page.frameLocator('iframe[title="TikZ visual editor"]');
      await layersButton.click();
      await layersPanel(frame).getByRole("button", { name: "Hide Rear", exact: true }).click();
      await layersPanel(frame).getByRole("button", { name: "Lock Front", exact: true }).click();
      await expect(layersPanel(frame).getByRole("button", { name: "Show Rear", exact: true })).toBeVisible();
      await expect(layersPanel(frame).getByRole("button", { name: "Unlock Front", exact: true })).toHaveAttribute("aria-pressed", "true");
      await fileMenu().click();
      await barMenuItem("Save As…").click();
      await chooseFile("save");
      await expect.poll(() => existsSync(diagramPath)).toBe(true);
      await expect.poll(() => readFile(diagramPath, "utf8")).toBe(authored);
      await page.goto("about:blank");
      await workbench.stop();
      await startServer();
      await page.goto(url);
      await expect(fileMenu()).toHaveText("layered.tikz");
      await editorReady(page);
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      await expect.poll(() => page.locator(".cm-line").evaluateAll((lines) => lines.map((line) => line.textContent).join("\n"))).toBe(authored);
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      const reopened = page.frameLocator('iframe[title="TikZ visual editor"]');
      await layersButton.click();
      const panel = layersPanel(reopened);
      await expect.poll(() => panel.getByRole("group", { name: / layer$/ }).evaluateAll((groups) => groups.map((group) => group.getAttribute("aria-label")))).toEqual(["Front layer", "Rear layer"]);
      await expect(panel.getByRole("button", { name: "Show Rear", exact: true })).toBeVisible();
      await expect(panel.getByRole("button", { name: "Unlock Front", exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(reopened.locator('svg [data-source-id^="path:"]')).toHaveCount(1);
      await expect(page.locator(".tikz-standalone-status")).toContainText("Saved");
    });
  }
});
