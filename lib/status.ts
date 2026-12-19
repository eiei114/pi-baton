import { boundedSingleLineText } from "./bounded-text.ts";
import {
  TERMINAL_HISTORY_HARD_CAP,
  TERMINAL_HISTORY_MAX_SCAN,
  type TerminalRunHistoryResult,
} from "./run-store.ts";
import { isTerminalRunState } from "./run-state.ts";
import type { RunManifest } from "./types.ts";

/**
 * Code points kept per free-text notice field (`task brief`, `failure`, history workflow
 * name and last step, and the `/baton:run` result notice's `failure` line). A cut value
 * ends with `…`, so a bounded field renders at most `STATUS_MAX_TEXT_CODE_POINTS + 1`
 * code points.
 */
export const STATUS_MAX_TEXT_CODE_POINTS = 300;

export function formatStatusSummary(manifest: RunManifest): string {
  const lines: string[] = [];

  if (isTerminalRunState(manifest.state)) {
    lines.push(`This Baton run has finished (${manifest.state}).`);
  }

  lines.push(
    `workflow: ${manifest.workflowName}`,
    `task brief: ${boundedNoticeText(manifest.taskBrief)}`,
    `last step: ${manifest.lastStep ?? "(none)"}`,
    `current step: ${manifest.currentStep ?? "(none)"}`,
    `run state: ${manifest.state}`,
    `iteration count: ${manifest.iteration}`,
    `run directory: ${formatRelativeRunDirectory(manifest.id)}`,
  );

  if (manifest.failureReason) {
    lines.push(`failure: ${boundedNoticeText(manifest.failureReason)}`);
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

/**
 * Renders a notice free-text field as one bounded line, marked with `…` when cut. Shared
 * by `/baton:status`, `/baton:history` and the `/baton:run` result notice so one bound
 * defines every surface that prints a manifest field.
 */
export function boundedNoticeText(value: string): string {
  const bounded = boundedSingleLineText(value, STATUS_MAX_TEXT_CODE_POINTS);
  return bounded.truncated ? `${bounded.text}…` : bounded.text;
}

function formatHistoryRow(manifest: RunManifest): string {
  const lastStep = boundedNoticeText(manifest.lastStep ?? "(none)");
  return [
    manifest.state,
    manifest.id,
    boundedNoticeText(manifest.workflowName),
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
      const guidance =
        result.effectiveLimit >= TERMINAL_HISTORY_HARD_CAP
          ? `/baton:history lists at most ${TERMINAL_HISTORY_HARD_CAP}`
          : "use /baton:history <count> to list more";
      lines.push(`(${result.omittedCount} older terminal run(s) not shown; ${guidance})`);
    }
  }

  if (result.scanCapped) {
    lines.push(
      `(the history scan stopped after ${TERMINAL_HISTORY_MAX_SCAN} run directories, so even older runs are not counted)`,
    );
  }

  if (result.skippedCount > 0) {
    lines.push(`(${result.skippedCount} run(s) skipped: unreadable or incomplete manifest)`);
  }

  return lines.join("\n");
}
