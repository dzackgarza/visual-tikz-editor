# Development

This document is for contributors. The [README](../README.md) covers installation and use.

## Layout

| Path | Content |
| --- | --- |
| `src/` | The Vue workbench component and the typed host interface (`src/host.ts`) |
| `standalone/` | The standalone app: the local Bun server (`server.ts`) and its page |
| `src-tauri/` | The desktop shell, which bundles the server and the built page into a Debian package |
| `vendor/tikz-editor/` | The pinned TikZ Editor fork: the maintained patch, the embed adapter, and the built assets |
| `vendor/quiver/` | The pinned Quiver fork and its built assets |
| `test/` | Logic specs, Mocha browser stories, the tablet gesture helpers (`tablet.ts`), and the TeX render fixture |
| `scripts/` | Vendor rebuilds, the fork edit loop, coverage, desktop install, and release assets |
| `docs/` | User and contributor documentation, research notes, and the product guidance record |

## Build and run

```sh
bun install --frozen-lockfile
just build                      # the standalone page in standalone/dist
just run [file.tikz]            # build, then serve the editor on 127.0.0.1
CARGO_BUILD_JOBS=2 just package # the Debian package in src-tauri/target/release/bundle/deb/
just install-desktop            # package, then install it for this user; later launches rebuild when the source changes
```

`just package` runs `just build-desktop-assets` first, which compiles `standalone/server.ts` into the sidecar binary that the desktop shell starts. The shell holds the write end of the sidecar's standard input and sets `TIKZ_WORKBENCH_STOP_AT_STDIN_END=1`, so the sidecar stops when the shell stops for any cause, a signal included. If the sidecar stops before it prints the address of the workbench, the shell opens a window on a page that it serves itself at `start-failure://localhost/`: what the sidecar wrote to stderr, its exit status, and the path of the launch log. That page and the sidecar's page for a file that it cannot read share `standalone/start-failure.css`. `CARGO_BUILD_JOBS=2` keeps the Rust build within the memory of a small machine.

## Tests

| Command | What it runs |
| --- | --- |
| `bun run test:logic` | The typecheck and the Vitest specs of the fork, in `vendor/tikz-editor/fork` at the pinned commit |
| `bun run test:browser --grep '<story>'` | Matching Mocha browser stories, in Playwright Chromium |
| `just test-desktop` | The stories of the desktop package (`test/desktop/`): `just package`, then the built application on an Xvfb display, driven through WebKitWebDriver. The stories load `test/desktop/touchpad.c` into the application to give it a pinch on a touchpad, so the machine needs `cc` and the GTK 3 development files (`pkg-config gtk+-3.0`). The harness reads the application's process from the driver's `webkit:processID`; WebKitWebDriver 2.54 gives it and 2.52.6 does not. `just release-assets` runs it first |
| `just test-commit` | The syntax check of staged files; the pre-commit hook runs it |
| `just test-push` | The syntax check of outgoing commits; the pre-push hook runs it |
| `just test-ci` | The commit check, the logic tests and the browser suite under coverage, diff coverage, and the lint and debt checks |

