import { strict as assert } from "node:assert";
import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { z } from "zod";
import {
  BEHAVIOUR_VIEWPORTS,
  editorFrame,
  editorReady,
  emptyCanvasGesture,
  layoutBox,
  pasteCode,
  stableCenter,
  storyScreenshot,
  TabletInput,
  zoomReadout,
} from "./tablet";
import {
  barMenu,
  barMenuItem,
  chooseTool,
  documentPath,
  lastPath,
  page,
  serveWorkbench,
  story,
  url,
  useWorkbench,
  workbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  story(
    { initialPage: "blank", document: "" },
    "the first stroke on an empty file, its Undo and its Redo keep the view",
    async function () {
      await page.goto(url);
      const frame = page.frameLocator('iframe[title="TikZ visual editor"]');
      const viewport = frame.locator('[data-canvas-viewport="true"]');
      await expect(viewport, "The canvas did not open on the empty file").toBeVisible({ timeout: 30_000 });
      await editorReady(page);
      const zoom = zoomReadout(frame);
      await expect(zoom, "The empty file does not open at printed size").toHaveText("100 %");
      await chooseTool(frame, "mouse", "Pen");
      const box = await layoutBox(viewport);
      const from = { x: box.x + box.width * 0.55, y: box.y + box.height * 0.3 };
      const to = { x: from.x + 90, y: from.y + 25 };
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 12 });
      await page.mouse.up();
      await expect
        .poll(() => readFile(documentPath!, "utf8"), { message: "The stroke did not reach the file" })
        .toContain(String.raw`\begin{tikzpicture}`);
      await editorReady(page);
      await expect(zoom, "The first stroke changed the zoom").toHaveText("100 %");
      const drawn = await layoutBox(lastPath(frame));
      expect(Math.abs(drawn.x - from.x), "The stroke moved away from the pen across the screen").toBeLessThan(6);
      expect(Math.abs(drawn.y - from.y), "The stroke moved away from the pen down the screen").toBeLessThan(6);
      expect(Math.abs(drawn.width - 90), "The stroke on the screen is not as wide as the gesture").toBeLessThan(6);
      const bar = page.locator(".document-bar");
      await bar.getByRole("button", { name: "Undo", exact: true }).click();
      await expect.poll(() => readFile(documentPath!, "utf8"), { message: "Undo did not empty the file" }).toBe("");
      await editorReady(page);
      await expect(zoom, "Undo of the first stroke changed the zoom").toHaveText("100 %");
      await bar.getByRole("button", { name: "Redo", exact: true }).click();
      await expect
        .poll(() => readFile(documentPath!, "utf8"), { message: "Redo did not bring the stroke back" })
        .toContain(String.raw`\begin{tikzpicture}`);
      await editorReady(page);
      await expect(zoom, "Redo of the first stroke changed the zoom").toHaveText("100 %");
      const redone = await layoutBox(lastPath(frame));
      expect(Math.abs(redone.x - drawn.x), "Redo put the stroke at another place across the screen").toBeLessThan(2);
      expect(Math.abs(redone.y - drawn.y), "Redo put the stroke at another place down the screen").toBeLessThan(2);
    },
  );

  for (const [object, statement] of [
    ["shape", String.raw`\\draw[^;\n]+;`],
    ["text", String.raw`\\node at \([^)]*\) \{first\};`],
  ] as const) {
    story(
      { initialPage: "blank", document: "" },
      `a ${object} on the canvas of an empty file makes its tikzpicture`,
      async function () {
        await page.goto(url);
        const frame = page.frameLocator('iframe[title="TikZ visual editor"]');
        const viewport = frame.locator('[data-canvas-viewport="true"]');
        await expect(viewport, "The canvas did not open on the empty file").toBeVisible({ timeout: 30_000 });
        await editorReady(page);
        const box = await layoutBox(viewport);
        const at = { x: box.x + box.width * 0.45, y: box.y + box.height * 0.4 };
        if (object === "shape") {
          await chooseTool(frame, "mouse", "Shapes");
          await page.mouse.move(at.x, at.y);
          await page.mouse.down();
          await page.mouse.move(at.x + 120, at.y + 80, { steps: 10 });
          await page.mouse.up();
        } else {
          await chooseTool(frame, "mouse", "Text");
          await page.mouse.click(at.x, at.y);
          await expect(frame.getByTestId("canvas-text-edit-textarea"), "The new text is not in edit").toBeFocused();
          await page.keyboard.type("first");
          await page.keyboard.press("Escape");
        }
        await expect
          .poll(() => readFile(documentPath!, "utf8"), {
            message: `The file is not one tikzpicture that holds the ${object}`,
          })
          .toMatch(new RegExp(String.raw`^\\begin\{tikzpicture\}\n\s*${statement}\n\\end\{tikzpicture\}\n?$`, "u"));
        await storyScreenshot(page, `empty-file-${object}`);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `recovers an untitled authored diagram after a server interruption in ${tablet.name}`,
      async function () {
        const authored = String.raw`\begin{tikzpicture}
% retain authored source through an interruption
\draw (1,2) -- (4,5);
\end{tikzpicture}`;
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, authored);
        await expect(page.locator(".tikz-standalone-status")).toContainText("Recovery saved");
        const persistentHome = workbench.configHome;
        await page.goto("about:blank");
        await workbench.stop();
        await serveWorkbench(process.env, persistentHome);
        await page.goto(url);
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await expect.poll(() => page.locator(".cm-line").evaluateAll((lines) => lines.map((line) => line.textContent).join("\n"))).toBe(authored);
        await expect(page.frameLocator('iframe[title="TikZ visual editor"]').locator("path[data-source-id]")).toHaveCount(1);
        await expect(page.locator(".tikz-standalone-status")).toContainText("Recovery saved");
      },
    );

    story(
      { viewport: tablet },
      `a start on a view-state file of an older build shows the file and the reason, and keeps the draft, in ${tablet.name}`,
      async function () {
        const authored = String.raw`\begin{tikzpicture}
% a draft that an unreadable state file must not cost
\draw (1,2) -- (4,5);
\end{tikzpicture}`;
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, authored);
        await expect(page.locator(".tikz-standalone-status")).toContainText("Recovery saved");
        const home = workbench.configHome;
        const stateDirectory = join(home, "visual-tikz-editor");
        const viewStateFile = join(stateDirectory, "view-state.json");
        const input = await TabletInput.attach(page);
        await input.touch(await emptyCanvasGesture(editorFrame(page)));
        await expect.poll(() => readdir(stateDirectory)).toContain("view-state.json");
        await page.goto("about:blank");
        await workbench.stop();
        const written = z.record(z.string(), z.record(z.string(), z.json())).parse(JSON.parse(await readFile(viewStateFile, "utf8")));
        const older = JSON.stringify(
          Object.fromEntries(
            Object.entries(written).map(([key, view]) => [
              key,
              Object.fromEntries(Object.entries(view).filter(([field]) => field !== "locked" && field !== "hidden")),
            ]),
          ),
        );
        await writeFile(viewStateFile, older);
        const recovery = await readFile(join(stateDirectory, "recovery.json"), "utf8");

        await serveWorkbench(process.env, home);
        await page.goto(url);
        const failure = page.getByRole("alert");
        await expect(failure, "the window does not name the file that cannot be read").toContainText(viewStateFile);
        await expect(failure, "the window does not name the field that the file lacks").toContainText("locked");
        await expect(page.locator('iframe[title="TikZ visual editor"]')).toHaveCount(0);
        assert.equal(await readFile(viewStateFile, "utf8"), older, "the start changed the file that it cannot read");
        assert.equal(await readFile(join(stateDirectory, "recovery.json"), "utf8"), recovery, "the start changed the draft");

        await page.goto("about:blank");
        await workbench.stop();
        await rename(viewStateFile, `${viewStateFile}.moved`);
        await serveWorkbench(process.env, home);
        await page.goto(url);
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await expect.poll(() => page.locator(".cm-line").evaluateAll((lines) => lines.map((line) => line.textContent).join("\n"))).toBe(authored);
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `starts a new tikzpicture or tikzcd by touch in ${tablet.name}`,
      async function () {
        await editorReady(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: ReturnType<typeof page.locator>) => {
          await input.touch([await stableCenter(locator)]);
        };
        for (const kind of ["tikzcd", "tikzpicture"] as const) {
          await tap(barMenu("title").button);
          await tap(barMenuItem(`New ${kind}`));
          await expect(
            page.getByRole("dialog", { name: "Save changes?" }),
            "An untouched new diagram has no changes to save",
          ).toHaveCount(0);
          await expect(
            page.locator(
              kind === "tikzcd"
                ? 'iframe[title="Quiver diagram editor"]'
                : 'iframe[title="TikZ visual editor"]',
            ),
          ).toBeVisible({ timeout: 30_000 });
          await expect(page.locator(".tikz-standalone-status")).toHaveText(
            `New ${kind} · not saved`,
          );
          await editorReady(page);
        }
      },
    );
  }
});
