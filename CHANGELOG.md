# Changelog

## [0.10.5] - not yet released

> `0.10.5` is not published on npm yet. It becomes installable only after a
> maintainer completes a documented, maintainer-controlled release action (see
> [`docs/release.md`](docs/release.md)); merging this version bump does not
> publish it. Until then the newest installable version is `0.10.4`.

### Changed

- Move the Pi SDK development/test pins to the 1.10.0 wave (`pi-agent-core`, `pi-ai`, `pi-coding-agent`, `pi-tui`), re-verify the extension in the actual Pi 1.10.0 host (all six commands registered and handled, no unhandled or extension load errors), and align `docs/pi-sdk-compatibility.md` and the captured `docs/verification/pi-sdk-smoke.json` with that wave; public peer ranges remain unchanged. The two breaking waves in between touch no Baton surface: 1.8.0 changes `getShellConfig()` to `commandTransport: "env"` on Windows, `SessionManager.open(path)` to create new sessions in the cwd's default session directory and renames OpenRouter's chat-completions image API to `openrouter-chat-images`, and 1.10.0 makes the `codemode` tool's `reachesTools` return no tools for a namespace registered late. Baton spawns the pinned Pi CLI without a shell, opens no `SessionManager`, shapes no provider request and registers no tools.
- Bump the package version for the Pi SDK 1.10.0 wave.

## [0.10.4] - 2026-12-20

### Added

- Report older terminal runs that `/baton:history` omits: with more terminal runs than the shown limit, the listing ends with `(N older terminal run(s) not shown; use /baton:history <count> to list more)`. `/baton:history` now accepts an optional count (`/baton:history 25`) that raises the limit, clamped to the hard cap of 20; a count below 1 or a non-numeric argument warns and lists nothing. When the effective limit is already the hard cap, the line states the cap instead — `(N older terminal run(s) not shown; /baton:history lists at most 20)` — so it never invites a count that cannot list more. When more than 200 run directories exist, one extra line reports that the history scan stopped after 200 run directories and even older runs are not counted. Run ordering, the skipped-run line and the empty-history message are unchanged.
- Let `/baton:inspect` reach runs past the ten newest and say the list is bounded: it now accepts an optional count (`/baton:inspect 15`), validated exactly like `/baton:history`'s (`Invalid inspect count. Use /baton:inspect <count> with a positive whole number, e.g. /baton:inspect 15.` for `0`, a negative, a non-digit or `1e3`, with no chooser), and clamped to the same hard cap of 20 by the existing loader. When the store withholds runs, the chooser prompt names the bound — `Choose a completed or failed run (newest 10 of 34):` — and adds `/baton:inspect lists at most 20` once the effective limit is the hard cap, the scan-cap note past 200 run directories, and the skipped-manifest count. A count above the cap is stated in one info line instead of silently offering fewer runs. Omitting the count keeps the ten newest and the unchanged prompt `Choose a completed or failed run:`. Run rows, the inspection payload, the stale-run message and `/baton:history` are unchanged.

### Changed

