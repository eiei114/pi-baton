import type { TerminalRunHistoryResult } from "./run-store.ts";
import { isTerminalRunState } from "./run-state.ts";
import type { RunManifest } from "./types.ts";

export function formatStatusSummary(manifest: RunManifest): string {
  const lines: string[] = [];

  if (isTerminalRunState(manifest.state)) {
    lines.push(`This Baton run has finished (${manifest.state}).`);
  }

  lines.push(
    `workflow: ${manifest.workflowName}`,
    `task brief: ${manifest.taskBrief}`,
    `last step: ${manifest.lastStep ?? "(none)"}`,
    `current step: ${manifest.currentStep ?? "(none)"}`,
    `run state: ${manifest.state}`,
    `iteration count: ${manifest.iteration}`,
    `run directory: ${formatRelativeRunDirectory(manifest.id)}`,
  );

  if (manifest.failureReason) {
    lines.push(`failure: ${manifest.failureReason}`);
  }

  return lines.join("\n");
}

export const NO_ACTIVE_RUN_MESSAGE =
  "No active Baton run. Start one with /baton:start after choosing a workflow and task brief.";

export const UNREADABLE_ACTIVE_RUN_MESSAGE =
  "Cannot read the active Baton run: .pi/baton/active-run.json or its run manifest is unreadable. Repair or move .pi/baton/active-run.json, then use /baton:history to pick the run.";

export const NO_TERMINAL_HISTORY_MESSAGE =
  "No completed or failed Baton runs yet. Start one with /baton:start, then /baton:run.";

function formatRelativeRunDirectory(runId: string): string {
  return `.pi/baton/runs/${runId}`.replace(/\\/g, "/");
}

function formatHistoryRow(manifest: RunManifest): string {
  const lastStep = manifest.lastStep ?? "(none)";
  return [
    manifest.state,
    manifest.id,
    manifest.workflowName,
    `last: ${lastStep}`,
    `iter: ${manifest.iteration}`,
    `updated: ${manifest.updatedAt}`,
    formatRelativeRunDirectory(manifest.id),
  ].join(" | ");
}

export function formatHistorySummary(result: TerminalRunHistoryResult): string {
  const lines: string[] = [];

  if (result.runs.length === 0) {
    lines.push(NO_TERMINAL_HISTORY_MESSAGE);
  } else {
    for (const manifest of result.runs) {
      lines.push(formatHistoryRow(manifest));
    }
    if (result.omittedCount > 0) {
      lines.push(
        `(${result.omittedCount} older terminal run(s) not shown; use /baton:history <count> to list more)`,
      );
    }
  }

  if (result.skippedCount > 0) {
    lines.push(`(${result.skippedCount} run(s) skipped: unreadable or incomplete manifest)`);
  }

  return lines.join("\n");
}
