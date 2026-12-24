# Feature Specification: Feedback loop of work on visual-tikz-editor

**Feature Branch**: `000-feedback-loop`
**Created**: 2026-12-12
**Status**: Draft
**Input**: The shared constitution defaults require one specification per Spec Kit setup for the feedback loop of work on the repository: what the focused loop runs, its process bound, how each run records its timing, and the triage of a loop that gets slow. This repository's constitution ("Development Workflow") says that the commit hooks run the syntax checks and that the Development diagnostics workflow is each revision's qualification record; [`docs/development.md`](../../docs/development.md) ("Tests") lists the commands. Neither states a bound or a timing record. This specification records what exists and what the shared defaults require of it.

## Current state (measured at e98cdcf)

| Command | What it runs | Bound |
|---|---|---|
| `bun run test:browser --grep '<story>'` | matching Mocha stories of the 12 files `test/*.spec.ts`, in Playwright Chromium | Mocha per-test `--timeout 240000`; no process bound |
| `bun run test:logic` | `scripts/tikz-editor-dev.mjs test`: materializes `.cache/tikz-editor` from the pinned commit and `ZETTLR.patch` when absent, then `tsc --noEmit` and `vitest run` over the whole fork | none |
| `just test-desktop` (private) | `just package`, then the stories of `test/desktop/` on Xvfb through WebKitWebDriver | none |
| `just test-commit` (pre-commit) | shared `bun.just test-commit`: syntax check of staged files | shared QC |
| `just test-push` (pre-push) | shared `bun.just test-push`: syntax check of outgoing commits | shared QC |
| `just test-ci` | shared `bun.just test-ci`: the commit check, the logic tests and the browser suite under coverage, diff coverage, lint and debt checks | none stated |
| CI (`.github/workflows/development.yml`) | shared `_qc.yml`, `tier: test-ci`, `enforcement: correctness`, on every push | GitHub job limits |

Runs keep screenshots and failure traces under `test-results/` (CI artifact `test-results-<run>-<attempt>`); no run records its timing. `docs/research/desktop-probes-and-stroke-timing.md` keeps one measured benchmark of a pen stroke.

## User Scenarios & Testing

### User Story 1 - Check one story in seconds (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a change to one behaviour, **When** the agent runs the focused check of the story that proves it, **Then** the process ends inside its stated bound or is killed at it, and the run's timing is recorded. *Current state: not met; see FR-001 and FR-004.*

### User Story 2 - Hooks stay cheap; CI qualifies each revision (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a commit or a push, **When** the hook runs, **Then** it runs only the syntax checks (constitution, "Development Workflow").
2. **Given** a push, **When** the Development diagnostics workflow finishes, **Then** its run on that revision is the revision's qualification record.

## Requirements

### Functional Requirements

- **FR-001**: The focused loop MUST run one story file or one story under a process bound: the shared runner `ai-test-focus` (Mocha runner) with its 60 s default, raised only with a reason recorded here. *Current state: not met. The documented focused command is `bun run test:browser --grep`, with a 240 s per-test timeout and no process bound; the repository has no `test-file` recipe.*
- **FR-002**: The focused loop MUST NOT fetch, install or build. *Current state: not met for `test:logic` on a fresh checkout, which materializes `vendor/tikz-editor/fork` from the pinned fork; met once that checkout exists.*
- **FR-003**: The hooks MUST run only the syntax checks. *Current state: met.*
- **FR-004**: Each test run MUST record its timing durably (shared default). *Current state: not met; no run records timing. Where records are kept is open ([ai#84](https://github.com/dzackgarza/ai/issues/84)).*
- **FR-005**: CI MUST run `just test-ci` on every push and block on correctness failures. *Current state: met.*
- **FR-006**: A slow loop is triaged from recorded timings before it is optimised (shared default).

## Success Criteria

- **SC-001**: One story runs through a public focused recipe inside its stated bound.
- **SC-002**: Every focused run leaves a timing record.

## Assumptions

- The 240 s Mocha timeout covers whole-suite runs in CI on a shared runner queue; whether a single story needs more than 60 s locally is unmeasured.