- Bound and single-line the free-text fields of the `/baton:status` notice: `task brief` and `failure` now render through the same control-character-collapsing, code-point-safe text bound `/baton:inspect` uses (extracted to `lib/bounded-text.ts`), cut at 300 code points with a trailing `…`. A multi-paragraph brief or a multi-line step failure no longer breaks the one-field-per-line layout or pushes `run state`, `iteration count` and `run directory` out of the notice, and a cut value never splits a surrogate pair. `/baton:history` rows apply the same bound to the workflow name and last step. Briefs and reasons that fit render exactly as before, and the run manifest keeps the full task brief on disk.
- Bound the `/baton:run` result notice's `failure` line the way `/baton:status` already bounds its own: `formatRunResultSummary` renders the failure reason through the shared `boundedNoticeText` helper (now exported from `lib/status.ts`) instead of interpolating it raw, so a step failure or engine error carrying an agent's multi-line message, stack or tool output is collapsed to one line, cut at the same 300 code points on a whole character and marked with a trailing `…`. The `state`, `last step`, `iteration count` and `run directory` lines and their order are byte-identical, a short single-line reason renders exactly as before, the run widget keeps its own 96-character cut, and `.pi/baton/runs/<id>/run.json` keeps the full uncut reason.
- Guard `/baton:status` and `/baton:history` with the same interactive-UI check as the other Baton commands: in a non-interactive session they now warn `Pi Baton commands require interactive UI.` and return before reading run state, instead of attempting a notification without the guard.
- Move the Pi SDK development/test pins to the 1.7.0 wave, re-verify the extension in the actual Pi 1.7.0 host (all six commands registered and handled, no unhandled or extension load errors), and align `docs/pi-sdk-compatibility.md` and the captured `docs/verification/pi-sdk-smoke.json` with that wave; public peer ranges remain unchanged. The wave's only breaking change — removed install telemetry (`/api/report-install`, the `enableInstallTelemetry` setting, `PI_TELEMETRY`) — touches no Baton surface.
- Audit the render contract (`render()` returns `readonly string[]`, `Container` caches its child array; introduced in 1.6.0 and unchanged in 1.7.0) against the progress widget: Baton builds a fresh line array per update and never mutates a rendered array, and tests now lock that in.
- Read the expected SDK wave from the `package.json` pins in the smoke harness instead of a hard-coded `1.5.0`, so an SDK pin bump no longer fails the harness after the pins and installed packages already agree.
- Fail a workflow run with an actionable error when a step model placeholder cannot be resolved from its session or agent.
- Treat a placeholder `model` in agent frontmatter as unresolved (like a missing agent model) and name the agent frontmatter in the error and configuration guidance.
- Bump the package version for the Pi SDK compatibility update and workflow execution fix.
- Name the step and field in the workflow model validation error: an invalid per-step `model` now reports `steps.<name>.model must be a non-empty string when provided` instead of a bare `model` message, matching every other schema error. Accepted values are unchanged (absent or `null` still inherits; non-string or whitespace-only values still fail).
- Refresh the README install section: restate the release-status snapshot as a short note dated 2026-12-04 (`0.9.4` stays the newest published version and `0.9.5` stays uninstallable until a maintainer dispatches a release action), and add the `Auto Release` badge for `.github/workflows/auto-release.yml`.
- Bump the package version for the `/baton:new` edit-validation fix.
- Bump the package version for the unreadable active-run pointer fix.
- Bump the package version (minor) for the `/baton:history` optional count and omitted-run report.
- Bump the package version for the bounded `/baton:status` notice text.
- Bump the package version for the honest `/baton:history` limit reporting.
- Bump the package version for the `/baton:inspect` chooser count and bounded prompt.
- Bump the package version for the bounded `/baton:run` result notice.

### Fixed

- Cut the run widget's free-text lines on a whole character: `truncate` counted UTF-16 code units, so a `brief` (72), `summary` (96) or `failure` (96) whose limit landed between the two units of an emoji or any other astral character kept a lone high surrogate, which some terminals render as a replacement glyph and others miscount by one cell when drawing the panel border. The cut now steps back one unit when it would split a surrogate pair, reusing `isSurrogatePairAt` from `lib/bounded-text.ts` so the widget and `/baton:inspect` cut text the same way. Field labels, the layout, the whitespace collapsing and the 72/96 code unit limits are unchanged, and short or non-astral text renders exactly as before.
- Report an unreadable active-run pointer instead of treating it as no run: when `.pi/baton/active-run.json` is damaged or its run manifest is missing or incomplete, `/baton:status` warns with the pointer file name and the recovery step (repair or move `.pi/baton/active-run.json`, then use `/baton:history` to pick the run), and `/baton:start` refuses to overwrite the pointer and creates no run. An absent pointer still starts a run, and a complete terminal manifest keeps the `/baton:status` fallback to the most recent terminal run.
- Validate the edited workflow in `/baton:new` before saving it: an edit that fails the workflow schema now warns `Workflow validation failed: <message>` and re-opens the editor with the edited text instead of writing an invalid file and reporting success. Cancelling or re-submitting the unchanged text keeps the valid scaffold on disk.
- Preserve punctuation in workflow names generated by `/baton:new` so the scaffold loads with the intended display name.
- Send the SIGKILL fallback to an aborted subagent that ignores SIGTERM. The old check used `proc.killed`, which is already true once SIGTERM is delivered, so the fallback never ran. The kill timer and abort listener are now released when the subagent exits.

