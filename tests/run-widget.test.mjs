import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";

const widget = await import("../lib/run-widget.ts");
const { getPackageWorkflowsDir } = await import("../lib/paths.ts");
const { loadWorkflowFromPath } = await import("../lib/workflow-discovery.ts");

const manifest = {
  id: "run-1",
  state: "running",
  workflowId: "default-review-loop",
  workflowName: "Default Review Loop",
  workflowPath: "ignored",
  workflowSource: "builtin",
  taskBrief: "Add a progress widget during baton runs",
  targetDirectory: "/tmp",
  entryStep: "implement",
  currentStep: "review",
  lastStep: "implement",
  iteration: 0,
  iterationCap: 5,
  createdAt: "2026-06-13T00:00:00.000Z",
  updatedAt: "2026-06-13T00:00:00.000Z",
};

test("buildRunWidgetLines shows current step while running", async () => {
  const workflow = await loadWorkflowFromPath(
    join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
    { id: "default-review-loop", source: "builtin" },
  );

  const lines = widget.buildRunWidgetLines({
    phase: "step-start",
    manifest,
    workflow,
    stepName: "review",
    step: workflow.steps.review,
  });

  assert.match(lines.join("\n"), /running review/);
  assert.match(lines.join("\n"), /brief: Add a progress widget/);
});

const EMOJI = "\uD83D\uDE00";
// A split pair would leave a lone surrogate, which is not valid well-formed Unicode.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function widgetValue(lines, prefix) {
  const line = lines.find((entry) => entry.startsWith(prefix));
  assert.ok(line, `expected a widget line starting with ${prefix}`);
  return line.slice(prefix.length);
}

function stepDoneLines({ taskBrief = manifest.taskBrief, summary = "Step accepted" } = {}) {
  return widget.buildRunWidgetLines({
    phase: "step-done",
    manifest: { ...manifest, taskBrief },
    workflow: { steps: {} },
    stepName: "implement",
    step: { agent: "worker", kind: "linear" },
    envelope: { summary },
  });
}

test("buildRunWidgetLines drops a whole emoji when the brief cut lands inside it", () => {
  const brief = widgetValue(
    stepDoneLines({ taskBrief: `${"a".repeat(68)}${EMOJI}${"b".repeat(10)}` }),
    "brief: ",
  );

  assert.equal(brief, `${"a".repeat(68)}...`);
  assert.ok(brief.length <= 72, `the cut line must fit the 72 code unit limit, got ${brief.length}`);
  assert.doesNotMatch(brief, LONE_SURROGATE);
});

test("buildRunWidgetLines drops a whole emoji when the summary cut lands inside it", () => {
  const summary = widgetValue(
    stepDoneLines({ summary: `${"a".repeat(92)}${EMOJI}${"b".repeat(10)}` }),
    "summary: ",
  );

  assert.equal(summary, `${"a".repeat(92)}...`);
  assert.ok(summary.length <= 96, `the cut line must fit the 96 code unit limit, got ${summary.length}`);
  assert.doesNotMatch(summary, LONE_SURROGATE);
});

test("buildRunWidgetLines drops a whole emoji when the failure reason cut lands inside it", () => {
  const lines = widget.buildRunWidgetLines({
    phase: "run-end",
    manifest,
    workflow: { steps: {} },
    result: {
      state: "failed",
      lastStep: "implement",
      failureReason: `${"a".repeat(92)}${EMOJI}${"b".repeat(10)}`,
    },
  });
  const failure = widgetValue(lines, "failure: ");

  assert.equal(failure, `${"a".repeat(92)}...`);
  assert.ok(failure.length <= 96, `the cut line must fit the 96 code unit limit, got ${failure.length}`);
  assert.doesNotMatch(failure, LONE_SURROGATE);
});

