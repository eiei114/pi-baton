# Pi SDK 1.6.0 compatibility

Pi Baton is verified with the frozen Pi SDK 1.6.0 wave. Its public peer ranges
remain unchanged (`*`); the exact versions are development/test pins only:

- `@earendil-works/pi-agent-core`: `1.6.0`
- `@earendil-works/pi-ai`: `1.6.0`
- `@earendil-works/pi-coding-agent`: `1.6.0`
- `@earendil-works/pi-tui`: `1.6.0`

The extension uses `ExtensionAPI.registerCommand` and
`ExtensionCommandContext`, `getAgentDir`, `parseFrontmatter`,
`withFileMutationQueue`, and the `Model` type. Those APIs typecheck at 1.6.0 and
the actual Pi 1.6.0 host smoke verifies extension loading and command
responses.

## The 1.6.0 render contract

1.6.0 makes extension component `render()` return `readonly string[]`, and
`Container` returns the same cached array while its children are unchanged. An
extension that modifies render output in place — including `super.render()` in a
`Container` subclass or an embedded component's output — would mutate that
cache and must copy first
([#9549](https://github.com/earendil-works/pi/issues/9549)).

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

The 1.5.1 and 1.5.2 releases document changes this package does not depend on:

- Custom `GrepOperations.readFile` callbacks are no longer called for context
  lines ([#9276](https://github.com/earendil-works/pi/issues/9276)). The field
  stays accepted as optional and deprecated, and Pi Baton overrides no grep
  operations.
- OpenAI-compatible models no longer send an empty `tools` array when tools are
  disabled ([#11843](https://github.com/earendil-works/pi/issues/11843)). Pi
  Baton shapes no provider requests; its subagent runner only passes CLI flags
  (`--tools`, `--model`) to the pinned Pi binary.
- Interactive sessions now offer `Continue`, `Fork`, or `Cancel` when the
  session's working directory is gone ([#11975](https://github.com/earendil-works/pi/pull/11975)).
  Baton subagent steps and the smoke harness run with `--no-session`, so the
  prompt never applies.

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