## [0.9.4] - 2026-11-07

### Changed

- Make `/baton:inspect` step-summary formatting near-linear in record count instead of quadratic, without changing its output. The output budget is now charged per record block instead of re-joining and re-counting the whole accumulated buffer for every record, and code-point counting and truncation no longer allocate an index array per call or risk splitting a surrogate pair.
- Bump the package version for the published library performance fix.
- Harden the README install contract: the pinned example must name this package, the pinned version token is captured whole (prerelease and build metadata included), and an "unpublished" label only classifies the version mention it describes, so a 404 on the pinned version can no longer be reported as success.
- Fail a workflow run with an actionable error when a step model placeholder cannot be resolved from its session or agent.
- Treat a placeholder `model` in agent frontmatter as unresolved (like a missing agent model) and name the agent frontmatter in the error and configuration guidance.
- Bump the package version for the published workflow execution fix.

## [0.9.3] - 2026-11-07

### Changed

- Pin the Pi SDK 1.5.0 development/test toolchain and verify the extension in the actual Pi host.
- Bump the package version for the Pi SDK compatibility update; public peer ranges remain unchanged.

## [0.9.2] - 2026-11-02

### Changed

- Centralize terminal run-state detection across run execution, persistence, inspection, and status summaries.
- Bump the package version for the published library refactor.

## [0.9.1] - 2026-10-16

### Changed

- Pin the Pi SDK 1.2.0 development/test toolchain and verify Baton commands in the actual Pi host.

## [0.9.0] - 2026-10-12

### Added

- Add read-only `/baton:inspect` to choose a recent completed or failed run and display bounded structured step summaries and review decisions without opening raw output.
- Document the distinct roles of `/baton:history` and `/baton:inspect` in README and the workflow guide.

### Changed

- Bump the package version to `0.9.0` for the backward-compatible inspection feature.

## 0.8.5 - 2026-09-27

- chore: periodic patch bump after 7+ days without npm publish

## 0.8.4 - 2026-09-27

- chore: periodic patch bump after 7+ days without npm publish

## 0.8.3 - 2026-09-27

- chore: periodic patch bump after 7+ days without npm publish

## 0.8.2 - 2026-09-27

- chore: periodic patch bump after 7+ days without npm publish

## 0.8.1 - 2026-09-27

- chore: periodic patch bump after 7+ days without npm publish

All notable changes to this project will be documented in this file.

This project follows semantic versioning.

## [0.8.7] - 2026-10-12

### Changed

- Pin the Pi SDK 1.1.0 development/test toolchain and verify extension behavior in the actual Pi host.

## [0.8.6] - 2026-09-30

### Changed

- Update `@earendil-works/pi-*` dependencies to `0.99.1`.

## [Unreleased]

### Changed

- Reuse the shared relative run-directory formatter in `/baton:status` and `/baton:history` summaries.

### Added

- Regression tests for exhausted `iteration_cap` pre-check behavior in `runContinuous`, malformed unreadable active-run manifests in `loadActiveRun`/`loadMostRecentTerminalRun`, recovery via `createIdleRun`, and `/baton:status` terminal-fallback messaging for iteration-cap failures.

## [0.8.0] - 2026-09-14

### Added

