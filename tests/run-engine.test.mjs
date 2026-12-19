import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const { formatRunResultSummary, runContinuous } = await import("../lib/run-engine.ts");
const { createIdleRun, loadActiveRun, readRunManifest, updateRunState } = await import("../lib/run-store.ts");
const { getPackageWorkflowsDir, getRunManifestPath, getRunOutputsDir, getRunStepsDir } = await import("../lib/paths.ts");
const { formatStatusSummary, STATUS_MAX_TEXT_CODE_POINTS } = await import("../lib/status.ts");

const LONE_SURROGATE_PATTERN = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function runResultSummary(failureReason) {
  return {
    state: failureReason === undefined ? "completed" : "failed",
    lastStep: "review",
    iteration: 2,
    runDirectory: "/tmp/pi-baton/.pi/baton/runs/20260620000000-abcd1234",
    ...(failureReason === undefined ? {} : { failureReason }),
  };
}

const RESULT_FIELD_LINES = [
  "state: failed",
  "last step: review",
  "iteration count: 2",
  "run directory: /tmp/pi-baton/.pi/baton/runs/20260620000000-abcd1234",
];

function reviewOutput(judgment, extra = {}) {
  return `reviewed\n\`\`\`json\n${JSON.stringify({
    summary: "review summary",
    judgment,
    ...(judgment === "accept"
      ? { acceptanceNote: "approved" }
      : { findings: ["needs fix"] }),
    ...extra,
  })}\n\`\`\``;
}

function workerOutput(summary) {
  return `done\n\`\`\`json\n${JSON.stringify({ summary })}\n\`\`\``;
}

