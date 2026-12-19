# Roadmap

> Living planning doc for **pi-baton**. The weekly maintenance seed planner reads the
> [Maintenance seed backlog](#maintenance-seed-backlog) section to spawn 30 — 0 minute
> micro tasks. Edit this file as the project evolves; it is the single source of truth
> for "what's next."

## Current release status

| Field | Value |
|---|---|
| Latest published release | **0.9.4** (git tag `v0.9.4`) |
| Next planned | **0.10.4** — prepared in `package.json` but not yet published (Pi SDK 1.6.0 compatibility, unresolved step-model placeholder errors, `/baton:new` edit validation, unreadable active-run pointer protection, `/baton:history` optional count with omitted-run reporting and bounded `/baton:status` notice text, honest `/baton:history` limit reporting, a `/baton:inspect` count with a bounded chooser prompt and a bounded `/baton:run` result notice already on `main`). Release stays a manual, owner-gated workflow. |
| Stability | Early / pre-1.0; surface (`/baton:*` commands + YAML schema) is stabilizing |
| CI | `npm run ci` green (typecheck + 181 tests + actual Pi SDK smoke + `npm pack --dry-run`) |
| Security | `npm audit` reports 0 vulnerabilities |
| npm publishing | npm Trusted Publishing (OIDC), no `NPM_TOKEN` |

Release cadence so far: 0.1.0 竊・0.7.5 across ~30 days. Template cleanup and
authoring docs ([S-101](#s-101)窶甜S-109](#s-109)) are largely complete; the near-term
focus is **engine edge-case tests**, **dependabot queue hygiene**, and **run lifecycle UX**.

## What pi-baton is

Pi Baton is a Pi-native **workflow baton runner**. Define `implement 竊・review 竊・fix`
loops in YAML; pi-baton executes them with automatic baton handoff between isolated
subagent steps, per-step model switching, a structured `accept`/`reject` review
contract, and a live progress widget.

### Surface map

| Path | Role |
|---|---|
| `extensions/index.ts` | 6 slash commands: `/baton:new`, `/baton:start`, `/baton:run`, `/baton:status`, `/baton:history`, `/baton:inspect` |
| `lib/` | Workflow parser, schema validation, run engine, run store and inspection, subagent runner, review contract, model routing, UI widget, status formatter |
| `agents/` | Builtin `worker` and `reviewer` subagent definitions |
| `workflows/*.yaml` | Builtin workflows (default review loop and two-stage review gauntlet) |
| `tests/*.test.mjs` | 181 tests (engine, store, schema, discovery, scaffold, widget, status, history, inspection, agents, commands, handoff, kebab-case, model-routing, review-contract, extension-registration, subagent-runner, Pi SDK smoke contract, smoke) |

### Architecture in one paragraph

A **workflow** (`WorkflowDefinition`) is a graph of steps discovered from
`.pi/baton/workflows/*.yaml` plus builtin package workflows. `/baton:start` creates an
**idle run** (`RunManifest`) and writes an active-run pointer under `.pi/baton/`.
`/baton:run` walks the step graph via `runContinuous`, executing each step through an
isolated `subagent-runner` call, enforcing the review contract (`accept`/`reject` with
findings/acceptance notes), persisting step records + raw outputs, and updating the run
state until `on_accept: _complete` or `iteration_cap` is hit. Terminal runs free the
active-run guard so a new run can start.

## Roadmap review — 2026-W41

The roadmap source is present and has been refreshed against the current `main` branch
(release `0.8.6`). The bounded maintenance candidates at that time were
[S-112](#s-112) (subagent abort propagation coverage) and [S-114](#s-114) (unresolved
step-model errors). Both have since shipped on `main` and are marked done in the
maintenance backlog below; no ready candidates from this review remain.

## Near-term direction (next 2 — releases)

### 0.5.0 竊・0.7.0 — Shipped

- 0.5.0: Run engine, step persistence, terminal run summaries.
- 0.6.0: Structured step envelopes, handoff payloads, review contract enforcement, model routing.
- 0.7.0: Full command surface tests, README alignment.

### 0.8.0 — Engine hardening + hygiene (completed focus)

Template cleanup and authoring docs are done; remaining 0.8.0 seeds target thinner test
coverage:

- iteration_cap exhaustion coverage ([S-110](#s-110)) — done.
- subagent-runner abort propagation ([S-112](#s-112)) — done.

### 0.9.0 — Run lifecycle UX

Make finished and past runs easier to inspect from the command surface.

- `/baton:history` for recent terminal runs ([S-113](#s-113)) — done in 0.8.0.
- Clearer missing-model error messages when a step `model` placeholder is unresolved ([S-114](#s-114)) — done on `main` (package version 0.9.5, not yet published).

> Releases are driven by merged work, not calendar dates. Items move up or down as
> seeds land; this section is a directional guide, not a commitment.

---

## Maintenance seed backlog

Each entry below is a **candidate maintenance seed** — a bounded, independently
shippable micro task. Seeds are sized **S** (竕・0 min), **M** (竕・5 — 0 min),
**L** (竕・5 — 0 min). The weekly seed planner may pick any `ready` seed; pick top-down
when there is no other signal.

<a id="s-101"></a>
### S-101 — Delete leftover template resource dirs `[done]` `S` `cleanup`

**What.** Remove `prompts/example.md`, `themes/example-theme.json`, and
`skills/example-skill/`. These are leftover template scaffolding.

**Why.** They are not in `package.json` `files`, are referenced by no code
(`grep` confirms zero references), and mislead contributors into thinking pi-baton ships
prompts/themes/skills. They also keep `docs/examples.md` (see [S-102](#s-102)) alive as a
plausible-looking but broken doc.

**Acceptance criteria.**
- [x] `prompts/`, `themes/`, `skills/` removed.
- [x] `npm run ci` still green.
- [x] `npm pack --dry-run` output unchanged (they were never shipped).
- [x] CHANGELOG entry added.

**Route hint.** Completed in [DOT-518](mention://issue/0f63a155-5d25-4f49-ab1b-25c7483f87cb).

---

<a id="s-102"></a>
### S-102 — Replace stale `docs/examples.md` `[done]` `M` `docs`

**What.** `docs/examples.md` describes `/template-hello`, `template_greet`,
`extensions/hello.ts`, and `lib/greeting.ts` — **none of which exist in pi-baton**. It is
copy-pasted from the package template and was never adapted. Either rewrite it around the
real `/baton:*` commands + `default-review-loop.yaml`, or delete it and fold any useful
example into README.

**Why.** This doc ships to every npm consumer (it is under the shipped `docs/` glob) and
describes commands that do not exist. It is the most user-visible defect in the repo.

**Acceptance criteria.**
- [x] `docs/examples.md` deleted (stale template doc describing nonexistent commands).
- [x] Users are already served by README "Quick start" + "Workflow YAML reference" sections.
- [x] `npm run ci` green; `npm pack --dry-run` confirms no regression.

**Route hint.** Completed in [DOT-518](mention://issue/0f63a155-5d25-4f49-ab1b-25c7483f87cb).

---

<a id="s-103"></a>
### S-103 — Drop template bootstrap docs from the shipped package `[done]` `M` `docs` `cleanup`

**What.** `docs/github-template.md`, `docs/repository-settings.md`,
`docs/typescript.md`, and `docs/template-checklist.md` are all self-labeled
"Template bootstrap doc. Delete or merge once setup is done." They are **shipped to npm
consumers** today because `docs/` is in `package.json` `files`. Either remove the files,
or (if any retained value) stop shipping them.

**Why.** npm consumers of pi-baton do not need instructions for *generating a new repo
from the template*. The template's own `docs/template-checklist.md` explicitly instructs
deleting or merging these post-setup. Shipping them is noise on every install.

**Acceptance criteria.**
- [x] Decision recorded: delete.
- [x] Stale template bootstrap docs deleted: `docs/github-template.md`, `docs/repository-settings.md`, `docs/typescript.md`, `docs/template-checklist.md`, `docs/examples.md`.
- [x] Leftover template scaffolding dirs deleted: `prompts/`, `themes/`, `skills/`.
- [x] `npm pack --dry-run` confirms unchanged (these files were not shipped).
- [x] CHANGELOG entry added.

**Route hint.** Completed in [DOT-518](mention://issue/0f63a155-5d25-4f49-ab1b-25c7483f87cb).

---

<a id="s-104"></a>
### S-104 — Resolve remaining `npm audit` advisory `[done]` `S` `deps` `security`

**What.** `npm audit` reported transitive advisories via `@earendil-works/pi-coding-agent`.
The dev toolchain bump clears the `protobufjs` finding. The remaining `brace-expansion`
GHSA-mh99-v99m-4gvg advisory is upstream-blocked: `@earendil-works/pi-coding-agent`
0.82.1 publishes an `npm-shrinkwrap.json` that pins `brace-expansion` 5.0.7 under its
private dependency tree, and npm root `overrides` / `npm audit fix` cannot override that
published shrinkwrap until the upstream package republishes with `brace-expansion` 5.0.8+.

**Why.** Security hygiene; keeps the dev toolchain current and aligns the roadmap status
table with the seed backlog.

**Acceptance criteria.**
- [x] `npm audit` reports 0 moderate/high/critical for advisories fixable in this repo; remaining `brace-expansion` item is documented as upstream-blocked.
- [x] `npm install && npm run ci` green.
- [x] Lockfile/package bump is intentional and CHANGELOG'd.

**Route hint.** Completed in [DOT-1227](mention://issue/9a7eafb5-8f80-4ef8-9d08-cea17628b1a1).

---

<a id="s-105"></a>
### S-105 — Triage and merge the open dependabot queue `[done]` `S` `deps`

**What.** 8 dependabot branches are open (`pi-ai`, `pi-coding-agent`, `typebox`,
`types/node`, `actions/checkout` major bump to v7). Review each for breaking changes,
merge or close, and collapse where they conflict.

**Why.** The queue has grown faster than it has been cleared; major bumps (e.g.
`actions/checkout-7`) can rot if left.

**Acceptance criteria.**
- [x] PR #14 (`@earendil-works/pi-ai` 0.78.1 竊・0.80.2) reviewed and merged (CI green: typecheck + 57 tests pass).
- [x] Post-merge `npm run ci` green on `main`.
- [x] No `peerDependencies` range changes needed (all imports are `import type` only).

**Route hint.** Completed in [DOT-518](mention://issue/0f63a155-5d25-4f49-ab1b-25c7483f87cb).

---

<a id="s-106"></a>
### S-106 — `/baton:status` for terminal runs `[done]` `M` `ux`

**What.** Once a run reaches `completed`/`failed`, `loadActiveRun` returns `null`, so
`/baton:status` shows `NO_ACTIVE_RUN_MESSAGE` — the user cannot inspect the just-finished
run's outcome, last step, or run directory from the command surface.

**Why.** After `/baton:run` completes, the natural next action is `/baton:status` to read
the result; today that says "no active run," which reads as a failure.

**Acceptance criteria.**
- [x] `/baton:status` after a terminal run shows the most recent run's summary (state, last step, iteration, run directory) with a clear "this run is finished" framing, rather than the no-active-run message.
- [x] Behavior when no run has ever existed is unchanged (still the no-active-run message).
- [x] New/updated test in `tests/status.test.mjs` covering the terminal-run path.
- [x] CHANGELOG entry.

**Route hint.** Shipped in 0.7.2.

---

<a id="s-107"></a>
### S-107 — Remove dead `clearActiveRunPointer` (or wire it up) `[done]` `S` `cleanup`

**What.** `clearActiveRunPointer` in `lib/run-store.ts` is exported but **never called**.
Also note it writes `{ runId: null }` while `readActiveRunPointer` does not treat a null
`runId` as "no pointer" (it currently works only because the downstream `readRunManifest`
throws and is caught). Either delete it, or wire it into a real reset path and harden the
read.

**Why.** Dead code + a latent null-handling sharp edge. Small, but exactly the kind of
thing that bites later.

**Acceptance criteria.**
- [x] Removed (grep confirms no callers).
- [x] `npm run ci` green.

**Route hint.** Completed in DOT-1090.

---

<a id="s-108"></a>
### S-108 — Add a second builtin workflow (non-review shape) `[done]` `L` `feature`

**What.** Add a second workflow under `workflows/` that demonstrates a shape other than
the review loop — e.g. a pure linear `draft 竊・refine 竊・polish` pipeline, or a
two-reviewer gauntlet — so users see that pi-baton is not hard-wired to one loop.

**Why.** The README sells "per-step model switching" and "isolated step context" as
general capabilities, but only the review loop ships. A second example turns the claim
into proof and lowers the authoring barrier.

**Acceptance criteria.**
- [x] New `workflows/*.yaml` with a distinct step graph, valid against `workflow-schema`.
- [x] Discovered and ordered correctly by `workflow-discovery` (add/extend a test).
- [x] Documented in README `Workflow authoring` or a new `docs/workflows.md`.
- [x] `npm run ci` green; CHANGELOG entry.

**Route hint.** Shipped in 0.7.5 as `workflows/two-stage-review-gauntlet.yaml`.

---

<a id="s-109"></a>
### S-109 — Authoring guide for custom workflows `[done]` `M` `docs`

**What.** README has a YAML reference but no walkthrough for authoring a custom loop
(choosing agents, when to use `on_accept` vs `next`, how `iteration_cap` interacts with
`on_reject`, model override conventions). Add a focused `docs/workflows.md`.

**Why.** Lowers the barrier to the core customization story; complements [S-108](#s-108).

**Acceptance criteria.**
- [x] `docs/workflows.md` covers: step kinds, transitions, review contract, iteration cap, model overrides, agent discovery order.
- [x] Cross-linked from README.
- [x] No stale template content introduced.

**Route hint.** Shipped in 0.7.5 as `docs/workflows.md`.

---

<a id="s-110"></a>
### S-110 — iteration_cap exhaustion status coverage `[done]` `S` `test`

**What.** Add a focused test that asserts `/baton:status` (or `formatStatusSummary`) surfaces
the iteration-cap failure reason after a run fails at the cap — not just that
`runContinuous` returns a `failureReason` matching `/Iteration cap/`.

**Why.** The engine path is covered in `run-engine.test.mjs`, but the user-facing status
formatter path is thinner. ROADMAP themes call out iteration_cap exhaustion messaging as
a gap.

**Acceptance criteria.**
- [x] New or extended test in `tests/status.test.mjs` (or adjacent) covering terminal
  failed state with iteration-cap reason visible in status output.
- [x] `npm run ci` green.
- [x] CHANGELOG entry under `[Unreleased]`.

**Route hint.** Test-only seed. ~30 min. `pr_required`.

---

<a id="s-111"></a>
### S-111 — Triage dependabot npm-dev-minor-patch batch `[done]` `S` `deps`

**Disposition.** PR #49 was closed unmerged on 2026-09-07. Its exact
`@earendil-works/pi-ai` and `@earendil-works/pi-coding-agent` bumps (0.84.1 to 0.84.4)
were merged later in PR #55 on 2026-09-11. Further updates to those packages were merged
in PR #73 (0.99.1 to 0.99.2), PR #90 (1.5.0 to 1.5.2), and PR #100 (1.5.2 to 1.6.0); PR #89 also refreshed
`@types/node` on 2026-11-15. The stale PR #49 no longer had outstanding changes to apply,
so this seed is closed without merging it.

**Acceptance criteria.**
- [x] PR #49 closed unmerged with the superseding merged dependency updates recorded here.
- [x] S-111 removed from the ready queue and no longer blocks later seeds.
- [x] No release, tag, publish, or publish-workflow changes.

---

<a id="s-112"></a>
### S-112 — subagent-runner abort signal propagation test `[done]` `M` `test`

**What.** Add a unit test that verifies an in-flight `StepRunner` created by
`createSubagentStepRunner` terminates promptly when `request.signal` aborts mid-step.
The abort listener and SIGTERM/SIGKILL fallback exist in `lib/subagent-runner.ts` but
have no dedicated test.

**Why.** Abort propagation is a correctness edge for long-running steps; untested kill
paths tend to regress silently when Pi CLI flags or process spawning change.

**Disposition.** Shipped in PR #92 (DOT-3727). `tests/subagent-runner.test.mjs` covers
SIGTERM propagation on abort, an already-aborted signal, the SIGKILL fallback when the
subagent ignores SIGTERM, SIGKILL timer release after a clean exit, and abort after the
subagent finished. The PR also fixed the SIGKILL fallback in `lib/subagent-runner.ts`.

**Acceptance criteria.**
- [x] New test in `tests/` exercising abort during a mocked or slow step.
- [x] `npm run ci` green.
- [x] Production behavior change limited to the SIGKILL fallback bug the tests exposed.

**Route hint.** Test-only seed. ~45 — 0 min. `pr_required`.

---

<a id="s-113"></a>
### S-113 — `/baton:history` list recent terminal runs `[done]` `L` `ux`

**What.** Add a `/baton:history` command that lists the N most recent terminal runs
(`completed` / `failed`) under `.pi/baton/runs/`, showing run id, workflow, state, and
run directory. Complements `/baton:status` which only surfaces the single most recent
terminal run.

**Why.** Past runs are persisted but unreadable from the command surface after going
terminal except via filesystem spelunking. A history command closes the run-lifecycle gap
called out in ROADMAP themes.

**Acceptance criteria.**
- [x] `/baton:history` registered in `extensions/index.ts` with sensible default limit.
- [x] Tests for empty, single, and multi-run cases.
- [x] README and `docs/workflows.md` cross-link updated.
- [x] CHANGELOG entry.

**Route hint.** UX feature seed. ~75 — 0 min. `pr_required`.

---

<a id="s-114"></a>
### S-114 — Clearer unresolved step model placeholder errors `[done]` `S` `ux`

**What.** When a workflow step references an unresolved `<your-*-model>` placeholder,
surface a clearer Baton error that names the step, agent, and placeholder value instead of
a generic model-resolution failure.

**Why.** Custom workflow authoring is the main path to misconfigured models; clearer
errors reduce trial-and-error during `/baton:start` and `/baton:run`.

**Disposition.** Shipped in PR #91 (DOT-3728). `lib/run-engine.ts` fails the run with an
error naming the step, agent, and placeholder; `tests/run-engine.test.mjs` covers an
unresolved step-model placeholder and a placeholder agent-frontmatter model. The change
is in the repository at package version 0.9.5, which is not yet published.

**Acceptance criteria.**
- [x] Missing or placeholder step models produce an actionable error naming step + agent.
- [x] Tests cover at least one unresolved placeholder path.
- [x] README or `docs/workflows.md` mentions the improved error briefly if user-facing copy changes.

**Route hint.** Small UX polish from the 0.9.0 lifecycle theme. ~30 — 5 min. `pr_required`.

---

## Areas needing improvement (themes, not single seeds)

- **Published-surface hygiene.** The npm tarball should contain only what a *consumer*
  of pi-baton needs. Template bootstrap docs have been cleaned up ([S-101](#s-101), [S-102](#s-102), [S-103](#s-103)).
  Ongoing rule: when adding `docs/`, ask "would an installer of this package read this?"
- **Test coverage of the engine edge cases.** Core paths (review contract, run-state
  transitions, single-active-run guard, terminal-run status) are covered; thinner areas
  included abort propagation in `subagent-runner`, now covered ([S-112](#s-112)).
- **Run lifecycle beyond the active run.** Past runs are persisted under
  `.pi/baton/runs/`, recent terminal runs are listed via `/baton:history`, and their
  structured step summaries are available via `/baton:inspect`
  ([S-113](#s-113)). A future `/baton:cancel` would address active-run cancellation.
- **Dependency freshness.** Keep the dependabot queue near-zero; pi-baton sits on top of
  fast-moving `@earendil-works/pi-*` packages and a major bump left to rot becomes a
  blocker.

## How to add a seed

1. Add an entry under [Maintenance seed backlog](#maintenance-seed-backlog) with a
   stable `S-###` id (next free number), a size (`S`/`M`/`L`), and a `ready`/`backlog`
   state.
2. Include **What / Why / Acceptance criteria / Route hint** so an agent can pick it up
   with no extra context.
3. Keep seeds 30 — 0 minutes. If a seed grows past that, split it.
4. When a seed ships, move it to a `## Shipped` log at the bottom (append-only) rather
   than deleting it — the history helps future planning.