test("buildRunWidgetLines truncates short and non-astral text exactly as before", () => {
  assert.equal(widgetValue(stepDoneLines({ taskBrief: "  short    brief  " }), "brief: "), "short brief");

  const brief = widgetValue(stepDoneLines({ taskBrief: "b".repeat(80) }), "brief: ");
  assert.equal(brief, `${"b".repeat(69)}...`);
  assert.equal(brief.length, 72);

  const summary = widgetValue(stepDoneLines({ summary: "c".repeat(100) }), "summary: ");
  assert.equal(summary, `${"c".repeat(93)}...`);
  assert.equal(summary.length, 96);
});

test("buildRunStatusText reflects active step", () => {
  const status = widget.buildRunStatusText({
    phase: "step-start",
    manifest,
    workflow: { steps: {} },
    stepName: "implement",
  });

  assert.equal(status, "baton: implement");
});

test("buildRunStepChecklist marks current and completed steps", async () => {
  const workflow = await loadWorkflowFromPath(
    join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
    { id: "default-review-loop", source: "builtin" },
  );

  const checklist = widget.buildRunStepChecklist(workflow, {
    phase: "step-start",
    manifest,
    workflow,
    stepName: "review",
    step: workflow.steps.review,
  });

  assert.ok(checklist.some((line) => line.startsWith("✓ implement")));
  assert.ok(checklist.some((line) => line.startsWith("> review")));
});

// Pi SDK 1.6.0 made component render() return readonly string[] and has Container
// return the same cached array while its children are unchanged; 1.7.0 through
// 1.10.0 keep both.
// Baton never renders through a Container subclass or a component factory: it hands a
// fresh string[] to ctx.ui.setWidget on every progress update. These tests prove the
// arrays are new values per render and that later renders never mutate an earlier one,
// which is the behavior the render contract makes load-bearing.
test("widget builders return a fresh array per call", async () => {
  const workflow = await loadWorkflowFromPath(
    join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
    { id: "default-review-loop", source: "builtin" },
  );

  const update = {
    phase: "step-start",
    manifest,
    workflow,
    stepName: "review",
    step: workflow.steps.review,
  };
  const first = widget.buildRunWidgetLines(update);
  const second = widget.buildRunWidgetLines(update);

  assert.deepEqual(first, second, "the same update must render the same lines");
  assert.notEqual(first, second, "each call must own its array, not share a cache");
  first.push("caller-owned line");
  assert.deepEqual(second, widget.buildRunWidgetLines(update),
    "mutating one caller's array must not affect a later render");
});

test("run UI hands a new array to setWidget on every update", async () => {
  const { createRunUiController } = await import("../lib/run-ui.ts");
  const workflow = await loadWorkflowFromPath(
    join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
    { id: "default-review-loop", source: "builtin" },
  );
  const widgets = [];
  const ctx = {
    hasUI: true,
    ui: {
      theme: { fg: (_tone, text) => text },
      setWidget(key, content, options) {
        widgets.push({ key, content, options });
      },
      setStatus() {},
    },
  };
  const controller = createRunUiController(ctx);

  const updates = [
    { phase: "run-start", manifest, workflow },
    { phase: "step-start", manifest, workflow, stepName: "implement", step: workflow.steps.implement },
    { phase: "step-start", manifest, workflow, stepName: "review", step: workflow.steps.review },
  ];
  const snapshots = [];
  for (const update of updates) {
    controller.onProgress(update);
    snapshots.push(widgets.at(-1).content.slice());
  }

  assert.equal(widgets.length, updates.length);
  for (const [index, widget] of widgets.entries()) {
    assert.equal(widget.key, "baton-run");
    assert.deepEqual(widget.options, { placement: "aboveEditor" });
    assert.ok(Array.isArray(widget.content));
    assert.notEqual(widget.content, widgets[index - 1]?.content,
      "a render must not reuse the array from the previous render");
    assert.deepEqual(widget.content, snapshots[index],
      "later renders must not mutate an earlier rendered array");
  }
  assert.notDeepEqual(snapshots[1], snapshots[2], "each step renders its own progress");
});
