import { strict as assert } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "@playwright/test";
import {
  barMenuItem,
  chooseFile,
  copyTikz,
  diagramPath,
  fileMenu,
  page,
  saveNextTo,
  shareMenu,
  startServer,
  url,
  useNativeFiles,
  workbench,
} from "./native-files-story";
import { editorDebug, editorReady, emptyCanvasGesture, pasteCode } from "./tablet";

describe("standalone native file workflow", function () {
  useNativeFiles("files-session");

  it("carries one authored file through drawing, undo, redo, a view switch, copy, export, a restart, and further editing", async function () {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const directory = await mkdtemp(join(tmpdir(), "workbench-session-"));
    const filePath = join(directory, "session.tikz");
    const authored = String.raw`\begin{tikzpicture}
% a comment the editor must keep
\pgfmathsetmacro{\side}{2}
\foreach \k in {0,1,2} { \draw[blue] (\k,0) rectangle ++(\side/2,1); }
\draw[->, thick] (0,-1) -- (4,-1) node[right] {$x$};
\end{tikzpicture}`;
    const frame = page.frameLocator('iframe[title="TikZ visual editor"]');
    const copiedSource = async () => {
      await copyTikz();
      return page.evaluate(() => navigator.clipboard.readText());
    };
    const onDisk = () => readFile(filePath, "utf8");
    const strokes = (source: string) => (source.match(/^[ \t]*% workbench-ink:/gm) ?? []).length;
    /**
     * One stroke on canvas that no tool rail, control or drawing covers; the canvas itself then holds `count` strokes.
     * Each stroke runs 40 px below the last, because a stroke that starts at another's end attaches to it there.
     */
    const draw = async (count: number) => {
      await editorReady(page);
      const path = await emptyCanvasGesture(
        frame,
        [0, 50, 100].map((x) => ({ x, y: 0.3 * x + 40 * (count - 1) })),
      );
      await page.mouse.move(path[0].x, path[0].y);
      await page.mouse.down();
      await page.mouse.move(path[2].x, path[2].y, { steps: 12 });
      await page.mouse.up();
      await expect
        .poll(async () => strokes((await editorDebug(page)).source), { message: `the canvas holds ${count} strokes` })
        .toBe(count);
    };
    const undo = () => page.locator(".document-bar").getByRole("button", { name: "Undo", exact: true }).click();
    const redo = () => page.locator(".document-bar").getByRole("button", { name: "Redo", exact: true }).click();
    const exportSvg = async (name: string) => {
      saveNextTo(join(directory, `${name}.svg`));
      await shareMenu().click();
      await barMenuItem("SVG…").click();
      await chooseFile(`session-${name}`);
      await expect.poll(() => existsSync(diagramPath)).toBe(true);
      const svg = await readFile(diagramPath, "utf8");
      assert.match(svg, /<svg[\s\S]*<\/svg>/);
      return svg;
    };

    await page.request.post(`${url}api/new`, { data: "tikzpicture" });
    await page.goto(url);
    await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
    await pasteCode(page, authored);
    saveNextTo(filePath);
    await fileMenu().click();
    await barMenuItem("Save As…").click();
    await chooseFile("save");
    await expect.poll(() => existsSync(filePath)).toBe(true);
    await expect.poll(onDisk).toBe(authored);
    const authoredPicture = await exportSvg("authored");
    await editorReady(page);
    const authoredElements = await frame.locator("[data-source-id]").count();

    await draw(1);
    await expect.poll(async () => strokes(await onDisk()), { message: "the stroke is autosaved" }).toBe(1);
    const drawn = await onDisk();
    assert.equal(strokes(drawn), 1);
    for (const line of authored.split("\n")) {
      assert.ok(drawn.includes(line), `The drawn file lost the authored line ${line}:\n${drawn}`);
    }
    const drawnElements = authoredElements + 1;
    await expect(frame.locator("[data-source-id]")).toHaveCount(drawnElements);

    await undo();
    await expect.poll(onDisk, { message: "Undo restores the authored file" }).toBe(authored);
    await redo();
    await expect.poll(onDisk, { message: "Redo restores the drawn file" }).toBe(drawn);

    await page.getByRole("button", { name: "Preview: right sidebar", exact: true }).click();
    await page.getByRole("button", { name: "Canvas: right sidebar", exact: true }).click();
    await editorReady(page);
    await expect(frame.locator("[data-source-id]")).toHaveCount(drawnElements);
    await expect.poll(copiedSource, { message: "the view switch keeps the source" }).toBe(drawn);
    assert.equal(await onDisk(), drawn);

    const drawnPicture = await exportSvg("drawn");
    assert.notEqual(drawnPicture, authoredPicture, "The export does not show the drawn stroke");
    assert.equal(await onDisk(), drawn);
    await expect(page.locator(".tikz-standalone-status")).toHaveText("Saved");

    await page.goto("about:blank");
    await workbench.stop();
    await startServer();
    await page.goto(url);
    await expect(fileMenu()).toHaveText("session.tikz");
    await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
    await expect.poll(copiedSource, { message: "the reopened session has the file's source" }).toBe(drawn);
    await editorReady(page);
    await expect(frame.locator("[data-source-id]")).toHaveCount(drawnElements);
    await draw(2);
    await expect.poll(async () => strokes(await onDisk()), { message: "the second stroke is autosaved" }).toBe(2);
    const continued = await onDisk();
    assert.ok(continued.includes(drawn.slice(0, drawn.lastIndexOf("\\end{tikzpicture}"))), `The first stroke changed:\n${continued}`);
    await undo();
    await expect.poll(onDisk, { message: "Undo in the new session restores the reopened file" }).toBe(drawn);
    await expect(page.locator(".tikz-standalone-status")).toHaveText("Saved");
  });
});
