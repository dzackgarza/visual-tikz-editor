import { strict as assert } from "node:assert";
import { expect, type Locator } from "@playwright/test";
import {
  BEHAVIOUR_VIEWPORTS,
  editorDebug,
  editorFrame,
  editorReady,
  fitDiagram,
  pasteCode,
  stableCenter,
  strokePoint,
  TabletInput,
} from "./tablet";
import { chooseTool, documentPanelButton, page, sidePanel, story, useWorkbench } from "./workbench-story";

describe("standalone workbench host boundary", function () {
  useWorkbench();

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `saves and applies an authored style by name after reopening in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\begin{tikzpicture}
        \draw[red,line width=2pt,xshift=1cm] (0,0) -- (4,0);
        \draw (0,2) -- (4,2);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        const tap = async (locator: Locator) => input.touch([await stableCenter(locator)]);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        const first = frame.locator('svg [data-source-id="path:0"]').first();
        await input.penStroke([await strokePoint(page, first, 0.3)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:0"]);
        await tap(documentPanelButton("Properties"));
        const properties = sidePanel(frame, "Properties");
        await properties.getByLabel("Style name", { exact: true }).fill("accent line");
        await tap(properties.getByRole("button", { name: "Save style" }));
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/accent line\/\.style=\{red,\s*line width=2pt\}/);
        const saved = (await editorDebug(page)).source;
        assert.match(saved, /\\draw\[xshift=1cm,\s*accent line\] \(0,0\) -- \(4,0\)/);
        const second = frame.locator('svg [data-source-id="path:1"]').first();
        await input.penStroke([await strokePoint(page, second, 0.3)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:1"]);
        await tap(properties.getByRole("button", { name: "Apply accent line" }));
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/\\draw\[accent line\] \(0,2\)/);
        const source = (await editorDebug(page)).source;
        assert.match(source, /\\draw\[accent line\] \(0,2\) -- \(4,2\)/);
        await page.reload();
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, source);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await editorReady(page);
        const reopened = editorFrame(page);
        await expect(reopened.locator('svg [data-source-id="path:0"]').first()).toHaveAttribute("stroke", "#ff0000");
        await expect(reopened.locator('svg [data-source-id="path:1"]').first()).toHaveAttribute("stroke", "#ff0000");
        await expect.poll(async () => (await editorDebug(page)).source).toBe(source);
        await fitDiagram(reopened, input);
        await chooseTool(reopened, input, "Lasso");
        await input.penStroke([await strokePoint(page, reopened.locator('svg [data-source-id="path:1"]').first(), 0.3)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toEqual(["path:1"]);
        await tap(documentPanelButton("Properties"));
        await expect(sidePanel(reopened, "Properties").getByRole("button", { name: "Apply accent line" })).toBeVisible();
      },
    );
  }

  for (const tablet of BEHAVIOUR_VIEWPORTS) {
    story(
      { viewport: tablet },
      `lists named styles from the preamble, figure, and picture body in ${tablet.name}`,
      async function () {
        await editorReady(page);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        await pasteCode(page, String.raw`\tikzset{outer/.style={blue}}
        \begin{tikzpicture}[middle/.style={red}]
        \tikzset{inner/.style={green}}
        \draw (0,0) -- (4,0);
        \end{tikzpicture}`);
        await page.getByRole("button", { name: "Code: left sidebar", exact: true }).click();
        const frame = editorFrame(page);
        const input = await TabletInput.attach(page);
        await fitDiagram(frame, input);
        await chooseTool(frame, input, "Lasso");
        const path = frame.locator('svg [data-source-id^="path:"]').first();
        await input.penStroke([await strokePoint(page, path, 0.3)]);
        await expect.poll(async () => (await editorDebug(page)).selection).toHaveLength(1);
        await input.touch([await stableCenter(documentPanelButton("Properties"))]);
        const properties = sidePanel(frame, "Properties");
        for (const name of ["outer", "middle", "inner"]) {
          await expect(properties.getByRole("button", { name: `Apply ${name}` })).toBeVisible();
        }
        await input.touch([await stableCenter(properties.getByRole("button", { name: "Apply outer" }))]);
        await expect.poll(async () => (await editorDebug(page)).source).toMatch(/\\draw\[outer\]/);
        await expect(path).toHaveAttribute("stroke", "#0000ff");
      },
    );
  }
});
