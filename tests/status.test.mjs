import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const { formatHistorySummary, formatStatusSummary, NO_ACTIVE_RUN_MESSAGE, STATUS_MAX_TEXT_CODE_POINTS } = await import("../lib/status.ts");
const { runContinuous } = await import("../lib/run-engine.ts");
const { createIdleRun, loadMostRecentTerminalRun, updateRunState } = await import("../lib/run-store.ts");
const { getPackageWorkflowsDir } = await import("../lib/paths.ts");

function reviewOutput(judgment) {
  return `reviewed\n\`\`\`json\n${JSON.stringify({
    summary: "review summary",
    judgment,
    ...(judgment === "accept"
      ? { acceptanceNote: "approved" }
      : { findings: ["needs fix"] }),
  })}\n\`\`\``;
}

function workerOutput(summary) {
  return `done\n\`\`\`json\n${JSON.stringify({ summary })}\n\`\`\``;
}

const manifest = {
  id: "20260620000000-abcd1234",
  state: "idle",
  workflowId: "default-review-loop",
  workflowName: "Default Review Loop",
  workflowPath: "ignored",
  workflowSource: "builtin",
  taskBrief: "Ship start/status commands",
  targetDirectory: "/tmp",
  entryStep: "implement",
  currentStep: "implement",
  lastStep: null,
  iteration: 0,
  iterationCap: 2,
  createdAt: "2026-06-20T00:00:00.000Z",
  updatedAt: "2026-06-20T00:00:00.000Z",
};

test("formatStatusSummary reports workflow, brief, steps, state, and iteration", () => {
  const summary = formatStatusSummary(manifest);

  assert.match(summary, /workflow: Default Review Loop/);
  assert.match(summary, /task brief: Ship start\/status commands/);
  assert.match(summary, /last step: \(none\)/);
  assert.match(summary, /current step: implement/);
  assert.match(summary, /run state: idle/);
  assert.match(summary, /iteration count: 0/);
  assert.match(summary, /run directory: \.pi\/baton\/runs\/20260620000000-abcd1234/);
});

test("status and history summaries use the same relative run-directory format", () => {
  const statusDirectory = formatStatusSummary(manifest).match(/^run directory: (.+)$/m)?.[1];
  const historyDirectory = formatHistorySummary({ runs: [manifest], skippedCount: 0, omittedCount: 0 }).split(" | ").at(-1);

  assert.equal(statusDirectory, ".pi/baton/runs/20260620000000-abcd1234");
  assert.equal(historyDirectory, statusDirectory);
});

test("formatStatusSummary shows last step after progress", () => {
  const summary = formatStatusSummary({
    ...manifest,
    state: "running",
    currentStep: "review",
    lastStep: "implement",
    iteration: 1,
  });

  assert.match(summary, /last step: implement/);
  assert.match(summary, /current step: review/);
  assert.match(summary, /run state: running/);
  assert.match(summary, /iteration count: 1/);
});

test("formatStatusSummary shows finished framing for terminal runs", () => {
  const completed = formatStatusSummary({
    ...manifest,
    state: "completed",
    currentStep: null,
    lastStep: "review",
    iteration: 2,
  });

  assert.match(completed, /This Baton run has finished \(completed\)\./);
  assert.match(completed, /last step: review/);
  assert.match(completed, /run state: completed/);
  assert.match(completed, /iteration count: 2/);

  const failed = formatStatusSummary({
    ...manifest,
    state: "failed",
    currentStep: null,
    lastStep: "implement",
    iteration: 1,
  });

  assert.match(failed, /This Baton run has finished \(failed\)\./);
  assert.match(failed, /last step: implement/);
  assert.match(failed, /run state: failed/);
  assert.doesNotMatch(failed, /failure:/);
});