- `/baton:history` lists recent completed or failed Baton runs from persisted `.pi/baton/runs/` manifests, with bounded scan/output limits, skip diagnostics for unreadable manifests, and tests for empty, single, multi-run, exclusion, scan-cap ordering, and command registration cases.
- `/baton:status` and `formatStatusSummary` now include the stored `failure` reason for terminal failed runs, with status tests covering iteration-cap exhaustion and other failure paths.

### Changed

- README quick start and `docs/workflows.md` now document when to use `/baton:history` versus `/baton:status`, including the terminal-run fallback behavior for status.
- README quick start and `docs/workflows.md` now document that `/baton:status` falls back to the most recent finished run when no active run exists.
- Refreshed ROADMAP.md: marked S-109 done, updated release direction for 0.8.0/0.9.0, and added maintenance seed candidates S-110 through S-113 for the weekly seed planner.
- Updated ROADMAP.md to mark S-108 done and refresh the security status table after the two-stage review gauntlet shipped in 0.7.5.
- Aligned ROADMAP S-109 status with the shipped `docs/workflows.md` authoring guide.

## [0.7.5] - 2026-08-22

### Changed

- Merge the 2026-08-22 managed OSS dependency and maintenance PR batch.

### Added

- Added the builtin `Two-Stage Review Gauntlet` workflow to demonstrate a non-default two-stage review graph.

### Changed

- Bump package version to `0.7.3` for the next patch release.
- Bumped Pi dev toolchain packages to clear the transitive `protobufjs` audit advisory; the remaining `brace-expansion` finding is documented as upstream-blocked by `@earendil-works/pi-coding-agent`'s published shrinkwrap.
- Removed unused `clearActiveRunPointer` export from `lib/run-store.ts` (dead code with no callers; `loadActiveRun` / `loadMostRecentTerminalRun` already treat a missing `runId` as no active pointer).

## [0.7.2] - 2026-07-04

### Added

- `/baton:status` now shows the most recent finished run summary (state, last step, iteration, run directory) after a run reaches `completed` or `failed`, with clear finished-run framing instead of the no-active-run message.

- Buy Me a Coffee sponsor button in README and native GitHub funding link via `.github/FUNDING.yml`.

### Changed

- Merged Dependabot PR #14: bump `@earendil-works/pi-ai` devDependency from 0.78.1 to 0.80.2 (type-check clean, 57/57 tests passing).
- Removed leftover template scaffolding (`prompts/`, `themes/`, `skills/`).
- Deleted stale template bootstrap docs (`docs/examples.md`, `docs/github-template.md`, `docs/repository-settings.md`, `docs/typescript.md`, `docs/template-checklist.md`) that shipped to npm consumers describing non-existent commands.
- Updated ROADMAP.md to reflect current version (0.7.2), test count (57), and seed completion status for S-101, S-102, S-103, S-105.

## [0.7.1] - 2026-06-27

### Changed

- README aligned to the current Pi extension template: added `Features`, `Release`, `Security`, and `Links` sections; expanded install flows (`npm`, GitHub, project-local, and `pi -e`); and updated `Package contents` to match the published tarball.

## [0.7.0] - 2026-06-25

### Added

- Command handler tests for `/baton:new`, `/baton:start`, `/baton:run`, and `/baton:status` covering scaffold creation, inline validation, active-run guard, and no-active-run messaging.
- Handoff payload shape tests for implement, linear, and fix transitions.
- Run-store tests for active-run visibility across idle, running, and terminal states.

### Changed

- Finalizes the shipped builtin `default-review-loop` workflow (`worker` / `reviewer` / `worker`) with full v1 command-surface test coverage.

## [0.6.0] - 2026-06-25

### Added

- Structured step envelopes for every run step (`summary`, `rawOutputPath`, and review fields when applicable).
- Step handoff payload carries `taskBrief`, prior `stepOutputSummary`, `rawOutputPath`, and run metadata between isolated steps.
- Review contract enforcement: `reject` requires non-empty `findings`; `accept` requires `acceptanceNote`.
- Builtin `default-review-loop` routes `fix` back to `review`; iteration cap stops infinite reject loops.
- Step-level `model` override with placeholder and session-model fallback via `resolveStepModel`.

