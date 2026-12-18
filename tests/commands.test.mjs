import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const { default: registerBaton } = await import("../extensions/index.ts");
const { TERMINAL_HISTORY_HARD_CAP, createIdleRun, loadActiveRun, updateRunState } = await import("../lib/run-store.ts");
const { getActiveRunPointerPath, getPackageWorkflowsDir, getRunManifestPath, getRunStepsDir, getRunsDir, getWorkflowsDir } = await import("../lib/paths.ts");
const { NO_ACTIVE_RUN_MESSAGE, UNREADABLE_ACTIVE_RUN_MESSAGE } = await import("../lib/status.ts");
const { parseWorkflowDocument } = await import("../lib/workflow-schema.ts");

function captureCommandHandlers() {
  const handlers = new Map();
  registerBaton({
    registerCommand(name, options) {
      handlers.set(name, options.handler);
    },
  });
  return handlers;
}

function createMockUi(options = {}) {
  let inputIndex = 0;
  const notifications = [];
  const identity = (value) => value;

  return {
    notifications,
    notify(message, level) {
      notifications.push({ message, level });
    },
    async input(_label, defaultValue) {
      if (options.inputs?.[inputIndex] === undefined) return defaultValue;
      return options.inputs[inputIndex++];
    },
    async select(_label, choices) {
      return choices[0];
    },
    async editor(_title, content) {
      return options.editorContent ?? content;
    },
    setWidget() {},
    setStatus() {},
    theme: {
      fg: (_tone, text) => text,
    },
  };
}

function createCtx(cwd, ui, overrides = {}) {
  const ctx = {
    cwd,
    hasUI: true,
    model: { provider: "anthropic", id: "test-model" },
    ...overrides,
  };
  if (ui !== undefined) {
    ctx.ui = ui;
  }
  return ctx;
}

const handlers = captureCommandHandlers();

