# Pi SDK 1.10.0 compatibility

Pi Baton is verified with the frozen Pi SDK 1.10.0 wave. Its public peer ranges
remain unchanged (`*`); the exact versions are development/test pins only:

- `@earendil-works/pi-agent-core`: `1.10.0`
- `@earendil-works/pi-ai`: `1.10.0`
- `@earendil-works/pi-coding-agent`: `1.10.0`
- `@earendil-works/pi-tui`: `1.10.0`

The extension uses `ExtensionAPI.registerCommand` and
`ExtensionCommandContext`, `getAgentDir`, `parseFrontmatter`,
`withFileMutationQueue`, and the `Model` type. Those APIs typecheck at 1.10.0
and the actual Pi 1.10.0 host smoke verifies extension loading and command
responses.

## The render contract, 1.6.0 through 1.10.0

1.6.0 made extension component `render()` return `readonly string[]`, and
`Container` return the same cached array while its children are unchanged. An
extension that modifies render output in place — including `super.render()` in a
`Container` subclass or an embedded component's output — would mutate that
cache and must copy first
([#9549](https://github.com/earendil-works/pi/issues/9549)). Every wave from
1.7.0 through 1.10.0 keeps the contract as it is: `pi-tui` 1.10.0 still declares
`render(width: number): readonly string[]` on `Component` and `Container`, and
`pi-coding-agent` 1.10.0 still declares `setWidget(key, content: string[] |
undefined, options?)`. No migration is needed at this wave.

Pi Baton does not subclass `Container`, register a component factory, or mutate
a rendered array. Its only widget surface is
`ctx.ui.setWidget("baton-run", lines, { placement: "aboveEditor" })` in
`lib/run-ui.ts:35`, which passes a fresh `string[]` built by
`buildRunWidgetLines` and `buildRunStepChecklist` in `lib/run-widget.ts` on every
progress update. Those builders allocate and return a new array per call and
share nothing with a previous render, so the cached-array hazard cannot apply,
and `extensions/index.ts` only registers commands consumed through that
boundary. `tests/run-widget.test.mjs` guards the contract: it asserts each
builder returns a distinct array that the caller may own, and that the widget
controller hands a new array to `setWidget` on each update.

## The 1.8.0 and 1.10.0 breaking changes

Two waves between 1.7.0 and 1.10.0 declare breaking changes. None of them
reaches a surface this package uses:

- 1.8.0: `getShellConfig()` returns `commandTransport: "env"` for `bash.exe` on
  Windows, so an extension that spawns the shell must pass the command in the
  variable named by `SHELL_COMMAND_ENV_VAR` instead of appending it to `args`.
  Pi Baton never calls `getShellConfig()`; its subagent runner spawns the pinned
  Pi CLI directly through `node:child_process` (`lib/subagent-runner.ts`), so no
  command goes through a shell at all.
- 1.8.0: `SessionManager.open(path)` without `sessionDir` now creates new
  sessions in the default directory of the session's cwd, and
  `usesDefaultSessionDir()` reports whether a custom directory was given instead
  of comparing folders. Pi Baton opens no `SessionManager`: a run is a directory
  of JSON manifests under `.pi/baton/runs/`, written with `writeFile` from
  `lib/run-store.ts`, and subagent steps start the Pi CLI with `--no-session`.
- 1.8.0: OpenRouter's chat-completions image API was renamed from
  `openrouter-images` to `openrouter-chat-images`. Pi Baton shapes no provider
  request and declares no image model; it imports only the `Model` and `Message`
  types from `pi-ai`.
- 1.10.0: the `codemode` tool's `reachesTools` returns no tools for a namespace
  that is still coming, so an extension that registers tools late from its
  `tool_call` handler must declare them with
  `pi.registerPendingNamespace(namespace, ready)`. Pi Baton registers no tools
  and runs no codemode script; `extensions/index.ts` registers six commands and
  the subagent runner passes CLI flags (`--tools`, `--model`,
  `--append-system-prompt`) to the pinned Pi binary.

The rest of the 1.8.0 – 1.10.0 changes are additive or provider-facing and
touch nothing Baton imports: `pi.appendUsage()`, the MCP `2026-07-28` protocol
revision, the `mcp.json` schema, ranked and labelled models, the shorter
`codemode` description with `api()` lookups, Google AI Ultra sign-in, Radius
memberships, GPT-6.3 Astra, and faster rendering of long transcripts. `pi-ai`
1.10.0 keeps the `Model` and `Message` types this package imports, so the `Model`
type used for per-step routing typechecks unchanged.

## Changes from 1.6.1 through 1.7.0 that this package does not depend on

- 1.7.0 removes install telemetry: the `/api/report-install` call, the
  `enableInstallTelemetry` setting
  (`SettingsManager.getEnableInstallTelemetry()` /
  `setEnableInstallTelemetry()`) and `PI_TELEMETRY`. Pi Baton touches no
  `SettingsManager`, reports no telemetry, and imports neither
  `@earendil-works/pi-telemetry` nor `@earendil-works/pi-schema`: its workflow
  schemas use the direct `typebox` dependency and its own validation path.
- 1.6.1 replaces the `showCacheMissNotices` setting with one `notices.*` setting
  per transcript notice and removes
  `SettingsManager.getShowCacheMissNotices()` / `setShowCacheMissNotices()`.
  Baton reads and writes no Pi setting.
- 1.6.1 adds an optional `blockedKind` to `ctx.ui.select()`, `confirm()` and
  `input()`, and makes `after_provider_response` fire for HTTP error responses
  and retried attempts too. Baton passes no `blockedKind` and registers no
  extension event handler, so both stay inert.
- 1.6.1 upgrades `@google/genai` from 2.32.0 to 3.6.1 and adds
  `@aws-sdk/credential-provider-node` under `@earendil-works/pi-ai` (Bedrock SSO
  credentials behind `HTTPS_PROXY`,
  [#12353](https://github.com/earendil-works/pi/issues/12353)); 1.7.0 adds the
  image and decision model APIs plus `usage.imageOutput` / `cost.imageOutput`.
  Pi Baton imports only the `Model` and `Message` types from `pi-ai`, shapes no
  provider request and prices no usage.
- 1.7.0 adds `--agent-dir <dir>` as the command-line form of
  `PI_CODING_AGENT_DIR`, and reports an invalid `models.json` as a `diagnostics`
  warning in print, JSON and RPC mode. The smoke harness keeps setting
  `PI_CODING_AGENT_DIR` to a temporary agent directory and writes no
  `models.json`, so neither path changes what it observes.
- 1.7.0 adds terminal program resume (OSC 7577) and strips `OSC7577_TOKEN` from
  the environment of every process Pi starts. Resume is an interactive-terminal
  feature; Baton subagent steps run the pinned Pi CLI with
  `--mode json -p --no-session` and read no OSC token.

Agent-core and TUI remain direct development pins for reproducible wave
coverage, although this package does not import them directly.

From the source checkout, run `npm run smoke:pi` to load the real extension in
the pinned Pi RPC host and exercise registration, `/baton:history`,
`/baton:run` with no active run, reload in a fresh Pi process, clean shutdown,
and the native host shell. The captured observations are in
`docs/verification/pi-sdk-smoke.json`; `npm run ci` executes the harness. It
uses isolated temporary Pi settings and working directories, disables model
inference, and does not mock Pi's extension loader, RPC handling, command
handlers, or process lifecycle. The harness compares the installed SDK versions
with the exact `devDependencies` pins in `package.json` instead of a hard-coded
wave, so moving the pins is the only edit an SDK bump needs.