test("formatStatusSummary surfaces iteration-cap failure reason for terminal failed runs", () => {
  const iterationCapFailure = formatStatusSummary({
    ...manifest,
    state: "failed",
    currentStep: "review",
    lastStep: "fix",
    iteration: 2,
    iterationCap: 2,
    failureReason: "Iteration cap (2) reached",
  });

  assert.match(iterationCapFailure, /This Baton run has finished \(failed\)\./);
  assert.match(iterationCapFailure, /failure: Iteration cap \(2\) reached/);
  assert.match(iterationCapFailure, /run state: failed/);
});

test("formatStatusSummary surfaces non-iteration-cap failure reasons", () => {
  const contractFailure = formatStatusSummary({
    ...manifest,
    state: "failed",
    currentStep: null,
    lastStep: "review",
    iteration: 1,
    failureReason: "Review reject requires non-empty findings",
  });

  assert.match(contractFailure, /failure: Review reject requires non-empty findings/);
  assert.doesNotMatch(contractFailure, /Iteration cap/);
});

test("formatStatusSummary keeps short briefs and failure reasons byte-identical", () => {
  const summary = formatStatusSummary({
    ...manifest,
    lastStep: "implement",
    iteration: 1,
    failureReason: "Iteration cap (2) reached",
  });

  assert.deepEqual(summary.split("\n"), [
    "workflow: Default Review Loop",
    "task brief: Ship start/status commands",
    "last step: implement",
    "current step: implement",
    "run state: idle",
    "iteration count: 1",
    "run directory: .pi/baton/runs/20260620000000-abcd1234",
    "failure: Iteration cap (2) reached",
  ]);
});

test("formatStatusSummary renders a multi-line brief as one line", () => {
  const lines = formatStatusSummary({
    ...manifest,
    taskBrief: "Ship status.\n\nSecond paragraph\twith\ttabs and \u0007 a control character.",
  }).split("\n");

  assert.equal(lines[1], "task brief: Ship status. Second paragraph with tabs and a control character.");
  assert.deepEqual(lines.slice(2), [
    "last step: (none)",
    "current step: implement",
    "run state: idle",
    "iteration count: 0",
    "run directory: .pi/baton/runs/20260620000000-abcd1234",
  ]);
});

test("formatStatusSummary renders a multi-line failure reason as one line", () => {
  const summary = formatStatusSummary({
    ...manifest,
    state: "failed",
    failureReason: "Step review failed\n    at runStep (lib/run-engine.ts:120:11)\nError: model refused",
  });

  assert.equal(summary.match(/^failure: /gm)?.length, 1);
  assert.equal(
    summary.split("\n").at(-1),
    "failure: Step review failed at runStep (lib/run-engine.ts:120:11) Error: model refused",
  );
});

test("formatStatusSummary cuts an over-limit brief and keeps the other fields on their own lines", () => {
  const lines = formatStatusSummary({
    ...manifest,
    taskBrief: "a".repeat(STATUS_MAX_TEXT_CODE_POINTS + 50),
  }).split("\n");

  assert.equal(lines[1], `task brief: ${"a".repeat(STATUS_MAX_TEXT_CODE_POINTS)}…`);
  assert.deepEqual(lines.slice(2), [
    "last step: (none)",
    "current step: implement",
    "run state: idle",
    "iteration count: 0",
    "run directory: .pi/baton/runs/20260620000000-abcd1234",
  ]);
});

test("formatStatusSummary cuts an over-limit failure reason with an ellipsis", () => {
  const summary = formatStatusSummary({
    ...manifest,
    state: "failed",
    failureReason: "b".repeat(STATUS_MAX_TEXT_CODE_POINTS + 50),
  });

  assert.equal(summary.split("\n").at(-1), `failure: ${"b".repeat(STATUS_MAX_TEXT_CODE_POINTS)}…`);
});

