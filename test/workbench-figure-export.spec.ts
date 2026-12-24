import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import { canvasSnapshot } from "./canvas-snapshot";
import { editorDebug, editorFrame, editorReady, pasteCode } from "./tablet";
import {
  author,
  barMenu,
  chooseTool,
  context,
  copyTikz,
  documentPanelButton,
  page,
  story,
  url,
  useWorkbench,
} from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  story(
    {},
    "matches compiled geometry for filled primitives and transformed curves",
    async function () {
      const examples = [
        String.raw`\begin{tikzpicture}\fill[blue] (0,0) rectangle (3,2);\fill[red] (4,1) circle (.5cm);\end{tikzpicture}`,
        String.raw`\begin{tikzpicture}\begin{scope}[rotate=25]\fill[blue] (0,0) ellipse (2cm and 1cm);\end{scope}\fill[red] (3,1) rectangle (4,2);\end{tikzpicture}`,
      ];
      for (const authored of examples) {
        await page.goto(url);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await author(authored);
        const visualSvg = (await canvasSnapshot()).svg;
        await page.getByRole("button", { name: "Preview: right sidebar", exact: true }).click();
        await expect(page.locator(".tikz-view-status")).toContainText("Up to date", {
          timeout: 40000,
        });
        const compiledUri = await page.locator(".tikz-figure-viewer-source").getAttribute("src");
        assert.ok(compiledUri !== null);
        const difference = await page.evaluate(
          async ({ visualSvg, compiledUri }) => {
            const masks: number[][] = [];
            const aspectRatios: number[] = [];
            for (const uri of [
              `data:image/svg+xml;charset=utf-8,${encodeURIComponent(visualSvg)}`,
              compiledUri,
            ]) {
              const image = new Image();
              image.src = uri;
              await image.decode();
              const canvas = document.createElement("canvas");
              canvas.width = canvas.height = 512;
              const context = canvas.getContext("2d")!;
              const scale = Math.min(512 / image.naturalWidth, 512 / image.naturalHeight);
              context.drawImage(
                image,
                0,
                0,
                image.naturalWidth * scale,
                image.naturalHeight * scale,
              );
              const pixels = context.getImageData(0, 0, 512, 512).data;
              const mask = Array.from({ length: 512 * 512 }, (_, i) => {
                const r = pixels[i * 4],
                  g = pixels[i * 4 + 1],
                  b = pixels[i * 4 + 2];
                return pixels[i * 4 + 3] < 128
                  ? 0
                  : r > 150 && g < 80 && b < 80
                    ? 1
                    : b > 150 && r < 80 && g < 80
                      ? 2
                      : 0;
              });
              const occupied = mask.flatMap((value, i) => (value ? [i] : []));
              if (occupied.length === 0) {
                throw new Error("The rendered diagram has no expected coloured geometry");
              }
              let left = 511,
                right = 0,
                top = 511,
                bottom = 0;
              for (const i of occupied) {
                left = Math.min(left, i % 512);
                right = Math.max(right, i % 512);
                top = Math.min(top, Math.floor(i / 512));
                bottom = Math.max(bottom, Math.floor(i / 512));
              }
              aspectRatios.push((right - left) / (bottom - top));
              masks.push(
                Array.from({ length: 128 * 128 }, (_, i) => {
                  const x = Math.round(left + ((i % 128) * (right - left)) / 127);
                  const y = Math.round(top + (Math.floor(i / 128) * (bottom - top)) / 127);
                  return mask[y * 512 + x];
                }),
              );
            }
            const [visual, compiled] = masks;
            return {
              shape: visual.filter((value, i) => value !== compiled[i]).length / visual.length,
              aspect: Math.abs(aspectRatios[0] / aspectRatios[1] - 1),
            };
          },
          { visualSvg, compiledUri },
        );
        assert.ok(
          difference.shape < 0.03,
          `Visual and compiled coloured geometry differ at ${difference.shape * 100}% of normalized pixels`,
        );
        assert.ok(
          difference.aspect < 0.03,
          `Visual and compiled aspect ratios differ by ${difference.aspect * 100}%`,
        );
      }
    },
  );

  story(
    { initialPage: "blank" },
    "starts cold and edits math-labelled geometry without external assets",
    async function () {
      const external: string[] = [];
      await context.route("**/*", (route) => {
        if (new URL(route.request().url()).origin === new URL(url).origin) {
          return route.continue();
        }
        external.push(route.request().url());
        return route.abort();
      });
      await page.goto(url);
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      await editorReady(page);
      await pasteCode(page, String.raw`\begin{tikzpicture}
      \node at (0,0) {$x^2$};
      \draw[blue] (0,0) rectangle (2,1);
      \end{tikzpicture}`);
      const frame = page.frameLocator('iframe[title="TikZ visual editor"]');
      await expect(frame.locator('[data-canvas-viewport="true"]')).toBeVisible();
      await expect.poll(() => frame.locator("[data-source-id]").count()).toBeGreaterThan(1);
      await editorReady(page);
      await chooseTool(frame, "mouse", "Pen");
      const box = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
      await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.3);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.55 + 90, box.y + box.height * 0.3 + 25, {
        steps: 12,
      });
      await page.mouse.up();
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await copyTikz();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toMatch(/workbench-ink:/);
      await expect(frame.locator("[data-source-id]")).not.toHaveCount(0);
      assert.deepEqual(external, []);
    },
  );

  story(
    { viewport: { width: 768, height: 1024 } },
    "opens a tablet canvas, shows Code and Properties one at a time, and copies the source",
    async function () {
      await editorReady(page);
      const sourcePane = page.locator(".cm-content");
      await expect(sourcePane).toBeHidden();
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      const source = String.raw`\begin{tikzpicture}
% Keep this authored comment.
\draw[blue] (0,0) circle (1cm);
\end{tikzpicture}`;
      await pasteCode(page, source);
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      const frame = editorFrame(page);
      await documentPanelButton("Properties").click();
      await expect(frame.getByRole("complementary", { name: "Properties" })).toBeVisible();
      await page.screenshot({ path: "test-results/workbench/tablet-properties.png" });
      await expect(sourcePane).toBeHidden();
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      assert.equal(await sourcePane.innerText(), source);
      await expect(frame.getByRole("complementary", { name: "Properties" }), "Properties stayed open beside Code").toHaveCount(0);
      await documentPanelButton("Properties").click();
      await expect(frame.getByRole("complementary", { name: "Properties" })).toBeVisible();
      await expect(sourcePane, "Code stayed open beside Properties").toBeHidden();
      await frame.getByRole("button", { name: "Close properties", exact: true }).click();
      await expect(frame.getByRole("complementary", { name: "Properties" })).toHaveCount(0);
      await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const writes: string[] = [];
      page.on("request", (request) => {
        if (request.method() !== "GET") {
          writes.push(request.url());
        }
      });
      await copyTikz();
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(source);
      assert.deepEqual(
        writes.filter((url) => !/\/api\/(preferences|view-state|log)$/.test(new URL(url).pathname)),
        [],
      );
      await sourcePane.press("Control+z");
      await expect(sourcePane).not.toHaveText(source);
    },
  );

  story(
    {},
    "keeps exported clipping local to each independently edited diagram",
    async function () {
      const exports: string[] = [];
      for (const source of [
        String.raw`\begin{tikzpicture}\clip (0,0) circle (.5);\fill[red] (-1,-1) rectangle (1,1);\end{tikzpicture}`,
        String.raw`\begin{tikzpicture}\clip (0,0) rectangle (1,1);\fill[blue] (-1,-1) rectangle (1,1);\end{tikzpicture}`,
      ]) {
        await page.goto(url);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await author(source);
        const accepted = await canvasSnapshot();
        assert.equal(accepted.source, source);
        exports.push(accepted.svg);
      }
      await page.goto(`${url}svg-viewer.html`);
      for (const svg of exports) {
        await page.getByLabel("Exported SVG", { exact: true }).fill(svg);
        await page.getByRole("button", { name: "Append diagram" }).click();
      }
      const owners = await page.locator("figure").evaluateAll((figures) =>
        figures.map((figure) => {
          const clipped = figure.querySelector("[clip-path]")!;
          const reference = /^url\(#(.+)\)$/.exec(clipped.getAttribute("clip-path")!)![1];
          return document.getElementById(reference)!.closest("figure") === figure;
        }),
      );
      assert.deepEqual(owners, [true, true]);
    },
  );

  story(
    { resources: "standalone/public" },
    "exports an image resource that renders outside its document while offline",
    async function () {
      await author(String.raw`\begin{tikzpicture}
\node[inner sep=0pt] at (0,0) {\includegraphics[width=4cm]{image-resource.svg}};
\end{tikzpicture}`);
      const exported = await canvasSnapshot();
      await page.goto(`${url}svg-viewer.html`);
      await context.setOffline(true);
      await page.getByLabel("Exported SVG", { exact: true }).fill(exported.svg);
      await page.getByRole("button", { name: "Append diagram" }).click();
      const href = await page.locator("figure image").getAttribute("href");
      assert.ok(
        href !== null && href.startsWith("data:image/svg+xml;base64,"),
        "The export must own the image bytes",
      );
      const loaded = await page.evaluate(async (data) => {
        const image = new Image();
        image.src = data!;
        await image.decode();
        return [image.naturalWidth, image.naturalHeight];
      }, href);
      assert.deepEqual(loaded, [120, 60]);
    },
  );

  it("keeps file ownership in the standalone host", async function () {
    await expect(
      page
        .frameLocator('iframe[title="TikZ visual editor"]')
        .getByRole("menuitem", { name: "File", exact: true }),
    ).toBeHidden();
    await expect(barMenu("title").button).toBeVisible();
  });

  it("copies a just-finished canvas edit before the throttled source notification", async function () {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const frame = page.frameLocator('iframe[title="TikZ visual editor"]');
    const box = (await frame.locator('[data-canvas-viewport="true"]').boundingBox())!;
    await page.mouse.move(box.x + box.width / 3, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 3 + 110, box.y + box.height / 2 + 25, { steps: 12 });
    await page.mouse.up();
    await copyTikz();
    await expect(page.locator(".cm-content")).toContainText("workbench-ink:");
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain("workbench-ink-end:");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(copied, (await editorDebug(page)).source);
  });
});
