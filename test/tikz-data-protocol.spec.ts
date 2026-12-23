import { strict as assert } from "node:assert";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveTikzDataDir, tikzRenderProtocolVersion } from "@dzack/tikz-render/tikz-render";

describe("shared TikZ data protocol", function () {
  it("accepts the executable v4 protocol header without a utility file", async function () {
    const home = await mkdtemp(join(tmpdir(), "tikz-default-home-"));
    const tree = join(home, ".pandoc");
    const filter = join(tree, "filters", "tikzcd.lua");
    try {
      await mkdir(join(tree, "filters"), { recursive: true });
      await writeFile(
        filter,
        "local ZETTLR_TIKZ_RENDER_PROTOCOL = 4\nlocal system = require 'pandoc.system'\n",
      );
      assert.equal(resolveTikzDataDir(tree, home), tree);
      assert.equal(resolveTikzDataDir("", home), tree);
      assert.equal(tikzRenderProtocolVersion(tree), 4);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it("accepts legacy and executable protocol markers after a preamble with CRLF", async function () {
    const home = await mkdtemp(join(tmpdir(), "tikz-legacy-home-"));
    const tree = join(home, "explicit-data");
    const filter = join(tree, "filters", "tikzcd.lua");
    try {
      await mkdir(join(tree, "filters"), { recursive: true });
      for (const prefix of ["--", "local"]) {
        await writeFile(
          filter,
          "-- fixture\r\n" + prefix + " ZETTLR_TIKZ_RENDER_PROTOCOL\t=\t4 \r\n",
        );
        assert.equal(tikzRenderProtocolVersion(tree), 4);
        assert.equal(resolveTikzDataDir(tree, home), tree);
      }
      await writeFile(filter, "-- fixture\r\n-- ZETTLR_TIKZ_RENDER_PROTOCOL = 5\r\n");
      assert.throws(
        () => resolveTikzDataDir(tree, home),
        /uses TikZ renderer protocol 5.*requires protocol 4/,
      );
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it("reports the actual version for an incompatible executable header", async function () {
    const home = await mkdtemp(join(tmpdir(), "tikz-unsupported-home-"));
    const tree = join(home, ".pandoc");
    try {
      await mkdir(join(tree, "filters"), { recursive: true });
      await writeFile(
        join(tree, "filters", "tikzcd.lua"),
        "local ZETTLR_TIKZ_RENDER_PROTOCOL = 5\n",
      );
      assert.throws(
        () => resolveTikzDataDir("", home),
        /uses TikZ renderer protocol 5.*requires protocol 4/,
      );
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
