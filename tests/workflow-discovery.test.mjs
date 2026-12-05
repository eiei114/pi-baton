import assert from "node:assert/strict";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const { discoverWorkflowItems, loadWorkflowById } = await import("../lib/workflow-discovery.ts");
const { WorkflowValidationError } = await import("../lib/workflow-schema.ts");

const userWorkflow = `name: User First
iteration_cap: 2
steps:
  implement:
    agent: worker
    prompt: go
    next: review
  review:
    agent: reviewer
    prompt: check
    on_accept: _complete
    on_reject: implement
`;

test("discoverWorkflowItems lists the two-stage review gauntlet builtin workflow", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-discovery-builtin-"));

  try {
    const items = await discoverWorkflowItems(cwd);
    const item = items.find((candidate) => candidate.id === "two-stage-review-gauntlet");
    assert.equal(item?.name, "Two-Stage Review Gauntlet");
    assert.equal(item?.source, "builtin");

    const workflow = await loadWorkflowById(cwd, "two-stage-review-gauntlet");
    assert.equal(workflow.iteration_cap, 4);
    assert.equal(workflow.entryStep, "draft");
    assert.equal(workflow.steps.draft.kind, "linear");
    assert.equal(workflow.steps.draft.next, "technical_review");
    assert.equal(workflow.steps.technical_review.kind, "review");
    assert.equal(workflow.steps.technical_review.on_accept, "editorial_review");
    assert.equal(workflow.steps.technical_review.on_reject, "fix");
    assert.equal(workflow.steps.editorial_review.kind, "review");
    assert.equal(workflow.steps.editorial_review.on_accept, "_complete");
    assert.equal(workflow.steps.editorial_review.on_reject, "fix");
    assert.equal(workflow.steps.fix.kind, "linear");
    assert.equal(workflow.steps.fix.next, "technical_review");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("discoverWorkflowItems fails validation for invalid user workflow YAML", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-discovery-invalid-"));
  const workflowsDir = join(cwd, ".pi", "baton", "workflows");

  try {
    await mkdir(workflowsDir, { recursive: true });
    await writeFile(
      join(workflowsDir, "broken.yaml"),
      "name: Broken\niteration_cap: 1\nsteps:\n  a:\n    agent: worker\n    prompt: x\n    next: missing\n",
      "utf8",
    );

    await assert.rejects(() => discoverWorkflowItems(cwd), /unknown step "missing"/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("loadWorkflowById loads a builtin workflow without scanning unrelated user YAML", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-discovery-direct-"));
  const workflowsDir = join(cwd, ".pi", "baton", "workflows");

  try {
    await mkdir(workflowsDir, { recursive: true });
    await writeFile(join(workflowsDir, "broken.yaml"), "name: Broken\nsteps: {}\n", "utf8");

    const workflow = await loadWorkflowById(cwd, "default-review-loop");
    assert.equal(workflow.id, "default-review-loop");
    assert.equal(workflow.source, "builtin");
    assert.equal(workflow.entryStep, "implement");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("loadWorkflowById prefers a user workflow over a builtin with the same id", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-discovery-precedence-"));
  const workflowsDir = join(cwd, ".pi", "baton", "workflows");

  try {
    await mkdir(workflowsDir, { recursive: true });
    await writeFile(join(workflowsDir, "default-review-loop.yaml"), userWorkflow, "utf8");

    const workflow = await loadWorkflowById(cwd, "default-review-loop");
    assert.equal(workflow.name, "User First");
    assert.equal(workflow.source, "user");
    assert.equal(workflow.path, join(workflowsDir, "default-review-loop.yaml"));
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("loadWorkflowById rejects a schema-invalid user workflow instead of falling back to the builtin", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-discovery-shadow-invalid-"));
  const workflowsDir = join(cwd, ".pi", "baton", "workflows");

  try {
    await mkdir(workflowsDir, { recursive: true });
    await writeFile(
      join(workflowsDir, "default-review-loop.yaml"),
      "name: Broken Override\niteration_cap: 0\nsteps:\n  implement:\n    agent: worker\n    prompt: go\n    next: implement\n",
      "utf8",
    );

    await assert.rejects(
      () => loadWorkflowById(cwd, "default-review-loop"),
      (error) => {
        assert.ok(error instanceof WorkflowValidationError);
        // The message must name the offending field, never the machine-specific path.
        assert.match(error.message, /iteration_cap must be a positive integer/);
        assert.ok(!error.message.includes(cwd));
        return true;
      },
    );
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("loadWorkflowById rejects unknown workflow ids", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-discovery-unknown-"));

  try {
    await assert.rejects(() => loadWorkflowById(cwd, "missing-workflow"), /Unknown workflow: missing-workflow/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("loadWorkflowById rejects workflow ids that escape the workflow directories", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-baton-discovery-traversal-"));
  const cwd = join(root, "cwd");
  const workflowsDir = join(cwd, ".pi", "baton", "workflows");

  try {
    await mkdir(workflowsDir, { recursive: true });
    // A valid workflow one level above the workflow directory must stay unreachable by id.
    await writeFile(join(cwd, ".pi", "baton", "escaped.yaml"), userWorkflow, "utf8");

    await assert.rejects(() => loadWorkflowById(cwd, "../escaped"), /Unknown workflow: \.\.\/escaped/);
    await assert.rejects(() => loadWorkflowById(cwd, "..\\escaped"), /Unknown workflow/);
    await assert.rejects(() => loadWorkflowById(cwd, ".."), /Unknown workflow/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("discoverWorkflowItems sorts by ID within each source, with user workflows first", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-baton-discovery-"));
  const workflowsDir = join(cwd, ".pi", "baton", "workflows");

  try {
    await mkdir(workflowsDir, { recursive: true });
    await writeFile(join(workflowsDir, "user-first-extra.yaml"), userWorkflow.replace("User First", "Alpha"), "utf8");
    await writeFile(join(workflowsDir, "z-last.yaml"), userWorkflow.replace("User First", "Beta"), "utf8");
    await writeFile(join(workflowsDir, "user-first.yaml"), userWorkflow, "utf8");

    const items = await discoverWorkflowItems(cwd);
    assert.deepEqual(items.map(({ id, source }) => [id, source]), [
      ["user-first", "user"],
      ["user-first-extra", "user"],
      ["z-last", "user"],
      ["default-review-loop", "builtin"],
      ["two-stage-review-gauntlet", "builtin"],
    ]);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
