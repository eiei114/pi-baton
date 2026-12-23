# Pi Baton

[![Join dotfield.xyz on Discord](https://img.shields.io/badge/Join%20dotfield.xyz%20on%20Discord-5865F2?logo=discord&logoColor=white)](https://discord.gg/4945dXZVW5)

<p align="center">
  <img src="./assets/pi-baton-icon-512.png" alt="Pi Baton icon" width="192" height="192" />
</p>

[![CI](https://github.com/eiei114/pi-baton/actions/workflows/ci.yml/badge.svg)](https://github.com/eiei114/pi-baton/actions/workflows/ci.yml)
[![Publish](https://github.com/eiei114/pi-baton/actions/workflows/publish.yml/badge.svg)](https://github.com/eiei114/pi-baton/actions/workflows/publish.yml)
[![Auto Release](https://github.com/eiei114/pi-baton/actions/workflows/auto-release.yml/badge.svg)](https://github.com/eiei114/pi-baton/actions/workflows/auto-release.yml)
[![npm version](https://img.shields.io/npm/v/pi-baton.svg)](https://www.npmjs.com/package/pi-baton)
[![npm downloads](https://img.shields.io/npm/dm/pi-baton.svg)](https://www.npmjs.com/package/pi-baton)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Pi package](https://img.shields.io/badge/pi-package-purple.svg)](https://pi.dev/packages)
[![Trusted Publishing](https://img.shields.io/badge/npm-Trusted%20Publishing-blue.svg)](docs/release.md)
<a href="https://buymeacoffee.com/ekawano114m"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" width="217" height="60"></a>

> Run YAML-defined review loops in Pi with per-step model switching and isolated step context.

## What this is

Pi Baton is a Pi-native workflow baton runner. Define `implement → review → fix` loops in YAML, and let Pi Baton execute them with automatic baton handoff between isolated subagent steps.

## Features

- **Per-step model switching** — fast model for implement, strong model for review
- **Isolated step context** — no shared conversation pollution between steps
- **Structured review contract** — `accept`/`reject` with mandatory findings or acceptance notes
- **Live progress widget** — see which step is running, its agent, and judgment in real time

## Install

Install the published npm package with Pi:

```bash
pi install npm:pi-baton
```

Pin a specific version when you want reproducible installs:

```bash
pi install npm:pi-baton@0.10.4
```

Release status snapshot as of 2026-12-23: `0.10.4` is the newest version published
on npm. `0.10.5` is prepared in [`CHANGELOG.md`](CHANGELOG.md) but is
**not yet published** — it becomes installable only after a maintainer dispatches
a release action (see [`docs/release.md`](docs/release.md)). Until then, pin
`@0.10.4` or omit the version.

Install into the current project instead of your user Pi settings:

```bash
pi install npm:pi-baton -l
```

Or install from GitHub:

```bash
pi install git:github.com/eiei114/pi-baton
```

Try it without permanently installing:

```bash
pi -e npm:pi-baton
```

## Quick start

Try this package locally from a clone of this repository:

```bash
pi -e .
```

Then run:

```txt
/baton:new        create a workflow scaffold
/baton:start      choose workflow + task brief → idle run
/baton:run        execute run to terminal state (with live widget)
/baton:status     show the active run summary, or the most recent finished run
/baton:history    list recent completed or failed runs (optional count, e.g. /baton:history 25)
/baton:inspect    choose a terminal run and inspect its structured step summaries (optional count, e.g. /baton:inspect 15)
```

Use `/baton:status` for the active run or the single most recent finished run. Use `/baton:history` to find a recent completed or failed run and its run directory; use `/baton:inspect` to choose one of those runs and read its bounded structured step summaries and review decision. `/baton:inspect` never opens raw output.

`/baton:status` keeps one field per line: the task brief and the failure reason are collapsed to a single line and cut at 300 code points with a trailing `…`, so a long brief or a multi-line step failure cannot push `run state`, `iteration count` and `run directory` out of the notice. `/baton:history` rows bound the workflow name and last step the same way, and the `/baton:run` result notice bounds its `failure` line with the same 300-code-point cut, keeping `state`, `last step`, `iteration count` and `run directory` on their own lines. The run manifest keeps the full task brief and the full failure reason on disk.

`/baton:history` shows the 10 newest terminal runs by default. When older terminal runs exist beyond that limit, it adds one line — `(N older terminal run(s) not shown; use /baton:history <count> to list more)` — so the newest ten are never presented as the whole history. Pass an optional count, e.g. `/baton:history 25`, to list more runs (clamped to a hard cap of 20). Once the effective limit is the hard cap, the line states the cap instead — `(N older terminal run(s) not shown; /baton:history lists at most 20)` — because a bigger count cannot list more. When more than 200 run directories exist, one extra line notes that the history scan stopped after 200 run directories, so even older runs are not counted. A count below 1 or a non-numeric argument warns and lists nothing.

`/baton:inspect` offers the same window: the 10 newest terminal runs by default, or an optional count, e.g. `/baton:inspect 15`, to reach older runs (clamped to the same hard cap of 20). When runs are out of reach the chooser prompt says so — `Choose a completed or failed run (newest 10 of 34):` — and once the effective limit is the hard cap it states `/baton:inspect lists at most 20` instead of inviting a bigger count, plus the scan-cap note past 200 run directories and the skipped-manifest count. A count above the cap is reported in one info line rather than silently offering fewer runs. With nothing withheld the prompt reads exactly `Choose a completed or failed run:`, and a count below 1 or a non-numeric argument warns and opens no chooser.

`/baton:status` and `/baton:history` need an interactive Pi session: from a non-interactive or headless host they warn `Pi Baton commands require interactive UI.` and return without reading run state.

If `.pi/baton/active-run.json` is damaged or its run manifest is missing or incomplete, `/baton:status` warns instead of reporting no run, and `/baton:start` refuses to overwrite the pointer. Repair or move `.pi/baton/active-run.json`, then use `/baton:history` to pick the run.

Builtin workflows work out of the box — no agent setup required:

- `Default Review Loop` (`implement → review → fix`)
- `Two-Stage Review Gauntlet` (`draft → technical_review → editorial_review`, with rejects routed through `fix`)

## Prerequisites

Pi Baton ships builtin `worker` and `reviewer` subagents under `agents/`. They work with your current Pi model.

To override with custom agents, place `.md` files under:

```
.pi/agents/worker.md
.pi/agents/reviewer.md
```

Discovery order: project `.pi/agents/` → user `~/.pi/agent/agents/` → pi-baton builtin.

## Workflow authoring

See [`docs/workflows.md`](docs/workflows.md) for an end-to-end walkthrough: step kinds, transitions, the review contract, `iteration_cap`, model overrides, and agent discovery order.

```txt
/baton:new
```

Pick a name; a scaffold derived from `default-review-loop` is written to `.pi/baton/workflows/` and opened in your editor. The scaffold includes `<your-fast-model>` / `<your-strong-model>` placeholders for step-level model overrides. Your edit is validated before it is saved: an invalid edit warns `Workflow validation failed: …` and re-opens the editor with your text, while cancelling keeps the valid scaffold on disk.

The shipped `workflows/` directory also includes `two-stage-review-gauntlet.yaml`, a second builtin graph that demonstrates chaining two review gates before completion.

### Workflow YAML reference

```yaml
name: My Review Loop
iteration_cap: 5
steps:
  implement:
    agent: worker
    model: openai/gpt-5.4        # optional: fast model
    prompt: work prompt
    next: review
  review:
    agent: reviewer
    model: anthropic/claude-opus-4-5  # optional: strong model
    prompt: review prompt
    on_accept: _complete         # or a step name
    on_reject: fix
  fix:
    agent: worker
    model: openai/gpt-5.4
    prompt: fix prompt
    next: review
```

- `on_accept: _complete` ends the run.
- `iteration_cap` prevents infinite review loops — the run fails at the cap.
- Review agents must return `accept`/`reject` with findings or acceptance notes.

## Package contents

| Path | Purpose |
|---|---|
| `extensions/` | Slash-command entrypoints (`/baton:new`, `/baton:start`, `/baton:run`, `/baton:status`, `/baton:history`, `/baton:inspect`) |
| `lib/` | Workflow parser, run engine, subagent runner, review contract, UI widget |
| `agents/` | Builtin `worker` and `reviewer` subagent definitions |
| `workflows/` | Builtin workflows (`default-review-loop.yaml`, `two-stage-review-gauntlet.yaml`) |
| `assets/` | README / package branding assets |
| `docs/` | Workflow authoring guide, release and maintainer documentation |

## Development

```bash
npm install
npm run ci
```

## Release

This package uses npm Trusted Publishing with GitHub Actions OIDC — no `NPM_TOKEN` is required.

```bash
npm version patch
git push
```

Merging a version bump to `main` does **not** release or publish it: nothing is
published until a maintainer completes a documented, maintainer-controlled
release action — explicitly dispatching `.github/workflows/auto-release.yml` on
`main`, pushing a `v*.*.*` tag, publishing a GitHub Release, or explicitly
dispatching `.github/workflows/publish.yml`. Until then the new version is not
installable from npm, so keep the pinned install example above on the newest
published version. See [`docs/release.md`](docs/release.md) for the release flow
and requirements.

## Security

Pi packages can execute code with your local permissions. Review extensions before installing third-party packages.

For vulnerability reporting, see [`SECURITY.md`](SECURITY.md).

## Links

- npm: https://www.npmjs.com/package/pi-baton
- GitHub: https://github.com/eiei114/pi-baton
- Issues: https://github.com/eiei114/pi-baton/issues

## License

MIT