test("runContinuous completes accept path with isolated handoff payload", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-run-"));
  const prompts = [];

  try {
    const manifest = await createIdleRun(cwd, {
      workflowId: "default-review-loop",
      workflowName: "Default Review Loop",
      workflowPath: join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
      workflowSource: "builtin",
      taskBrief: "Add tests",
      targetDirectory: cwd,
      entryStep: "implement",
      iterationCap: 3,
    });

    const summary = await runContinuous({
      cwd,
      runId: manifest.id,
      sessionModel: { provider: "anthropic", id: "claude-test" },
      stepRunner: async (request) => {
        prompts.push(request.prompt);
        if (request.agent === "worker") {
          return { exitCode: 0, outputText: workerOutput("implemented"), stderr: "" };
        }
        return { exitCode: 0, outputText: reviewOutput("accept"), stderr: "" };
      },
    });

    assert.equal(summary.state, "completed");
    assert.equal(summary.lastStep, "review");
    assert.match(prompts[1], /Previous step summary/);
    assert.match(prompts[1], /Raw output path/);
    assert.doesNotMatch(prompts[1], /implemented[\s\S]{0,40}implemented/);

    const finalManifest = await readRunManifest(cwd, manifest.id);
    assert.equal(finalManifest.state, "completed");

    const stepFiles = await readdir(getRunStepsDir(cwd, manifest.id));
    const outputFiles = await readdir(getRunOutputsDir(cwd, manifest.id));
    assert.ok(stepFiles.length >= 2);
    assert.ok(outputFiles.length >= 2);

    const active = await loadActiveRun(cwd);
    assert.equal(active, null);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("runContinuous rejects completed and failed runs before invoking a step", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-run-terminal-guard-"));
  let stepAttempts = 0;

  try {
    for (const state of ["completed", "failed"]) {
      const manifest = await createIdleRun(cwd, {
        workflowId: "default-review-loop",
        workflowName: "Default Review Loop",
        workflowPath: join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
        workflowSource: "builtin",
        taskBrief: "Terminal guard test",
        targetDirectory: cwd,
        entryStep: "implement",
        iterationCap: 2,
      });
      await updateRunState(cwd, manifest.id, { state, currentStep: null });

      await assert.rejects(
        runContinuous({
          cwd,
          runId: manifest.id,
          stepRunner: async () => {
            stepAttempts++;
            return { exitCode: 0, outputText: "unexpected", stderr: "" };
          },
        }),
        { message: `Run ${manifest.id} is terminal (${state})` },
      );
    }

    assert.equal(stepAttempts, 0);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("runContinuous loops fix and fails at iteration cap", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-run-"));
  let reviewCount = 0;

  try {
    const manifest = await createIdleRun(cwd, {
      workflowId: "default-review-loop",
      workflowName: "Default Review Loop",
      workflowPath: join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
      workflowSource: "builtin",
      taskBrief: "Loop test",
      targetDirectory: cwd,
      entryStep: "implement",
      iterationCap: 1,
    });

    const summary = await runContinuous({
      cwd,
      runId: manifest.id,
      stepRunner: async (request) => {
        if (request.agent === "worker") {
          return { exitCode: 0, outputText: workerOutput("work"), stderr: "" };
        }

        reviewCount += 1;
        return { exitCode: 0, outputText: reviewOutput("reject"), stderr: "" };
      },
    });

    assert.equal(summary.state, "failed");
    assert.match(summary.failureReason ?? "", /Iteration cap/);
    assert.ok(reviewCount >= 1);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("runContinuous routes fix back to review and completes on accept", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-run-"));
  const stepSequence = [];
  let reviewPass = 0;

  try {
    const manifest = await createIdleRun(cwd, {
      workflowId: "default-review-loop",
      workflowName: "Default Review Loop",
      workflowPath: join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
      workflowSource: "builtin",
      taskBrief: "Fix loop test",
      targetDirectory: cwd,
      entryStep: "implement",
      iterationCap: 3,
    });

    const summary = await runContinuous({
      cwd,
      runId: manifest.id,
      stepRunner: async (request) => {
        stepSequence.push(request.agent === "worker" ? "worker" : "reviewer");

        if (request.agent === "worker") {
          const label = stepSequence.filter((s) => s === "worker").length === 1 ? "implemented" : "fixed";
          return { exitCode: 0, outputText: workerOutput(label), stderr: "" };
        }

        reviewPass += 1;
        const judgment = reviewPass === 1 ? "reject" : "accept";
        return { exitCode: 0, outputText: reviewOutput(judgment), stderr: "" };
      },
    });

    assert.equal(summary.state, "completed");
    assert.deepEqual(stepSequence, ["worker", "reviewer", "worker", "reviewer"]);
    assert.equal(summary.iteration, 1);

    const stepFiles = await readdir(getRunStepsDir(cwd, manifest.id));
    assert.equal(stepFiles.length, 4);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("runContinuous resolves step model override and session fallback", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-run-"));
  const models = [];

  const workflowPath = join(cwd, "model-routing.yaml");
  await writeFile(
    workflowPath,
    `name: Model Routing Test
iteration_cap: 2
steps:
  implement:
    agent: worker
    model: openai/gpt-fast
    prompt: |
      Implement.
      End with JSON: {"summary":"done"}
    next: review
  review:
    agent: reviewer
    model: <your-strong-model>
    prompt: |
      Review.
      End with JSON: {"summary":"ok","judgment":"accept","acceptanceNote":"pass"}
    on_accept: _complete
    on_reject: implement
`,
    "utf8",
  );

  try {
    const manifest = await createIdleRun(cwd, {
      workflowId: "model-routing",
      workflowName: "Model Routing Test",
      workflowPath,
      workflowSource: "user",
      taskBrief: "Model routing test",
      targetDirectory: cwd,
      entryStep: "implement",
      iterationCap: 2,
    });

    await runContinuous({
      cwd,
      runId: manifest.id,
      sessionModel: { provider: "anthropic", id: "session-model" },
      stepRunner: async (request) => {
        models.push(request.model);
        if (request.agent === "worker") {
          return { exitCode: 0, outputText: workerOutput("done"), stderr: "" };
        }
        return { exitCode: 0, outputText: reviewOutput("accept"), stderr: "" };
      },
    });

    assert.deepEqual(models, ["openai/gpt-fast", "anthropic/session-model"]);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("runContinuous fails clearly when a model placeholder has no session or agent model", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-run-unresolved-model-"));
  let stepAttempts = 0;
  const workflowPath = join(cwd, "unresolved-model.yaml");

  try {
    await mkdir(join(cwd, ".pi", "agents"), { recursive: true });
    await writeFile(
      join(cwd, ".pi", "agents", "placeholder-worker.md"),
      "---\nname: placeholder-worker\ndescription: Worker without a model\n---\n",
      "utf8",
    );
    await writeFile(
      workflowPath,
      `name: Unresolved Model Test
iteration_cap: 1
steps:
  implement:
    agent: placeholder-worker
    model: <your-strong-model>
    prompt: Implement.
    on_accept: _complete
    on_reject: implement
`,
      "utf8",
    );

    const manifest = await createIdleRun(cwd, {
      workflowId: "unresolved-model",
      workflowName: "Unresolved Model Test",
      workflowPath,
      workflowSource: "user",
      taskBrief: "Unresolved model test",
      targetDirectory: cwd,
      entryStep: "implement",
      iterationCap: 1,
    });

    const summary = await runContinuous({
      cwd,
      runId: manifest.id,
      stepRunner: async () => {
        stepAttempts++;
        return { exitCode: 0, outputText: workerOutput("unexpected"), stderr: "" };
      },
    });

    assert.equal(summary.state, "failed");
    assert.match(summary.failureReason ?? "", /Step "implement"/);
    assert.match(summary.failureReason ?? "", /agent "placeholder-worker"/);
    assert.match(summary.failureReason ?? "", /placeholder "<your-strong-model>"/);
    assert.match(summary.failureReason ?? "", /select a session model with \/model/);
    assert.equal(stepAttempts, 0);

    const finalManifest = await readRunManifest(cwd, manifest.id);
    assert.equal(finalManifest.state, "failed");
    assert.equal(finalManifest.currentStep, "implement");
    assert.equal(finalManifest.failureReason, summary.failureReason);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("runContinuous fails clearly when the agent model is a placeholder", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-run-agent-placeholder-"));
  let stepAttempts = 0;
  const workflowPath = join(cwd, "agent-placeholder.yaml");

  try {
    await mkdir(join(cwd, ".pi", "agents"), { recursive: true });
    await writeFile(
      join(cwd, ".pi", "agents", "placeholder-model-worker.md"),
      "---\nname: placeholder-model-worker\ndescription: Worker whose model is a placeholder\nmodel: <your-strong-model>\n---\n",
      "utf8",
    );
    await writeFile(
      workflowPath,
      `name: Agent Placeholder Test
iteration_cap: 1
steps:
  implement:
    agent: placeholder-model-worker
    model: <your-strong-model>
    prompt: Implement.
    on_accept: _complete
    on_reject: implement
`,
      "utf8",
    );

    const manifest = await createIdleRun(cwd, {
      workflowId: "agent-placeholder",
      workflowName: "Agent Placeholder Test",
      workflowPath,
      workflowSource: "user",
      taskBrief: "Agent placeholder test",
      targetDirectory: cwd,
      entryStep: "implement",
      iterationCap: 1,
    });

    const summary = await runContinuous({
      cwd,
      runId: manifest.id,
      stepRunner: async () => {
        stepAttempts++;
        return { exitCode: 0, outputText: workerOutput("unexpected"), stderr: "" };
      },
    });

    assert.equal(summary.state, "failed");
    assert.match(summary.failureReason ?? "", /Step "implement"/);
    assert.match(summary.failureReason ?? "", /agent "placeholder-model-worker"/);
    assert.match(summary.failureReason ?? "", /placeholder "<your-strong-model>"/);
    assert.match(summary.failureReason ?? "", /agent frontmatter/);
    assert.equal(stepAttempts, 0);

    const finalManifest = await readRunManifest(cwd, manifest.id);
    assert.equal(finalManifest.state, "failed");
    assert.equal(finalManifest.currentStep, "implement");
    assert.equal(finalManifest.failureReason, summary.failureReason);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("runContinuous fails on review contract violation", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-run-"));

  try {
    const manifest = await createIdleRun(cwd, {
      workflowId: "default-review-loop",
      workflowName: "Default Review Loop",
      workflowPath: join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
      workflowSource: "builtin",
      taskBrief: "Contract test",
      targetDirectory: cwd,
      entryStep: "implement",
      iterationCap: 2,
    });

    const summary = await runContinuous({
      cwd,
      runId: manifest.id,
      stepRunner: async (request) => {
        if (request.agent === "worker") {
          return { exitCode: 0, outputText: workerOutput("done"), stderr: "" };
        }
        return {
          exitCode: 0,
          outputText: 'bad\n```json\n{"summary":"x","judgment":"reject","findings":[]}\n```',
          stderr: "",
        };
      },
    });

    assert.equal(summary.state, "failed");
    assert.match(summary.failureReason ?? "", /findings/);
    assert.equal(summary.lastStep, "review");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("runContinuous persists structured step envelopes for all steps", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-run-"));

  try {
    const manifest = await createIdleRun(cwd, {
      workflowId: "default-review-loop",
      workflowName: "Default Review Loop",
      workflowPath: join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
      workflowSource: "builtin",
      taskBrief: "Envelope test",
      targetDirectory: cwd,
      entryStep: "implement",
      iterationCap: 2,
    });

    await runContinuous({
      cwd,
      runId: manifest.id,
      stepRunner: async (request) => {
        if (request.agent === "worker") {
          return { exitCode: 0, outputText: workerOutput("worker summary"), stderr: "" };
        }
        return { exitCode: 0, outputText: reviewOutput("accept"), stderr: "" };
      },
    });

    const stepFiles = await readdir(getRunStepsDir(cwd, manifest.id));
    const records = await Promise.all(
      stepFiles.map(async (file) => JSON.parse(await readFile(join(getRunStepsDir(cwd, manifest.id), file), "utf8"))),
    );

    const implement = records.find((record) => record.stepName === "implement");
    const review = records.find((record) => record.stepName === "review");

    assert.ok(implement?.envelope.summary);
    assert.ok(implement?.envelope.rawOutputPath);
    assert.equal(implement?.envelope.judgment, undefined);

    assert.equal(review?.envelope.judgment, "accept");
    assert.equal(review?.envelope.acceptanceNote, "approved");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("runContinuous fails at iteration cap before executing review when iteration is exhausted", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-run-cap-pre-check-"));
  let reviewAttempts = 0;

  try {
    const manifest = await createIdleRun(cwd, {
      workflowId: "default-review-loop",
      workflowName: "Default Review Loop",
      workflowPath: join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
      workflowSource: "builtin",
      taskBrief: "Pre-check cap test",
      targetDirectory: cwd,
      entryStep: "implement",
      iterationCap: 2,
    });

    await updateRunState(cwd, manifest.id, {
      state: "running",
      currentStep: "review",
      lastStep: "fix",
      iteration: 2,
    });

    const summary = await runContinuous({
      cwd,
      runId: manifest.id,
      stepRunner: async (request) => {
        if (request.agent === "worker") {
          return { exitCode: 0, outputText: workerOutput("work"), stderr: "" };
        }

        reviewAttempts += 1;
        return { exitCode: 0, outputText: reviewOutput("reject"), stderr: "" };
      },
    });

    assert.equal(summary.state, "failed");
    assert.equal(reviewAttempts, 0);
    assert.match(summary.failureReason ?? "", /Iteration cap \(2\) reached/);
    assert.match(formatRunResultSummary(summary), /failure: Iteration cap \(2\) reached/);

    const finalManifest = await readRunManifest(cwd, manifest.id);
    assert.equal(finalManifest.state, "failed");
    assert.match(finalManifest.failureReason ?? "", /Iteration cap \(2\) reached/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("runContinuous fails immediately on step execution failure", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-run-"));

  try {
    const manifest = await createIdleRun(cwd, {
      workflowId: "default-review-loop",
      workflowName: "Default Review Loop",
      workflowPath: join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
      workflowSource: "builtin",
      taskBrief: "Fail test",
      targetDirectory: cwd,
      entryStep: "implement",
      iterationCap: 2,
    });

    const summary = await runContinuous({
      cwd,
      runId: manifest.id,
      stepRunner: async () => ({ exitCode: 1, outputText: "", stderr: "boom" }),
    });

    assert.equal(summary.state, "failed");
    assert.equal(summary.lastStep, "implement");
    assert.match(summary.failureReason ?? "", /boom/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("formatRunResultSummary keeps its four field lines in order and a short failure reason byte-identical", () => {
  assert.deepEqual(formatRunResultSummary(runResultSummary("Review reject requires non-empty findings")).split("\n"), [
    ...RESULT_FIELD_LINES,
    "failure: Review reject requires non-empty findings",
  ]);

  assert.deepEqual(formatRunResultSummary(runResultSummary()).split("\n"), [
    "state: completed",
    "last step: review",
    "iteration count: 2",
    "run directory: /tmp/pi-baton/.pi/baton/runs/20260620000000-abcd1234",
  ]);
});

test("formatRunResultSummary bounds a 5,000-character multi-line failure reason to one line", () => {
  const reason =
    `Step review failed\n    at runStep (lib/run-engine.ts:120:11)\nError: model refused\n${"agent tool output ".repeat(320)}`.trim();

  assert.ok(reason.length >= 5000);
  assert.ok(reason.includes("\n"));

  const notice = formatRunResultSummary(runResultSummary(reason));
  const lines = notice.split("\n");
  const body = lines[4].slice("failure: ".length);

  assert.equal(lines.length, 5);
  assert.deepEqual(lines.slice(0, 4), RESULT_FIELD_LINES);
  assert.equal(notice.match(/^failure: /gm)?.length, 1);
  assert.equal(Array.from(body).length, STATUS_MAX_TEXT_CODE_POINTS + 1);
  assert.ok(body.endsWith("…"));
  assert.ok(body.startsWith("Step review failed at runStep (lib/run-engine.ts:120:11) Error: model refused agent tool output"));
  assert.doesNotMatch(body, /[\u0000-\u001F\u007F-\u009F]/);
  assert.doesNotMatch(body, LONE_SURROGATE_PATTERN);
  assert.ok(notice.length < reason.length / 8, `notice stayed small: ${notice.length} of ${reason.length} characters`);

  // One shared bound: the /baton:status notice renders the same reason identically.
  const statusLine = formatStatusSummary({
    id: "20260620000000-abcd1234",
    state: "failed",
    workflowId: "default-review-loop",
    workflowName: "Default Review Loop",
    workflowPath: "ignored",
    workflowSource: "builtin",
    taskBrief: "Bound the run result notice",
    targetDirectory: "/tmp/pi-baton",
    entryStep: "implement",
    currentStep: null,
    lastStep: "review",
    iteration: 2,
    iterationCap: 2,
    createdAt: "2026-06-20T00:00:00.000Z",
    updatedAt: "2026-06-20T00:00:00.000Z",
    failureReason: reason,
  })
    .split("\n")
    .at(-1);

  assert.equal(lines[4], statusLine);
});

test("formatRunResultSummary never splits a surrogate pair at the failure limit", () => {
  const emoji = "\uD83D\uDE00";
  // The cut point (code point 300) falls inside the first emoji after the ASCII prefix.
  const reason = `${"f".repeat(STATUS_MAX_TEXT_CODE_POINTS - 1)}${emoji.repeat(4)}`;
  const body = formatRunResultSummary(runResultSummary(reason)).split("\n").at(-1).slice("failure: ".length);

  assert.equal(body, `${"f".repeat(STATUS_MAX_TEXT_CODE_POINTS - 1)}${emoji}…`);
  assert.equal(Array.from(body).length, STATUS_MAX_TEXT_CODE_POINTS + 1);
  assert.doesNotMatch(body, LONE_SURROGATE_PATTERN);
});

test("runContinuous persists the full failure reason while the result notice bounds it", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-run-bounded-notice-"));
  const reason = `Error: agent refused the step\n    at runStep (lib/run-engine.ts:120:11)\n${"tool output line\n".repeat(320)}`.trim();

  try {
    const manifest = await createIdleRun(cwd, {
      workflowId: "default-review-loop",
      workflowName: "Default Review Loop",
      workflowPath: join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
      workflowSource: "builtin",
      taskBrief: "Bounded run result notice test",
      targetDirectory: cwd,
      entryStep: "implement",
      iterationCap: 2,
    });

    const summary = await runContinuous({
      cwd,
      runId: manifest.id,
      stepRunner: async () => ({ exitCode: 1, outputText: "", stderr: reason }),
    });

    assert.equal(summary.state, "failed");
    assert.equal(summary.failureReason, reason);

    const persisted = JSON.parse(await readFile(getRunManifestPath(cwd, manifest.id), "utf8"));
    assert.equal(persisted.failureReason, reason);

    const lines = formatRunResultSummary(summary).split("\n");
    const body = lines[4].slice("failure: ".length);

    assert.equal(lines.length, 5);
    assert.deepEqual(lines.slice(0, 4), [
      "state: failed",
      "last step: implement",
      "iteration count: 0",
      `run directory: ${join(cwd, ".pi", "baton", "runs", manifest.id)}`,
    ]);
    assert.equal(Array.from(body).length, STATUS_MAX_TEXT_CODE_POINTS + 1);
    assert.ok(body.endsWith("…"));
    assert.doesNotMatch(body, LONE_SURROGATE_PATTERN);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
