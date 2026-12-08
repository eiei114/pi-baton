import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const {
  createIdleRun,
  inspectActiveRun,
  loadTerminalRunHistory,
  inspectActiveRunPointer,
  loadActiveRun,
  loadMostRecentTerminalRun,
  setActiveRunPointer,
  updateRunState,
  ActiveRunGuardError,
  UnreadableActiveRunError,
} = await import("../lib/run-store.ts");
const { ensureBatonScaffolding, getActiveRunPointerPath, getPackageWorkflowsDir, getRunManifestPath, getRunsDir } = await import("../lib/paths.ts");

const runInput = {
  workflowId: "default-review-loop",
  workflowName: "Default Review Loop",
  workflowPath: join(getPackageWorkflowsDir(), "default-review-loop.yaml"),
  workflowSource: "builtin",
  taskBrief: "hello",
  targetDirectory: "",
  entryStep: "implement",
  iterationCap: 2,
};

test("createIdleRun persists manifest and blocks second active run", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-store-"));
  runInput.targetDirectory = cwd;

  try {
    const manifest = await createIdleRun(cwd, runInput);

    assert.equal(manifest.state, "idle");
    const active = await loadActiveRun(cwd);
    assert.equal(active?.id, manifest.id);

    await assert.rejects(
      () =>
        createIdleRun(cwd, {
          ...runInput,
          taskBrief: "again",
        }),
      ActiveRunGuardError,
    );
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("loadActiveRun hides completed and failed runs", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-store-terminal-"));
  runInput.targetDirectory = cwd;

  try {
    const manifest = await createIdleRun(cwd, runInput);

    await updateRunState(cwd, manifest.id, { state: "running", currentStep: "implement" });
    assert.equal((await loadActiveRun(cwd))?.state, "running");

    await updateRunState(cwd, manifest.id, {
      state: "completed",
      currentStep: null,
      lastStep: "review",
    });
    assert.equal(await loadActiveRun(cwd), null);

    const failedManifest = await createIdleRun(cwd, { ...runInput, taskBrief: "failed path" });
    await updateRunState(cwd, failedManifest.id, { state: "running", currentStep: "implement" });
    await updateRunState(cwd, failedManifest.id, {
      state: "failed",
      currentStep: null,
      lastStep: "implement",
    });
    assert.equal(await loadActiveRun(cwd), null);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("updateRunState transitions idle to running and records last step", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-store-transition-"));
  runInput.targetDirectory = cwd;

  try {
    const manifest = await createIdleRun(cwd, runInput);

    const running = await updateRunState(cwd, manifest.id, {
      state: "running",
      currentStep: "implement",
    });
    assert.equal(running.state, "running");

    const progressed = await updateRunState(cwd, manifest.id, {
      currentStep: "review",
      lastStep: "implement",
      iteration: 1,
    });
    assert.equal(progressed.lastStep, "implement");
    assert.equal(progressed.currentStep, "review");
    assert.equal(progressed.iteration, 1);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("loadActiveRun returns null when active pointer targets unreadable manifest", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-store-corrupt-active-"));
  const runId = "20260623000000-corrupt01";

  try {
    const runDir = join(cwd, ".pi", "baton", "runs", runId);
    await mkdir(runDir, { recursive: true });
    await writeFile(getRunManifestPath(cwd, runId), "{not-json", "utf8");
    await writeFile(getActiveRunPointerPath(cwd), `${JSON.stringify({ runId })}\n`, "utf8");

    assert.equal(await loadActiveRun(cwd), null);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("createIdleRun refuses to replace a pointer whose run manifest is unreadable", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-store-recover-corrupt-"));
  const runId = "20260623000000-corrupt02";
  runInput.targetDirectory = cwd;

  try {
    const runDir = join(cwd, ".pi", "baton", "runs", runId);
    await mkdir(runDir, { recursive: true });
    await writeFile(getRunManifestPath(cwd, runId), "{not-json", "utf8");
    await setActiveRunPointer(cwd, runId);
    const pointerBefore = await readFile(getActiveRunPointerPath(cwd), "utf8");

    await assert.rejects(
      () => createIdleRun(cwd, { ...runInput, taskBrief: "blocked by corrupt manifest" }),
      UnreadableActiveRunError,
    );

    assert.equal(await readFile(getActiveRunPointerPath(cwd), "utf8"), pointerBefore);
    assert.deepEqual(await readdir(getRunsDir(cwd)), [runId]);
    assert.equal(await loadActiveRun(cwd), null);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("inspectActiveRunPointer reports absent, ok and unreadable pointers", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-store-inspect-pointer-"));

  try {
    assert.deepEqual(await inspectActiveRunPointer(cwd), { status: "absent" });

    await ensureBatonScaffolding(cwd);
    assert.deepEqual(await inspectActiveRunPointer(cwd), { status: "absent" });

    await setActiveRunPointer(cwd, "20260623000000-inspect01");
    assert.deepEqual(await inspectActiveRunPointer(cwd), {
      status: "ok",
      pointer: { runId: "20260623000000-inspect01" },
    });

    await writeFile(getActiveRunPointerPath(cwd), "{not-json", "utf8");
    assert.deepEqual(await inspectActiveRunPointer(cwd), { status: "unreadable" });

    await writeFile(getActiveRunPointerPath(cwd), `${JSON.stringify({})}\n`, "utf8");
    assert.deepEqual(await inspectActiveRunPointer(cwd), { status: "unreadable" });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("inspectActiveRun reports absent, ok and unreadable run manifests", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-store-inspect-run-"));
  runInput.targetDirectory = cwd;

  try {
    assert.deepEqual(await inspectActiveRun(cwd), { status: "absent" });

    const manifest = await createIdleRun(cwd, runInput);
    const inspection = await inspectActiveRun(cwd);
    assert.equal(inspection.status, "ok");
    assert.equal(inspection.manifest?.id, manifest.id);

    await rm(getRunManifestPath(cwd, manifest.id));
    assert.deepEqual(await inspectActiveRun(cwd), { status: "unreadable" });

    await writeFile(getRunManifestPath(cwd, manifest.id), `${JSON.stringify({ id: manifest.id })}\n`, "utf8");
    assert.deepEqual(await inspectActiveRun(cwd), { status: "unreadable" });

    await writeFile(getActiveRunPointerPath(cwd), "{not-json", "utf8");
    assert.deepEqual(await inspectActiveRun(cwd), { status: "unreadable" });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("createIdleRun refuses to overwrite an unreadable pointer and leaves it byte-identical", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-store-corrupt-pointer-"));
  runInput.targetDirectory = cwd;

  try {
    await ensureBatonScaffolding(cwd);
    const damaged = '{"runId": "20260623000000-trunc';
    await writeFile(getActiveRunPointerPath(cwd), damaged, "utf8");

    await assert.rejects(
      () => createIdleRun(cwd, { ...runInput, taskBrief: "blocked by corrupt pointer" }),
      UnreadableActiveRunError,
    );

    assert.equal(await readFile(getActiveRunPointerPath(cwd), "utf8"), damaged);
    assert.deepEqual(await readdir(getRunsDir(cwd)), []);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("loadMostRecentTerminalRun returns null for unreadable manifest", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-store-corrupt-terminal-"));
  const runId = "20260623000000-corrupt03";

  try {
    const runDir = join(cwd, ".pi", "baton", "runs", runId);
    await mkdir(runDir, { recursive: true });
    await writeFile(getRunManifestPath(cwd, runId), "{not-json", "utf8");
    await setActiveRunPointer(cwd, runId);

    assert.equal(await loadMostRecentTerminalRun(cwd), null);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("loadMostRecentTerminalRun returns null when pointer targets non-terminal run", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-store-nonterminal-pointer-"));
  runInput.targetDirectory = cwd;

  try {
    const manifest = await createIdleRun(cwd, { ...runInput, taskBrief: "still running" });
    await updateRunState(cwd, manifest.id, { state: "running", currentStep: "implement" });

    assert.equal(await loadMostRecentTerminalRun(cwd), null);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("loadMostRecentTerminalRun exposes failed run with iteration-cap reason", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-store-failed-terminal-"));
  runInput.targetDirectory = cwd;

  try {
    const manifest = await createIdleRun(cwd, { ...runInput, taskBrief: "cap exhausted" });
    await updateRunState(cwd, manifest.id, {
      state: "failed",
      currentStep: "review",
      lastStep: "fix",
      iteration: 2,
      failureReason: "Iteration cap (2) reached",
    });

    const terminal = await loadMostRecentTerminalRun(cwd);
    assert.equal(terminal?.state, "failed");
    assert.match(terminal?.failureReason ?? "", /Iteration cap \(2\) reached/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("loadTerminalRunHistory reports the omitted count alongside runs and skippedCount", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-store-history-omitted-"));

  try {
    for (let index = 0; index < 12; index += 1) {
      const day = String(index + 1).padStart(2, "0");
      const runId = `202608${day}000000-omit${String(index).padStart(4, "0")}`;
      const runDir = join(cwd, ".pi", "baton", "runs", runId);
      await mkdir(runDir, { recursive: true });
      const manifest = {
        id: runId,
        state: "completed",
        workflowId: "default-review-loop",
        workflowName: "Default Review Loop",
        workflowPath: runInput.workflowPath,
        workflowSource: "builtin",
        taskBrief: "omitted count",
        targetDirectory: cwd,
        entryStep: "implement",
        currentStep: null,
        lastStep: "review",
        iteration: 2,
        iterationCap: 2,
        createdAt: `2026-08-${day}T10:00:00.000Z`,
        updatedAt: `2026-08-${day}T12:00:00.000Z`,
      };
      await writeFile(getRunManifestPath(cwd, runId), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    }

    const corruptId = "20260901000000-corrupt04";
    await mkdir(join(cwd, ".pi", "baton", "runs", corruptId), { recursive: true });
    await writeFile(getRunManifestPath(cwd, corruptId), "{not-json", "utf8");

    const history = await loadTerminalRunHistory(cwd);
    assert.equal(history.runs.length, 10);
    assert.equal(history.skippedCount, 1);
    assert.equal(history.omittedCount, 2);

    const raised = await loadTerminalRunHistory(cwd, { limit: 25 });
    assert.equal(raised.runs.length, 12);
    assert.equal(raised.skippedCount, 1);
    assert.equal(raised.omittedCount, 0);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