The quality gates come from [ai-review-ci](https://github.com/dzackgarza/ai-review-ci) (`~/ai-review-ci/justfiles/bun.just`). The **Development diagnostics** workflow (`.github/workflows/development.yml`) runs `just test-ci` on every push. Its `_ci-environment` recipe provisions a fresh Ubuntu runner: Playwright Chromium, Xvfb, dbus, Zenity, xdotool, ImageMagick, and the TeX tools. It installs the render fixture `test/fixtures/tikz-data` as the runner's `~/.pandoc`, so the CI render stories use the fixture's filter and template. The run on a revision is that revision's qualification record:

```sh
gh run list --workflow development.yml --branch main --limit 1
```

Each push starts a run on a runner queue that other repositories share. Commit as you work and push when the work is complete.

The bounds of these commands, the timing records and what is still missing from the focused loop are in [`specs/000-feedback-loop/spec.md`](../specs/000-feedback-loop/spec.md).

A failed story keeps its Playwright trace as `test-results/workbench/failed-<time>-<story>.zip`, beside the screenshot of every story. The run retains `test-results/` as its `test-results-<run>-<attempt>` artifact, so a story that fails only on the runner is read from its trace:

```sh
gh run download <run-id> --pattern 'test-results-*'
bunx playwright show-trace test-results-*/workbench/failed-*.zip
```

`bun run coverage` (`scripts/coverage.mjs`) runs the suite with V8 coverage for Mocha and for every story page, and merges both into `coverage/lcov.info`. `standalone/server.ts` runs under Bun, which reports coverage only inside `bun test` ([oven-sh/bun#17867](https://github.com/oven-sh/bun/issues/17867)), so the report omits it.

Probes and measurements that are not stories are kept, whole, in [docs/research/desktop-probes-and-stroke-timing.md](research/desktop-probes-and-stroke-timing.md): a Debian sid image that runs `test/desktop` on WebKitGTK 2.54, input sent at the level of the X server, a touchpad pinch under Wayland, and the benchmark of a pen stroke's time with the way its causes were found.

### Reviewing what the stories show

A passing story is not evidence that a surface looks right. Each story writes its last state as `test-results/workbench/<story>.png` and its whole run as `test-results/workbench/<story>.webm`. A contact sheet of one frame per second shows the run as one image:

```sh
ffmpeg -i 'test-results/workbench/<story>.webm' -vf 'fps=1,scale=480:-1,tile=4x4' -frames:v 1 sheet.png
```

A task or a phase of `specs/001-product-design/tasks.md` is complete only after these screenshots and contact sheets are viewed, in portrait and in landscape, and compared with [contracts/surfaces.md](../specs/001-product-design/contracts/surfaces.md). Each difference that is seen gets a red story, or goes to the open task that owns it.

### Writing a browser story

- `test/workbench-<surface>.spec.ts` holds the stories of one surface. Each file finishes in 60 s, the bound of `just test-file` and of the push check; divide a file that comes near it. `test/workbench-story.ts` owns the server, the browser context, the recorders, and the helpers. Import from the host source only to assert a host type: the push check runs each story file that imports a changed host file. `test/canvas-snapshot.ts` holds the helpers that check a snapshot of the canvas against the frame protocol of the fork.
- A story drives the real page with pen, touch, and mouse events through the helpers in `test/tablet.ts`. A story about where something is placed, or about a panel that changes its form, loops over `TABLET_VIEWPORTS`, portrait and landscape. Every other story loops over `BEHAVIOUR_VIEWPORTS`: its claim does not depend on the orientation, so a second one costs runner time and shows nothing new. A push runs it in portrait, and the weekly run repeats every story in both.
- A defect gets a failing story before its repair.
- Seven combined-session stories carry one drawing through a whole session: drawing, history, view switches, saving, export, and reopening. A new feature adds its step to the session story it belongs to.
- Tap a control with `stableCenter`, which scrolls the control into view after its box settles. In the frame after a tool or colour choice, read a position with `settledCenter`.
- Read a layout box inside `expect(...).toPass()` with `layoutBox`. An element that re-renders has no box for a moment; `expect.poll` stops at that error, and `toPass` retries.
- The place of a floating control depends on font metrics, and the CI runner has other fonts than a desktop. Run a story about a floating control under a fontconfig file that holds only Liberation, and again only DejaVu: `FONTCONFIG_FILE=<conf> bun run test:browser --grep '<story>'`.
- The native file stories (`test/workbench-files-*.spec.ts`, with the setup in `test/native-files-story.ts`) drive a real GTK file dialog, which queries every mount. A FUSE mount that does not answer `stat -f` stalls the dialog, and these stories then fail at the window search or at the save. Check the mounts before you read such a failure as a defect.

## The vendored editors

The canvas is a fork of [TikZ Editor](https://github.com/DominikPeters/tikz-editor): the repository [dzackgarza/tikz-editor](https://github.com/dzackgarza/tikz-editor), branch `workbench`. The submodule `vendor/tikz-editor/fork` pins one commit of it. `just build` checks that commit out, builds its bundle (`bun run build:workbench` in the fork) and copies it to `vendor/tikz-editor/src/`, which Git ignores. The build also makes the link `vendor/tikz-editor/embed` to the embed application in the fork (`fork/apps/zettlr-embed`); the host reads the frame protocol through it, and Git ignores it. A new clone has neither the fork source nor the link before its first `just build`. A bundle of the pinned commit is built once. `just package` goes through `just build`. A start of the installed application packages again when a tracked file or the pinned commit changed; it does not see changes inside the submodule that the pin does not name. [`vendor/tikz-editor/README-ZETTLR.md`](../vendor/tikz-editor/README-ZETTLR.md) states what the fork changes and what upstream owns.

To change the canvas:

```sh
cd vendor/tikz-editor/fork
git switch workbench            # the submodule is at a detached commit after a build
# edit; then, in the repository root: just build   (a fork with uncommitted changes is built each time)
bunx tsc --noEmit -p tsconfig.json && bunx vitest run
git commit && git push
cd ../../.. && git add vendor/tikz-editor/fork   # move the pin; commit it with the change that needs it
```

`just build` checks out the pinned commit. Move the pin (`git add vendor/tikz-editor/fork`) before the next build, or the build returns the fork to the old commit; the new commits stay on `workbench`.

`just update-quiver-vendor` rebuilds Quiver's assets; [`vendor/quiver/README-ZETTLR.md`](../vendor/quiver/README-ZETTLR.md) states its contract.

## Releases

A head of `main` that changes the product and has a green Development diagnostics run gets a release named `workbench-<short sha>`. Build its assets from a clean checkout of that head:

```sh
CARGO_BUILD_JOBS=2 just release-assets <run-id>
```

The recipe builds the package, checks that the run is a successful run of `HEAD`, and writes `.cache/release/<sha>/assets`:

| File | Content |
| --- | --- |
| `standalone-workbench.tar.gz` | The source tree at the revision, with the built page |
| `visual-tikz-editor_<version>_amd64.deb` | The Debian package |
| `qualification.tar.gz` | The revision, the run's log and record, and its artifacts |
| `SHA256SUMS` | Checksums of the three files |

Publish them with the run in the notes:

```sh
gh release create workbench-<short sha> --target <sha> --title "Standalone workbench <short sha>" --notes-file notes.md .cache/release/<sha>/assets/*
```

### TikZ renderer contract

The production renderer uses the user's Pandoc filter and standalone template.
An explicit filter directory is authoritative; otherwise the filter is read
from the user's Pandoc data tree. The filter must declare protocol 4, either as
the current Lua constant or the legacy comment header used by older compatible
trees. The current filter uses Pandoc's Lua modules directly and does not
require a separate utilities file. The standalone template and its sibling
styles still come from the authoring tree, even with an explicit filter
directory. Snippets use that template; a complete LaTeX document in the legacy
inline renderer owns its preamble. The absence of an on-disk source document is
represented by an empty path and resolves figure inputs against the working
directory. Raw environments go through Pandoc's raw LaTeX handling; TikZ
fences use its code block handling.

The service walks the template's local include and package graph under the
authoring tree, not the system TeX distribution. Its cache fingerprint hashes
sorted tree-relative paths and contents on every render so edits, moves, and
deletions in transitive styles cannot leave a stale preview. The same graph
supplies completion names, declarations, paths, and recoverable argument
counts; an unknown arity has no fabricated argument scaffold. Quiver receives
only the safe one-line subset of macros it can represent. LaTeX compilation
remains the authority for complex definitions. The preview reports the
document-class font size used for ordinary labels (10 pt by default).

Tool probes use the caller's environment. A successful probe is cached by tool
and PATH; missing tools can be installed during the session and are probed
again. ENOENT means absent; other probe failures leave tool availability
unknown and are not presented as a list of missing tools. A terminated
process carries its signal rather than treating partial stderr as a figure
diagnostic. Compiler diagnostics identify a one-based figure-body line and
carry its source and error message. A successful render must contain inline
SVG. The viewer file path hashes the rendered SVG bytes, so even an explicit
refresh that discovers a change outside the local dependency graph gives
Viewer.js a new image path.
