import { strict as assert } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "@playwright/test";
import {
  barMenuItem,
  chooseFile,
  diagramPath,
  execute,
  page,
  saveNextTo,
  shareMenu,
  url,
  useNativeFiles,
} from "./native-files-story";
import { pasteCode } from "./tablet";

describe("standalone native file workflow", function () {
  useNativeFiles("files-export");

  it("exports every authored figure as PDF, SVG, and PNG while preserving editable source", async function () {
    const directory = await mkdtemp(join(tmpdir(), "workbench-export-"));
    const authored = String.raw`\begin{tikzpicture}
\draw (0,0) -- (3,2);
\end{tikzpicture}

\begin{tikzpicture}
\draw (0,0) circle (1cm);
\end{tikzpicture}`;
    await page.request.post(`${url}api/new`, { data: "tikzpicture" });
    await page.goto(url);
    await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
    await pasteCode(page, authored);
    await expect(page.locator(".tikz-standalone-status")).toContainText("Recovery saved");
    for (const format of ["PDF", "SVG", "PNG"] as const) {
      saveNextTo(join(directory, `figures.${format.toLowerCase()}`));
      await shareMenu().click();
      await barMenuItem(`${format}…`).click();
      await chooseFile(`export-${format.toLowerCase()}`);
      const outputs = format === "PDF"
        ? [diagramPath]
        : [join(directory, `figures-1.${format.toLowerCase()}`), join(directory, `figures-2.${format.toLowerCase()}`)];
      await expect.poll(() => outputs.every((output) => existsSync(output))).toBe(true);
      for (const output of outputs) {
        const bytes = await readFile(output);
        assert.ok(bytes.length > 100, `${output} is empty`);
        if (format === "PDF") assert.equal(bytes.subarray(0, 4).toString(), "%PDF");
        if (format === "SVG") assert.match(bytes.toString(), /<svg[\s\S]*<\/svg>/);
        if (format === "PNG") assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      }
      if (format === "PDF") {
        const { stdout } = await execute("pdfinfo", [diagramPath]);
        assert.match(stdout, /^Pages:\s+2$/m);
      } else {
        assert.notDeepEqual(await readFile(outputs[0]), await readFile(outputs[1]));
      }
    }
    assert.equal(await page.locator(".cm-line").evaluateAll((lines) => lines.map((line) => line.textContent).join("\n")), authored);
    await pasteCode(page, authored.replace("(3,2)", "(4,2)"));
    await expect(page.locator(".tikz-standalone-status")).toContainText("Recovery saved");
  });

  it("exports a tikzcd that Quiver exported, with its link comment and its display-math brackets, as a one-page PDF", async function () {
    const directory = await mkdtemp(join(tmpdir(), "workbench-export-"));
    const authored = [
      "% https://q.uiver.app/#q=WzAsMixbMCwwLCJBIl0sWzEsMCwiQiJdLFswLDFdXQ==",
      String.raw`\[\begin{tikzcd}`,
      "\tA & B",
      "\t" + String.raw`\arrow[from=1-1, to=1-2]`,
      String.raw`\end{tikzcd}\]`,
    ].join("\n");
    await page.request.post(`${url}api/new`, { data: "tikzcd" });
    await page.goto(url);
    await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
    await pasteCode(page, authored);
    await expect(page.locator(".tikz-standalone-status")).toContainText("Recovery saved");
    saveNextTo(join(directory, "diagram.pdf"));
    const answer = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/export");
    await shareMenu().click();
    await barMenuItem("PDF…").click();
    const first = await Promise.race([
      answer.then((response) => response.status()),
      new Promise<"file chooser">((resolve) => setTimeout(() => resolve("file chooser"), 3000)),
    ]);
    assert.equal(first, "file chooser", "The host refused the export before it opened the file chooser");
    await chooseFile("export-quiver-pdf");
    assert.equal((await answer).status(), 200);
    const { stdout } = await execute("pdfinfo", [diagramPath]);
    assert.match(stdout, /^Pages:\s+1$/m);
    assert.equal(await page.locator(".cm-line").evaluateAll((lines) => lines.map((line) => line.textContent).join("\n")), authored);
  });
});