test("formatStatusSummary never splits a surrogate pair at the brief limit", () => {
  const emoji = "\uD83D\uDE00";
  const summary = formatStatusSummary({
    ...manifest,
    taskBrief: emoji.repeat(STATUS_MAX_TEXT_CODE_POINTS + 1),
  });
  const briefLine = summary.split("\n").find((line) => line.startsWith("task brief: "));

  assert.ok(briefLine);
  const body = briefLine.slice("task brief: ".length);
  assert.equal(body, `${emoji.repeat(STATUS_MAX_TEXT_CODE_POINTS)}…`);
  assert.equal(Array.from(body).length, STATUS_MAX_TEXT_CODE_POINTS + 1);
  // A split pair would leave a lone surrogate, which is not valid well-formed Unicode.
  assert.doesNotMatch(body, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
});

test("formatHistorySummary bounds an over-long workflow name and last step", () => {
  const row = formatHistorySummary({
    runs: [
      {
        ...manifest,
        state: "completed",
        workflowName: "w".repeat(STATUS_MAX_TEXT_CODE_POINTS + 20),
        lastStep: "s".repeat(STATUS_MAX_TEXT_CODE_POINTS + 20),
      },
    ],
    skippedCount: 0,
    omittedCount: 0,
  });
  const fields = row.split(" | ");

  assert.equal(row.split("\n").length, 1);
  assert.equal(fields.length, 7);
  assert.equal(fields[2], `${"w".repeat(STATUS_MAX_TEXT_CODE_POINTS)}…`);
  assert.equal(fields[3], `last: ${"s".repeat(STATUS_MAX_TEXT_CODE_POINTS)}…`);
  assert.equal(fields[6], ".pi/baton/runs/20260620000000-abcd1234");
});

test("loadMostRecentTerminalRun exposes the latest completed or failed run", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-status-terminal-"));

  try {
    const created = await createIdleRun(cwd, {
      workflowId: "default-review-loop",
      workflowName: "Default Review Loop",
      workflowPath: join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
      workflowSource: "builtin",
      taskBrief: "Terminal status test",
      targetDirectory: cwd,
      entryStep: "implement",
      iterationCap: 2,
    });

    await updateRunState(cwd, created.id, {
      state: "completed",
      currentStep: null,
      lastStep: "review",
      iteration: 2,
    });

    const terminal = await loadMostRecentTerminalRun(cwd);
    assert.equal(terminal?.id, created.id);
    assert.equal(terminal?.state, "completed");
    assert.equal(terminal?.lastStep, "review");

    assert.ok(terminal);
    const summary = formatStatusSummary(terminal);
    assert.match(summary, /This Baton run has finished \(completed\)\./);
    assert.match(summary, /task brief: Terminal status test/);
    assert.match(summary, /run directory: \.pi\/baton\/runs\//);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("loadMostRecentTerminalRun status output includes iteration-cap failure reason", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-status-iteration-cap-"));

  try {
    const manifest = await createIdleRun(cwd, {
      workflowId: "default-review-loop",
      workflowName: "Default Review Loop",
      workflowPath: join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
      workflowSource: "builtin",
      taskBrief: "Iteration cap status test",
      targetDirectory: cwd,
      entryStep: "implement",
      iterationCap: 1,
    });

    await runContinuous({
      cwd,
      runId: manifest.id,
      stepRunner: async (request) => {
        if (request.agent === "worker") {
          return { exitCode: 0, outputText: workerOutput("work"), stderr: "" };
        }

        return { exitCode: 0, outputText: reviewOutput("reject"), stderr: "" };
      },
    });

    const terminal = await loadMostRecentTerminalRun(cwd);
    assert.equal(terminal?.state, "failed");
    assert.match(terminal?.failureReason ?? "", /Iteration cap \(1\) reached/);

    const summary = formatStatusSummary(terminal);
    assert.match(summary, /This Baton run has finished \(failed\)\./);
    assert.match(summary, /failure: Iteration cap \(1\) reached/);
    assert.match(summary, /task brief: Iteration cap status test/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("NO_ACTIVE_RUN_MESSAGE guides users to /baton:start", () => {
  assert.match(NO_ACTIVE_RUN_MESSAGE, /No active Baton run/);
  assert.match(NO_ACTIVE_RUN_MESSAGE, /\/baton:start/);
});
