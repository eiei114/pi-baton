import { readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { MissingAgentsError, validateWorkflowAgents } from "../lib/agents.ts";
import { ensureBatonScaffolding } from "../lib/paths.ts";
import { formatRunResultSummary, runContinuous } from "../lib/run-engine.ts";
import {
  formatInspectChooserPrompt,
  formatInspectCountClampNotice,
  formatRunInspection,
  formatRunInspectionChoice,
  inspectSelectedRun,
} from "../lib/run-inspection.ts";
import { createRunUiController } from "../lib/run-ui.ts";
import {
  ActiveRunGuardError,
  UnreadableActiveRunError,
  createIdleRun,
  inspectActiveRun,
  loadActiveRun,
  loadMostRecentTerminalRun,
  loadTerminalRunHistory,
} from "../lib/run-store.ts";
import {
  NO_ACTIVE_RUN_MESSAGE,
  UNREADABLE_ACTIVE_RUN_MESSAGE,
  formatHistorySummary,
  formatStatusSummary,
} from "../lib/status.ts";
import { createSubagentRunner } from "../lib/subagent-runner.ts";
import { WorkflowNameCollisionError, createWorkflowScaffold } from "../lib/workflow-scaffold.ts";
import { WorkflowValidationError, parseWorkflowDocument } from "../lib/workflow-schema.ts";
import { discoverWorkflowItems, loadWorkflowById } from "../lib/workflow-discovery.ts";

function requireUi(ctx: ExtensionCommandContext): boolean {
  if (ctx.hasUI) return true;
  ctx.ui.notify("Pi Baton commands require interactive UI.", "warning");
  return false;
}

async function openWorkflowEditor(ctx: ExtensionCommandContext, filePath: string): Promise<void> {
  const id = basename(filePath, ".yaml");
  let content = await readFile(filePath, "utf8");
  while (true) {
    const edited = await ctx.ui.editor(`Edit workflow: ${basename(filePath)}`, content);
    // Cancel or an unchanged re-submission keeps the valid file on disk as-is.
    if (edited === undefined || edited === content) return;
    try {
      parseWorkflowDocument(edited, { id, source: "user", path: filePath });
    } catch (error) {
      if (!(error instanceof WorkflowValidationError)) throw error;
      ctx.ui.notify(`Workflow validation failed: ${error.message}`, "warning");
      content = edited;
      continue;
    }
    await writeFile(filePath, edited, "utf8");
    return;
  }
}

export default function (pi: ExtensionAPI) {
  pi.registerCommand("baton:new", {
    description: "Create a derived workflow scaffold from default-review-loop",
    handler: async (_args, ctx) => {
      if (!requireUi(ctx)) return;

      try {
        await ensureBatonScaffolding(ctx.cwd);

        while (true) {
          const displayName = await ctx.ui.input("Workflow name:", "My Review Loop");
          if (displayName === undefined) return;

          const trimmed = displayName.trim();
          if (!trimmed) {
            ctx.ui.notify("Workflow name is required.", "warning");
            continue;
          }

          try {
            const { filePath } = await createWorkflowScaffold(ctx.cwd, trimmed);
            await openWorkflowEditor(ctx, filePath);
            ctx.ui.notify(`Created workflow scaffold: ${filePath}`, "info");
            return;
          } catch (error) {
            if (error instanceof WorkflowNameCollisionError) {
              ctx.ui.notify(`${error.message}. Choose a different name.`, "warning");
              continue;
            }
            throw error;
          }
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        ctx.ui.notify(`Failed to create workflow scaffold: ${message}`, "error");
      }
    },
  });

  pi.registerCommand("baton:start", {
    description: "Create an idle Baton run from a workflow and task brief",
    handler: async (_args, ctx) => {
      if (!requireUi(ctx)) return;

      try {
        await ensureBatonScaffolding(ctx.cwd);

        const workflows = await discoverWorkflowItems(ctx.cwd);
        if (workflows.length === 0) {
          ctx.ui.notify("No workflows found. Run /baton:new first.", "warning");
          return;
        }

        // Pi returns the label, so number the rows to keep even same-ID entries distinct.
        const labels = workflows.map((workflow, index) =>
          `${index + 1}. ${workflow.name} (${workflow.id})`,
        );
        const selectedLabel = await ctx.ui.select("Choose workflow:", labels);
        if (selectedLabel === undefined) return;

        const selectedIndex = labels.indexOf(selectedLabel);
        if (selectedIndex < 0) return;

        const workflow = await loadWorkflowById(ctx.cwd, workflows[selectedIndex].id);
        validateWorkflowAgents(ctx.cwd, workflow);

        const taskBrief = await ctx.ui.input("Task brief:", "");
        if (taskBrief === undefined) return;

        const trimmedBrief = taskBrief.trim();
        if (!trimmedBrief) {
          ctx.ui.notify("Task brief is required.", "warning");
          return;
        }

        const manifest = await createIdleRun(ctx.cwd, {
          workflowId: workflow.id,
          workflowName: workflow.name,
          workflowPath: workflow.path,
          workflowSource: workflow.source,
          taskBrief: trimmedBrief,
          targetDirectory: ctx.cwd,
          entryStep: workflow.entryStep,
          iterationCap: workflow.iteration_cap,
        });

        ctx.ui.notify(
          `Idle run created (${manifest.id}). Run /baton:run when ready.`,
          "info",
        );
      } catch (error) {
        if (error instanceof ActiveRunGuardError) {
          ctx.ui.notify(error.message, "warning");
          return;
        }
        if (error instanceof UnreadableActiveRunError) {
          ctx.ui.notify(UNREADABLE_ACTIVE_RUN_MESSAGE, "warning");
          return;
        }
        if (error instanceof WorkflowValidationError) {
          ctx.ui.notify(`Workflow validation failed: ${error.message}`, "error");
          return;
        }
        if (error instanceof MissingAgentsError) {
          ctx.ui.notify(error.message, "error");
          return;
        }

        const message = error instanceof Error ? error.message : String(error);
        ctx.ui.notify(`Failed to start Baton run: ${message}`, "error");
      }
    },
  });

  pi.registerCommand("baton:run", {
    description: "Run the active idle Baton run to a terminal state",
    handler: async (_args, ctx) => {
      try {
        const manifest = await loadActiveRun(ctx.cwd);
        if (!manifest) {
          ctx.ui.notify(NO_ACTIVE_RUN_MESSAGE, "info");
          return;
        }

        if (manifest.state !== "idle" && manifest.state !== "running") {
          ctx.ui.notify(`Run ${manifest.id} is already terminal (${manifest.state}).`, "warning");
          return;
        }

        const workflow = await loadWorkflowById(ctx.cwd, manifest.workflowId);
        validateWorkflowAgents(ctx.cwd, workflow);

        const runUi = createRunUiController(ctx);

        try {
          const summary = await runContinuous({
            cwd: ctx.cwd,
            runId: manifest.id,
            stepRunner: createSubagentRunner(),
            sessionModel: ctx.model,
            onProgress: runUi.onProgress,
          });

          ctx.ui.notify(formatRunResultSummary(summary), summary.state === "completed" ? "info" : "error");
        } finally {
          runUi.clear();
        }
      } catch (error) {
        if (error instanceof WorkflowValidationError) {
          ctx.ui.notify(`Workflow validation failed: ${error.message}`, "error");
          return;
        }
        if (error instanceof MissingAgentsError) {
          ctx.ui.notify(error.message, "error");
          return;
        }

        const message = error instanceof Error ? error.message : String(error);
        ctx.ui.notify(`Baton run failed: ${message}`, "error");
      }
    },
  });

  pi.registerCommand("baton:status", {
    description: "Show the active Baton run summary",
    handler: async (_args, ctx) => {
      if (!requireUi(ctx)) return;

      const inspection = await inspectActiveRun(ctx.cwd);
      if (inspection.status === "unreadable") {
        ctx.ui.notify(UNREADABLE_ACTIVE_RUN_MESSAGE, "warning");
        return;
      }

      const manifest = (await loadActiveRun(ctx.cwd)) ?? (await loadMostRecentTerminalRun(ctx.cwd));
      if (!manifest) {
        ctx.ui.notify(NO_ACTIVE_RUN_MESSAGE, "info");
        return;
      }

      ctx.ui.notify(formatStatusSummary(manifest), "info");
    },
  });

  pi.registerCommand("baton:history", {
    description: "List recent completed or failed Baton runs from persisted history",
    handler: async (args, ctx) => {
      if (!requireUi(ctx)) return;

      const rawCount = (args ?? "").trim();
      let limit: number | undefined;
      if (rawCount) {
        if (!/^\d+$/.test(rawCount) || Number(rawCount) < 1) {
          ctx.ui.notify(
            "Invalid history count. Use /baton:history <count> with a positive whole number, e.g. /baton:history 25.",
            "warning",
          );
          return;
        }
        limit = Number(rawCount);
      }

      const history = await loadTerminalRunHistory(ctx.cwd, { limit, ensureDirectories: false });
      ctx.ui.notify(formatHistorySummary(history), "info");
    },
  });

  pi.registerCommand("baton:inspect", {
    description: "Inspect structured step summaries from a selected completed or failed run",
    handler: async (args, ctx) => {
      if (!requireUi(ctx)) return;

      const rawCount = (args ?? "").trim();
      let limit: number | undefined;
      if (rawCount) {
        if (!/^\d+$/.test(rawCount) || Number(rawCount) < 1) {
          ctx.ui.notify(
            "Invalid inspect count. Use /baton:inspect <count> with a positive whole number, e.g. /baton:inspect 15.",
            "warning",
          );
          return;
        }
        limit = Number(rawCount);
      }

      try {
        const history = await loadTerminalRunHistory(ctx.cwd, { limit, ensureDirectories: false });
        if (history.runs.length === 0) {
          ctx.ui.notify(
            "No completed or failed Baton runs to inspect. Use /baton:history to review persisted run history.",
            "info",
          );
          return;
        }

        if (limit !== undefined) {
          const clampNotice = formatInspectCountClampNotice(limit, history.effectiveLimit);
          if (clampNotice) ctx.ui.notify(clampNotice, "info");
        }

        const choices = history.runs.map((manifest, index) =>
          formatRunInspectionChoice(manifest, index),
        );
        const selectedChoice = await ctx.ui.select(formatInspectChooserPrompt(history), choices);
        if (!selectedChoice) return;

        const selectedIndex = choices.indexOf(selectedChoice);
        if (selectedIndex < 0) return;

        const selectedRun = history.runs[selectedIndex];
        const result = await inspectSelectedRun(ctx.cwd, selectedRun.id);
        if (result.status === "stale") {
          ctx.ui.notify(
            "The selected run is unavailable or is no longer terminal. Use /baton:history and choose a completed or failed run.",
            "warning",
          );
          return;
        }

        ctx.ui.notify(formatRunInspection(result.inspection), "info");
      } catch {
        ctx.ui.notify(
          "Unable to inspect the selected run. Its manifest or structured step records may be unavailable.",
          "warning",
        );
      }
    },
  });
}