test("baton:new creates derived scaffold with model placeholders", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-new-"));
  const ui = createMockUi({ inputs: ["Custom Review Loop"] });

  try {
    await handlers.get("baton:new")(undefined, createCtx(cwd, ui));

    const filePath = join(cwd, ".pi", "baton", "workflows", "custom-review-loop.yaml");
    await access(filePath);
    const content = await readFile(filePath, "utf8");
    const workflow = parseWorkflowDocument(content, { id: "custom-review-loop", source: "user", path: filePath });
    assert.equal(workflow.name, "Custom Review Loop");
    assert.match(content, /model: <your-fast-model>/);
    assert.match(content, /model: <your-strong-model>/);

    const created = ui.notifications.find((entry) => entry.level === "info");
    assert.ok(created?.message.includes("Created workflow scaffold"));
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:new re-prompts on filename collision", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-collision-"));

  try {
    await handlers.get("baton:new")(undefined, createCtx(cwd, createMockUi({ inputs: ["Custom Loop"] })));

    const retryUi = createMockUi({ inputs: ["Custom Loop", "Unique Loop"] });
    await handlers.get("baton:new")(undefined, createCtx(cwd, retryUi));

    const collision = retryUi.notifications.find((entry) =>
      entry.message.includes("Workflow filename already exists"),
    );
    assert.ok(collision);

    await access(join(cwd, ".pi", "baton", "workflows", "unique-loop.yaml"));
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:new rejects empty workflow names inline", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-empty-name-"));
  const ui = createMockUi({ inputs: ["   ", "Valid Loop"] });

  try {
    await handlers.get("baton:new")(undefined, createCtx(cwd, ui));

    const warning = ui.notifications.find((entry) => entry.message === "Workflow name is required.");
    assert.ok(warning);
    await access(join(cwd, ".pi", "baton", "workflows", "valid-loop.yaml"));
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:new keeps the valid scaffold when the editor returns an invalid workflow", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-new-invalid-edit-"));
  const invalidYaml = `name: Edited Loop
iteration_cap: 3
steps:
  implement:
    agent: worker
    prompt: do work
    on_accept: _complete
`;
  const ui = createMockUi({ inputs: ["Edited Loop"], editorContent: invalidYaml });

  try {
    await handlers.get("baton:new")(undefined, createCtx(cwd, ui));

    const warning = ui.notifications.find((entry) => entry.level === "warning");
    assert.equal(
      warning?.message,
      "Workflow validation failed: steps.implement must define next or both on_accept and on_reject",
    );

    const filePath = join(cwd, ".pi", "baton", "workflows", "edited-loop.yaml");
    const content = await readFile(filePath, "utf8");
    assert.notEqual(content, invalidYaml);
    const workflow = parseWorkflowDocument(content, { id: "edited-loop", source: "user", path: filePath });
    assert.equal(workflow.name, "Edited Loop");
    assert.match(content, /model: <your-fast-model>/);
    assert.match(content, /model: <your-strong-model>/);

    const created = ui.notifications.filter((entry) => entry.level === "info");
    assert.equal(created.length, 1);
    assert.match(created[0].message, /Created workflow scaffold/);
    assert.deepEqual(await readdir(getRunsDir(cwd)), []);
    assert.equal(await loadActiveRun(cwd), null);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:new keeps the valid scaffold when the editor is cancelled", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-new-cancel-edit-"));
  const ui = createMockUi({ inputs: ["Cancelled Loop"] });
  ui.editor = async () => undefined;

  try {
    await handlers.get("baton:new")(undefined, createCtx(cwd, ui));

    const filePath = join(cwd, ".pi", "baton", "workflows", "cancelled-loop.yaml");
    const content = await readFile(filePath, "utf8");
    const workflow = parseWorkflowDocument(content, { id: "cancelled-loop", source: "user", path: filePath });
    assert.equal(workflow.name, "Cancelled Loop");
    assert.match(content, /model: <your-fast-model>/);
    assert.match(content, /model: <your-strong-model>/);

    assert.equal(ui.notifications.length, 1);
    assert.equal(ui.notifications[0].level, "info");
    assert.match(ui.notifications[0].message, /Created workflow scaffold/);
    assert.deepEqual(await readdir(getRunsDir(cwd)), []);
    assert.equal(await loadActiveRun(cwd), null);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:new writes a corrected edit after one invalid submission", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-new-corrected-edit-"));
  const invalidYaml = `name: Corrected Loop
iteration_cap: 0
steps:
  implement:
    agent: worker
    prompt: do work
    next: implement
`;
  const correctedYaml = `name: Corrected Loop
iteration_cap: 3
steps:
  implement:
    agent: worker
    prompt: do work
    next: implement
`;
  const ui = createMockUi({ inputs: ["Corrected Loop"] });
  const submissions = [invalidYaml, correctedYaml];
  let editorCalls = 0;
  ui.editor = async (_title, content) => submissions[editorCalls++] ?? content;

  try {
    await handlers.get("baton:new")(undefined, createCtx(cwd, ui));

    assert.equal(editorCalls, 2);
    const warning = ui.notifications.find((entry) => entry.level === "warning");
    assert.equal(
      warning?.message,
      "Workflow validation failed: iteration_cap must be a positive integer",
    );

    const filePath = join(cwd, ".pi", "baton", "workflows", "corrected-loop.yaml");
    assert.equal(await readFile(filePath, "utf8"), correctedYaml);

    const created = ui.notifications.filter((entry) => entry.level === "info");
    assert.equal(created.length, 1);
    assert.match(created[0].message, /Created workflow scaffold/);
    assert.deepEqual(await readdir(getRunsDir(cwd)), []);
    assert.equal(await loadActiveRun(cwd), null);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:new requires interactive UI", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-no-ui-"));

  try {
    await assert.rejects(
      () => handlers.get("baton:new")(undefined, createCtx(cwd, undefined, { hasUI: false })),
      TypeError,
    );
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:start creates idle run from builtin default-review-loop", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-start-"));
  const ui = createMockUi({
    inputs: ["Ship command tests"],
  });

  try {
    await handlers.get("baton:start")(undefined, createCtx(cwd, ui));

    const created = ui.notifications.find((entry) => entry.message.includes("Idle run created"));
    assert.ok(created);

    const active = await loadActiveRun(cwd);
    assert.equal(active?.state, "idle");
    assert.equal(active?.workflowId, "default-review-loop");
    assert.equal(active?.taskBrief, "Ship command tests");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:start selects the second of two local workflows with the same name", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-duplicate-name-"));
  const ui = createMockUi({ inputs: ["Use the second workflow"] });
  let labels;
  ui.select = async (_label, choices) => {
    labels = choices;
    return choices[1];
  };

  try {
    const workflowsDir = getWorkflowsDir(cwd);
    await mkdir(workflowsDir, { recursive: true });
    const yaml = `name: Shared Loop
iteration_cap: 2
steps:
  implement:
    agent: worker
    prompt: do work
    next: implement
`;
    const ids = ["local-alpha", "local-beta"];
    for (const id of ids) {
      await writeFile(join(workflowsDir, `${id}.yaml`), yaml, "utf8");
    }

    await handlers.get("baton:start")(undefined, createCtx(cwd, ui));

    assert.ok(labels, JSON.stringify(ui.notifications));
    assert.notEqual(labels[0], labels[1]);
    const rowIds = labels.slice(0, 2).map((label) => {
      assert.match(label, /Shared Loop/);
      return ids.find((id) => label.includes(id));
    });
    assert.deepEqual([...rowIds].sort(), ids);
    assert.match(labels[2], /default-review-loop/);

    const active = await loadActiveRun(cwd);
    assert.equal(active?.state, "idle");
    assert.equal(active?.workflowId, rowIds[1]);
    assert.equal(active?.workflowPath, join(workflowsDir, `${rowIds[1]}.yaml`));
    assert.equal(active?.workflowSource, "user");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:start keeps local precedence when selecting a builtin row with the same ID", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-shadowed-workflow-"));
  const ui = createMockUi({ inputs: ["Use the local override"] });
  let matchingLabels;
  ui.select = async (_label, choices) => {
    matchingLabels = choices.filter((label) => label.includes("default-review-loop"));
    return matchingLabels[1];
  };

  try {
    const workflowsDir = getWorkflowsDir(cwd);
    await mkdir(workflowsDir, { recursive: true });
    const localPath = join(workflowsDir, "default-review-loop.yaml");
    await writeFile(localPath, await readFile(join(getPackageWorkflowsDir(), "default-review-loop.yaml")));

    await handlers.get("baton:start")(undefined, createCtx(cwd, ui));

    assert.equal(matchingLabels.length, 2);
    assert.notEqual(matchingLabels[0], matchingLabels[1]);
    const active = await loadActiveRun(cwd);
    assert.equal(active?.state, "idle");
    assert.equal(active?.workflowId, "default-review-loop");
    assert.equal(active?.workflowPath, localPath);
    assert.equal(active?.workflowSource, "user");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:start aborts on one broken local workflow without creating a run", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-broken-local-workflow-"));
  const ui = createMockUi();

  try {
    const workflowsDir = getWorkflowsDir(cwd);
    await mkdir(workflowsDir, { recursive: true });
    await writeFile(
      join(workflowsDir, "broken.yaml"),
      "name: Broken Loop\niteration_cap: 0\nsteps:\n  implement:\n    agent: worker\n    prompt: do work\n    next: implement\n",
      "utf8",
    );

    await handlers.get("baton:start")(undefined, createCtx(cwd, ui));

    assert.deepEqual(ui.notifications, [
      { message: "Workflow validation failed: iteration_cap must be a positive integer", level: "error" },
    ]);
    assert.deepEqual(await readdir(getRunsDir(cwd)), []);
    assert.equal(await loadActiveRun(cwd), null);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:start cancels workflow selection without prompting for a brief or creating a run", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-cancel-start-"));
  const ui = createMockUi();
  ui.select = async () => undefined;
  let prompted = false;
  ui.input = async () => {
    prompted = true;
    return "This should not create a run";
  };

  try {
    await handlers.get("baton:start")(undefined, createCtx(cwd, ui));

    assert.equal(prompted, false);
    assert.deepEqual(await readdir(getRunsDir(cwd)), []);
    assert.equal(await loadActiveRun(cwd), null);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:start rejects empty task brief inline", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-empty-brief-"));
  const ui = createMockUi({
    inputs: ["   "],
  });

  try {
    await handlers.get("baton:start")(undefined, createCtx(cwd, ui));
    const warning = ui.notifications.find((entry) => entry.message === "Task brief is required.");
    assert.ok(warning);

    const malformedCwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-malformed-workflow-"));
    const malformedUi = createMockUi();
    try {
      const workflowsDir = join(malformedCwd, ".pi", "baton", "workflows");
      await mkdir(workflowsDir, { recursive: true });
      await writeFile(join(workflowsDir, "broken.yaml"), "name: [", "utf8");

      await handlers.get("baton:start")(undefined, createCtx(malformedCwd, malformedUi));

      const error = malformedUi.notifications.find((entry) => entry.level === "error");
      assert.match(error?.message ?? "", /^Workflow validation failed: Invalid YAML:/);
    } finally {
      await rm(malformedCwd, { recursive: true, force: true });
    }

    const missingFieldCwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-missing-workflow-field-"));
    const missingFieldUi = createMockUi();
    try {
      const workflowsDir = join(missingFieldCwd, ".pi", "baton", "workflows");
      await mkdir(workflowsDir, { recursive: true });
      await writeFile(
        join(workflowsDir, "missing-cap.yaml"),
        `name: Missing Cap
steps:
  implement:
    agent: worker
    prompt: do work
    next: implement
`,
        "utf8",
      );

      await handlers.get("baton:start")(undefined, createCtx(missingFieldCwd, missingFieldUi));

      const error = missingFieldUi.notifications.find((entry) => entry.level === "error");
      assert.equal(error?.message, "Workflow validation failed: iteration_cap is required");
    } finally {
      await rm(missingFieldCwd, { recursive: true, force: true });
    }
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:start blocks a second active run", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-guard-"));
  const ui = createMockUi({
    inputs: ["first run", "second run"],
  });

  try {
    await handlers.get("baton:start")(undefined, createCtx(cwd, ui));
    await handlers.get("baton:start")(undefined, createCtx(cwd, ui));

    const guard = ui.notifications.find((entry) => entry.message.includes("Active run"));
    assert.match(guard?.message ?? "", /\/baton:status|\/baton:run/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:status reports active idle run summary", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-status-"));
  const ui = createMockUi();

  try {
    await createIdleRun(cwd, {
      workflowId: "default-review-loop",
      workflowName: "Default Review Loop",
      workflowPath: join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
      workflowSource: "builtin",
      taskBrief: "Status command test",
      targetDirectory: cwd,
      entryStep: "implement",
      iterationCap: 5,
    });

    await handlers.get("baton:status")(undefined, createCtx(cwd, ui));

    const summary = ui.notifications.find((entry) => entry.level === "info");
    assert.match(summary?.message ?? "", /workflow: Default Review Loop/);
    assert.match(summary?.message ?? "", /task brief: Status command test/);
    assert.match(summary?.message ?? "", /run state: idle/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:status falls back to terminal failed run with iteration-cap reason", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-status-failed-cap-"));
  const ui = createMockUi();

  try {
    const manifest = await createIdleRun(cwd, {
      workflowId: "default-review-loop",
      workflowName: "Default Review Loop",
      workflowPath: join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
      workflowSource: "builtin",
      taskBrief: "Status failed cap test",
      targetDirectory: cwd,
      entryStep: "implement",
      iterationCap: 2,
    });

    await updateRunState(cwd, manifest.id, {
      state: "failed",
      currentStep: "review",
      lastStep: "fix",
      iteration: 2,
      failureReason: "Iteration cap (2) reached",
    });

    await handlers.get("baton:status")(undefined, createCtx(cwd, ui));

    const summary = ui.notifications.find((entry) => entry.level === "info");
    assert.match(summary?.message ?? "", /This Baton run has finished \(failed\)\./);
    assert.match(summary?.message ?? "", /failure: Iteration cap \(2\) reached/);
    assert.match(summary?.message ?? "", /task brief: Status failed cap test/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:status warns when the pointer run manifest is unreadable", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-status-corrupt-"));
  const ui = createMockUi();
  const runId = "20260623000000-corrupt04";

  try {
    const runDir = join(cwd, ".pi", "baton", "runs", runId);
    await mkdir(runDir, { recursive: true });
    await writeFile(join(runDir, "run.json"), "{not-json", "utf8");
    await writeFile(join(cwd, ".pi", "baton", "active-run.json"), `${JSON.stringify({ runId })}\n`, "utf8");

    await handlers.get("baton:status")(undefined, createCtx(cwd, ui));

    assert.deepEqual(ui.notifications, [
      { message: UNREADABLE_ACTIVE_RUN_MESSAGE, level: "warning" },
    ]);
    assert.ok(!UNREADABLE_ACTIVE_RUN_MESSAGE.includes(cwd));
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:status warns when the active-run pointer is unreadable", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-status-corrupt-pointer-"));
  const ui = createMockUi();

  try {
    await mkdir(join(cwd, ".pi", "baton"), { recursive: true });
    await writeFile(getActiveRunPointerPath(cwd), '{"runId": "20260623000000-trunc', "utf8");

    await handlers.get("baton:status")(undefined, createCtx(cwd, ui));

    assert.deepEqual(ui.notifications, [
      { message: UNREADABLE_ACTIVE_RUN_MESSAGE, level: "warning" },
    ]);
    assert.ok(UNREADABLE_ACTIVE_RUN_MESSAGE.includes(".pi/baton/active-run.json"));
    assert.ok(!UNREADABLE_ACTIVE_RUN_MESSAGE.includes(cwd));
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:start refuses to overwrite an unreadable active-run pointer", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-start-corrupt-pointer-"));
  const ui = createMockUi({ inputs: ["Should not create a run"] });

  try {
    await mkdir(join(cwd, ".pi", "baton"), { recursive: true });
    const damaged = '{"runId": "20260623000000-trunc';
    await writeFile(getActiveRunPointerPath(cwd), damaged, "utf8");

    await handlers.get("baton:start")(undefined, createCtx(cwd, ui));

    assert.deepEqual(ui.notifications, [
      { message: UNREADABLE_ACTIVE_RUN_MESSAGE, level: "warning" },
    ]);
    assert.equal(await readFile(getActiveRunPointerPath(cwd), "utf8"), damaged);
    assert.deepEqual(await readdir(getRunsDir(cwd)), []);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:start refuses a pointer whose run.json is missing or incomplete", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-start-missing-manifest-"));
  const ui = createMockUi({ inputs: ["Should not create a run"] });
  const runId = "20260623000000-missing01";

  try {
    await mkdir(join(cwd, ".pi", "baton", "runs", runId), { recursive: true });
    await writeFile(getActiveRunPointerPath(cwd), `${JSON.stringify({ runId })}\n`, "utf8");
    const pointerBefore = await readFile(getActiveRunPointerPath(cwd), "utf8");

    await handlers.get("baton:start")(undefined, createCtx(cwd, ui));

    assert.deepEqual(ui.notifications, [
      { message: UNREADABLE_ACTIVE_RUN_MESSAGE, level: "warning" },
    ]);
    assert.deepEqual(await readdir(getRunsDir(cwd)), [runId]);

    await writeFile(getRunManifestPath(cwd, runId), `${JSON.stringify({ id: runId })}\n`, "utf8");
    const incompleteUi = createMockUi({ inputs: ["Should not create a run either"] });
    await handlers.get("baton:start")(undefined, createCtx(cwd, incompleteUi));

    assert.deepEqual(incompleteUi.notifications, [
      { message: UNREADABLE_ACTIVE_RUN_MESSAGE, level: "warning" },
    ]);
    assert.equal(await readFile(getActiveRunPointerPath(cwd), "utf8"), pointerBefore);
    assert.deepEqual(await readdir(getRunsDir(cwd)), [runId]);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:status shows no-active-run message", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-status-empty-"));
  const ui = createMockUi();

  try {
    await handlers.get("baton:status")(undefined, createCtx(cwd, ui));
    const message = ui.notifications.find((entry) => entry.message === NO_ACTIVE_RUN_MESSAGE);
    assert.ok(message);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:status requires interactive UI without creating Baton storage", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-status-no-ui-"));
  const ui = createMockUi();

  try {
    await handlers.get("baton:status")(undefined, createCtx(cwd, ui, { hasUI: false }));

    assert.deepEqual(ui.notifications, [
      { message: "Pi Baton commands require interactive UI.", level: "warning" },
    ]);
    await assert.rejects(stat(join(cwd, ".pi", "baton")), { code: "ENOENT" });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:run shows no-active-run message when idle run is missing", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-run-empty-"));
  const ui = createMockUi();

  try {
    await handlers.get("baton:run")(undefined, createCtx(cwd, ui));
    const message = ui.notifications.find((entry) => entry.message === NO_ACTIVE_RUN_MESSAGE);
    assert.ok(message);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

/** Mock UI that records every chooser label and choice list, and picks `pick(choices)` or the first row. */
function createInspectUi({ pick, cancel = false } = {}) {
  const ui = createMockUi();
  const selectCalls = [];
  ui.select = async (label, choices) => {
    selectCalls.push({ label, choices });
    if (cancel) return undefined;
    return pick?.(choices) ?? choices[0];
  };
  return { ui, selectCalls };
}

/** Writes `count` terminal runs, oldest first, so the newest run is `ids[count - 1]`. */
async function writeTerminalRunsForInspect(cwd, count) {
  const ids = [];
  for (let index = 0; index < count; index += 1) {
    const sequence = String(index).padStart(6, "0");
    const id = `20260801${sequence}-inspect${sequence}`;
    const timestamp = new Date(Date.UTC(2026, 7, 1, 0, index)).toISOString();
    await mkdir(join(cwd, ".pi", "baton", "runs", id), { recursive: true });
    await writeFile(
      getRunManifestPath(cwd, id),
      `${JSON.stringify({
        id,
        state: index % 2 === 0 ? "completed" : "failed",
        workflowId: "default-review-loop",
        workflowName: `Inspect Workflow ${index}`,
        workflowPath: "ignored",
        workflowSource: "builtin",
        taskBrief: `Inspect brief ${index}`,
        targetDirectory: cwd,
        entryStep: "implement",
        currentStep: null,
        lastStep: "review",
        iteration: 1,
        iterationCap: 2,
        createdAt: timestamp,
        updatedAt: timestamp,
      }, null, 2)}\n`,
      "utf8",
    );
    ids.push(id);
  }
  return ids;
}

async function writeStepSummary(cwd, runId, summary) {
  const stepsDir = getRunStepsDir(cwd, runId);
  await mkdir(stepsDir, { recursive: true });
  await writeFile(
    join(stepsDir, "one.json"),
    `${JSON.stringify({
      stepName: "implement",
      iteration: 1,
      agent: "worker",
      startedAt: "2026-08-01T00:00:01.000Z",
      finishedAt: "2026-08-01T00:00:02.000Z",
      envelope: { summary, rawOutputPath: "" },
      exitCode: 0,
    }, null, 2)}\n`,
    "utf8",
  );
}

test("baton:inspect keeps the plain prompt and inspects the chosen run when nothing is omitted", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-inspect-plain-"));
  const { ui, selectCalls } = createInspectUi();

  try {
    const ids = await writeTerminalRunsForInspect(cwd, 4);
    await writeStepSummary(cwd, ids[3], "newest run summary");

    await handlers.get("baton:inspect")(undefined, createCtx(cwd, ui));

    assert.equal(selectCalls.length, 1);
    assert.equal(selectCalls[0].label, "Choose a completed or failed run:");
    assert.equal(selectCalls[0].choices.length, 4);
    assert.match(selectCalls[0].choices[0], new RegExp(`run: ${ids[3]}`));
    assert.equal(ui.notifications.length, 1);
    assert.equal(ui.notifications[0].level, "info");
    assert.match(ui.notifications[0].message, new RegExp(`Step summaries for run ${ids[3]}:`));
    assert.match(ui.notifications[0].message, /newest run summary/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:inspect states how many older runs the default count leaves out", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-inspect-bounded-"));
  const { ui, selectCalls } = createInspectUi({ cancel: true });

  try {
    await writeTerminalRunsForInspect(cwd, 12);

    await handlers.get("baton:inspect")(undefined, createCtx(cwd, ui));

    assert.equal(selectCalls.length, 1);
    assert.equal(selectCalls[0].choices.length, 10);
    assert.equal(
      selectCalls[0].label,
      "Choose a completed or failed run (newest 10 of 12; use /baton:inspect <count> to list more):",
    );
    assert.deepEqual(ui.notifications, []);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:inspect reaches a run past the ten newest and states the hard-cap clamp", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-inspect-count-"));
  const { ui, selectCalls } = createInspectUi({ pick: (choices) => choices[choices.length - 1] });

  try {
    const ids = await writeTerminalRunsForInspect(cwd, 34);
    const oldestOffered = ids[34 - TERMINAL_HISTORY_HARD_CAP];
    await writeStepSummary(cwd, oldestOffered, "older run summary");

    await handlers.get("baton:inspect")("30", createCtx(cwd, ui));

    assert.equal(selectCalls.length, 1);
    assert.equal(selectCalls[0].choices.length, TERMINAL_HISTORY_HARD_CAP);
    assert.equal(
      selectCalls[0].label,
      `Choose a completed or failed run (newest ${TERMINAL_HISTORY_HARD_CAP} of 34; /baton:inspect lists at most ${TERMINAL_HISTORY_HARD_CAP}):`,
    );
    assert.match(selectCalls[0].choices[TERMINAL_HISTORY_HARD_CAP - 1], new RegExp(`run: ${oldestOffered}`));

    assert.equal(ui.notifications.length, 2);
    assert.deepEqual(ui.notifications[0], {
      message: `Requested count 30 exceeds the cap: /baton:inspect lists at most ${TERMINAL_HISTORY_HARD_CAP}.`,
      level: "info",
    });
    assert.equal(ui.notifications[1].level, "info");
    assert.match(ui.notifications[1].message, new RegExp(`Step summaries for run ${oldestOffered}:`));
    assert.match(ui.notifications[1].message, /older run summary/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:inspect names unreadable run directories in the bounded prompt", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-inspect-skipped-"));
  const { ui, selectCalls } = createInspectUi({ cancel: true });

  try {
    await writeTerminalRunsForInspect(cwd, 12);
    const brokenId = "20200101000000-broken01";
    await mkdir(join(cwd, ".pi", "baton", "runs", brokenId), { recursive: true });
    await writeFile(getRunManifestPath(cwd, brokenId), "{not-json", "utf8");

    await handlers.get("baton:inspect")(undefined, createCtx(cwd, ui));

    assert.equal(selectCalls[0].choices.length, 10);
    assert.equal(
      selectCalls[0].label,
      "Choose a completed or failed run (newest 10 of 12; use /baton:inspect <count> to list more; 1 run(s) skipped: unreadable or incomplete manifest):",
    );
    assert.deepEqual(ui.notifications, []);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("baton:inspect warns on a malformed count without opening the chooser", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-cmd-inspect-bad-count-"));

  try {
    await writeTerminalRunsForInspect(cwd, 2);

    for (const arg of ["0", "-5", "abc", "1e3", "1.5", "2 3"]) {
      const { ui, selectCalls } = createInspectUi();
      await handlers.get("baton:inspect")(arg, createCtx(cwd, ui));

      assert.equal(selectCalls.length, 0, `argument ${JSON.stringify(arg)}`);
      assert.equal(ui.notifications.length, 1, `argument ${JSON.stringify(arg)}`);
      assert.equal(ui.notifications[0].level, "warning", `argument ${JSON.stringify(arg)}`);
      assert.match(ui.notifications[0].message, /Invalid inspect count/);
      assert.match(ui.notifications[0].message, /Use \/baton:inspect <count> with a positive whole number/);
    }
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
