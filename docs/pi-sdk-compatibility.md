# Pi SDK 1.7.0 compatibility

Pi Baton is verified with the frozen Pi SDK 1.7.0 wave. Its public peer ranges
remain unchanged (`*`); the exact versions are development/test pins only:

- `@earendil-works/pi-agent-core`: `1.7.0`
- `@earendil-works/pi-ai`: `1.7.0`
- `@earendil-works/pi-coding-agent`: `1.7.0`
- `@earendil-works/pi-tui`: `1.7.0`

The extension uses `ExtensionAPI.registerCommand` and
`ExtensionCommandContext`, `getAgentDir`, `parseFrontmatter`,
`withFileMutationQueue`, and the `Model` type. Those APIs typecheck at 1.7.0 and
the actual Pi 1.7.0 host smoke verifies extension loading and command
responses.

## The render contract, 1.6.0 through 1.7.0

1.6.0 made extension component `render()` return `readonly string[]`, and
`Container` return the same cached array while its children are unchanged. An
extension that modifies render output in place — including `super.render()` in a
`Container` subclass or an embedded component's output — would mutate that
cache and must copy first
([#9549](https://github.com/earendil-works/pi/issues/9549)). 1.7.0 keeps the
contract as it is: `pi-tui` 1.7.0 still declares `render(width: number):
readonly string[]` on `Component` and `Container`, and `pi-coding-agent` 1.7.0
still declares `setWidget(key, content: string[] | undefined, options?)`. No
migration is needed at this wave.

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

The 1.6.1 and 1.7.0 releases document changes this package does not depend on:

- 1.7.0 removes install telemetry: the `/api/report-install` call, the
  `enableInstallTelemetry` setting
  (`SettingsManager.getEnableInstallTelemetry()` /
  `setEnableInstallTelemetry()`) and `PI_TELEMETRY`. That is the wave's only
  breaking change. Pi Baton touches no `SettingsManager`, reports no telemetry,
  and imports neither `@earendil-works/pi-telemetry` nor
  `@earendil-works/pi-schema` (both now 1.7.0 as transitive pins): its workflow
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
  provider request and prices no usage; its subagent runner only passes CLI
  flags (`--tools`, `--model`, `--append-system-prompt`) to the pinned Pi
  binary.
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