### Changed

- Expanded `run-engine` and `review-contract` tests for fix→review routing, model routing, envelope persistence, and contract violations.

## [0.5.0] - 2026-06-23

### Added

- `/baton:run` continuous run engine executes the active idle run through isolated subagent steps to a terminal state.
- Step records persist under `.pi/baton/runs/<run>/steps/` and raw outputs under `outputs/`.
- Terminal run summaries report the failing step as `last step` when step execution fails.

### Changed

- Expanded `run-engine` tests for step/output persistence, state transitions, and failure `last step` reporting.

## [0.4.0] - 2026-06-22

### Added

- `/baton:start` creates an idle run from workflow selection and a task brief without starting execution.
- `/baton:status` reports workflow name, task brief, last/current step, run state, iteration count, and run directory.
- Single active run guard blocks a second `/baton:start` and points users to `/baton:status` or `/baton:run`.
- Run manifests persist under `.pi/baton/runs/` with an active-run pointer.
- Expanded workflow schema validation tests covering required fields, linear `next` transitions, review `on_accept` / `on_reject` branches, and invalid YAML handling at discovery time.

### Changed

- Workflow selection display names continue to come from YAML `name`; invalid or incomplete workflow documents now fail with explicit validation errors during `/baton:start` and `/baton:run` discovery.

## [0.3.0] - 2026-06-18

### Added

- `/baton:new` re-prompts for a workflow name when the derived filename collides with an existing scaffold.
- Tests for lazy `.pi/baton/workflows/` creation and kebab-case filename derivation.

### Changed

- Workflow discovery keeps user-defined `.pi/baton/workflows/*.yaml` entries ahead of builtin package workflows in selection order.

## [0.2.3] - 2026-06-13

### Added

- README header icon and packaged `assets/pi-baton-icon-512.png` branding asset.

### Changed

- `assets/` is now included in the published package.

## [0.2.2] - 2026-06-13

### Added

- Live Baton run widget above the editor during `/baton:run`, showing workflow, brief, active step, agent, judgment, and step checklist.
- Footer status line (`baton: implement`, `baton: review`, etc.) while a run is in progress.

## [0.2.1] - 2026-06-13

### Fixed

- Ship builtin `worker` and `reviewer` subagent definitions so `default-review-loop` runs without pre-created `.pi/agents/` files.
- Validate required workflow agents during `/baton:start` and `/baton:run` with clearer missing-agent errors.

## [0.2.0] - 2026-06-13

### Added

- `/baton:new`, `/baton:start`, `/baton:run`, and `/baton:status` command surface.
- Builtin `default-review-loop` workflow with `worker` / `reviewer` / `worker` agent mapping.
- YAML workflow discovery, inline validation, scaffold generation, and run persistence under `.pi/baton/`.
- Isolated subagent step execution with structured handoff, review contract enforcement, and per-step model routing.

## [0.1.2] - 2026-06-04

### Changed

- README and `docs/template-checklist.md` now follow the Pi OSS minimal-docs policy: `docs/` is optional, with explicit post-generation cleanup for template bootstrap docs.
- Template bootstrap docs (`github-template.md`, `repository-settings.md`, `typescript.md`) are labeled for delete-or-merge after setup.

## [0.1.1] - 2026-06-01

### Changed

- Publish workflow now supports npm publishing on merged package version bumps in addition to tags, releases, and manual dispatch.
- Publish workflow now installs a current npm CLI so npm Trusted Publishing OIDC is supported.
- CI and publish workflow commands no longer include literal trailing `\\n` text.

## [0.1.0] - YYYY-MM-DD

### Added

- Initial Pi package template.
- Example extension, Agent Skill, prompt, and theme.
- CI and npm Trusted Publishing workflow.
