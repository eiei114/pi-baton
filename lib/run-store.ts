import { readdir, readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import {
  ensureBatonScaffolding,
  ensureRunDirs,
  getActiveRunPointerPath,
  getRunManifestPath,
  getRunStepsDir,
  getRunsDir,
} from "./paths.ts";
import { isTerminalRunState } from "./run-state.ts";
import type { ActiveRunPointer, RunManifest, RunState, StepRecord } from "./types.ts";

function nowIso(): string {
  return new Date().toISOString();
}

async function readJson<T>(filePath: string): Promise<T> {
  const text = await readFile(filePath, "utf8");
  return JSON.parse(text) as T;
}

async function writeJson(filePath: string, value: unknown): Promise<void> {
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export class ActiveRunGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ActiveRunGuardError";
  }
}

export class UnreadableActiveRunError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnreadableActiveRunError";
  }
}

export async function readActiveRunPointer(cwd: string): Promise<ActiveRunPointer | null> {
  try {
    return await readJson<ActiveRunPointer>(getActiveRunPointerPath(cwd));
  } catch {
    return null;
  }
}

export type ActiveRunPointerInspection =
  | { status: "absent" }
  | { status: "ok"; pointer: ActiveRunPointer }
  | { status: "unreadable" };

export async function inspectActiveRunPointer(cwd: string): Promise<ActiveRunPointerInspection> {
  let text: string;
  try {
    text = await readFile(getActiveRunPointerPath(cwd), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { status: "absent" };
    return { status: "unreadable" };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { status: "unreadable" };
  }

  if (!parsed || typeof parsed !== "object") return { status: "unreadable" };
  const runId = (parsed as Partial<ActiveRunPointer>).runId;
  if (typeof runId !== "string" || !runId) return { status: "unreadable" };

  return { status: "ok", pointer: parsed as ActiveRunPointer };
}

export type ActiveRunInspection =
  | { status: "absent" }
  | { status: "ok"; manifest: RunManifest }
  | { status: "unreadable" };

export async function inspectActiveRun(cwd: string): Promise<ActiveRunInspection> {
  const pointer = await inspectActiveRunPointer(cwd);
  if (pointer.status !== "ok") return { status: pointer.status };

  let manifest: unknown;
  try {
    manifest = await readJson<unknown>(getRunManifestPath(cwd, pointer.pointer.runId));
  } catch {
    return { status: "unreadable" };
  }
  if (!isCompleteRunManifest(manifest)) return { status: "unreadable" };

  return { status: "ok", manifest };
}

export async function readRunManifest(cwd: string, runId: string): Promise<RunManifest> {
  return readJson<RunManifest>(getRunManifestPath(cwd, runId));
}

export async function loadActiveRun(cwd: string): Promise<RunManifest | null> {
  const pointer = await readActiveRunPointer(cwd);
  if (!pointer?.runId) return null;

  try {
    const manifest = await readRunManifest(cwd, pointer.runId);
    if (isTerminalRunState(manifest.state)) {
      return null;
    }
    return manifest;
  } catch {
    return null;
  }
}

export const TERMINAL_HISTORY_DEFAULT_LIMIT = 10;
export const TERMINAL_HISTORY_HARD_CAP = 20;
export const TERMINAL_HISTORY_MAX_SCAN = 200;

export interface TerminalRunHistoryResult {
  runs: RunManifest[];
  skippedCount: number;
  omittedCount: number;
  effectiveLimit: number;
  scanCapped: boolean;
}

export function isCompleteRunManifest(value: unknown): value is RunManifest {
  if (!value || typeof value !== "object") return false;

  const manifest = value as Partial<RunManifest>;
  return (
    typeof manifest.id === "string" &&
    typeof manifest.state === "string" &&
    typeof manifest.workflowName === "string" &&
    typeof manifest.updatedAt === "string" &&
    typeof manifest.createdAt === "string" &&
    typeof manifest.iteration === "number" &&
    (manifest.lastStep === null || typeof manifest.lastStep === "string")
  );
}

function runIdTimestamp(runId: string): string {
  const prefix = runId.slice(0, 14);
  return /^\d{14}$/.test(prefix) ? prefix : "";
}

function compareRunIdsNewestFirst(a: string, b: string): number {
  const aTimestamp = runIdTimestamp(a);
  const bTimestamp = runIdTimestamp(b);
  if (aTimestamp && bTimestamp && aTimestamp !== bTimestamp) {
    return bTimestamp.localeCompare(aTimestamp);
  }

  return b.localeCompare(a);
}

function compareRunsNewestFirst(a: RunManifest, b: RunManifest): number {
  const updatedCompare = b.updatedAt.localeCompare(a.updatedAt);
  if (updatedCompare !== 0) return updatedCompare;

  const createdCompare = b.createdAt.localeCompare(a.createdAt);
  if (createdCompare !== 0) return createdCompare;

  return compareRunIdsNewestFirst(a.id, b.id);
}

export async function loadTerminalRunHistory(
  cwd: string,
  options: { limit?: number; ensureDirectories?: boolean } = {},
): Promise<TerminalRunHistoryResult> {
  if (options.ensureDirectories !== false) {
    await ensureBatonScaffolding(cwd);
  }

  const limit = Math.min(
    Math.max(1, options.limit ?? TERMINAL_HISTORY_DEFAULT_LIMIT),
    TERMINAL_HISTORY_HARD_CAP,
  );

  let entries;
  try {
    entries = await readdir(getRunsDir(cwd), { withFileTypes: true });
  } catch {
    return { runs: [], skippedCount: 0, omittedCount: 0, effectiveLimit: limit, scanCapped: false };
  }

  const directoryIds = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort(compareRunIdsNewestFirst);
  const scanCapped = directoryIds.length > TERMINAL_HISTORY_MAX_SCAN;
  const runIds = directoryIds.slice(0, TERMINAL_HISTORY_MAX_SCAN);

  const scanResults = await Promise.all(
    runIds.map(async (runId) => {
      try {
        const manifest = await readJson<unknown>(getRunManifestPath(cwd, runId));
        if (!isCompleteRunManifest(manifest)) {
          return { kind: "skipped" as const };
        }
        if (!isTerminalRunState(manifest.state)) {
          return { kind: "non-terminal" as const };
        }
        return { kind: "terminal" as const, manifest };
      } catch {
        return { kind: "skipped" as const };
      }
    }),
  );

  const terminalRuns: RunManifest[] = [];
  let skippedCount = 0;

  for (const result of scanResults) {
    if (result.kind === "skipped") {
      skippedCount++;
      continue;
    }
    if (result.kind === "terminal") {
      terminalRuns.push(result.manifest);
    }
  }

  terminalRuns.sort(compareRunsNewestFirst);

  const runs = terminalRuns.slice(0, limit);
  return {
    runs,
    skippedCount,
    omittedCount: terminalRuns.length - runs.length,
    effectiveLimit: limit,
    scanCapped,
  };
}

export async function loadMostRecentTerminalRun(cwd: string): Promise<RunManifest | null> {
  const pointer = await readActiveRunPointer(cwd);
  if (!pointer?.runId) return null;

  try {
    const manifest = await readRunManifest(cwd, pointer.runId);
    if (!isTerminalRunState(manifest.state)) {
      return null;
    }
    return manifest;
  } catch {
    return null;
  }
}

export async function saveRunManifest(cwd: string, manifest: RunManifest): Promise<void> {
  manifest.updatedAt = nowIso();
  await writeJson(getRunManifestPath(cwd, manifest.id), manifest);
}

export async function setActiveRunPointer(cwd: string, runId: string): Promise<void> {
  await writeJson(getActiveRunPointerPath(cwd), { runId } satisfies ActiveRunPointer);
}

export interface CreateRunInput {
  workflowId: string;
  workflowName: string;
  workflowPath: string;
  workflowSource: "user" | "builtin";
  taskBrief: string;
  targetDirectory: string;
  entryStep: string;
  iterationCap: number;
}

export async function createIdleRun(cwd: string, input: CreateRunInput): Promise<RunManifest> {
  await ensureBatonScaffolding(cwd);

  const inspection = await inspectActiveRun(cwd);
  if (inspection.status === "unreadable") {
    throw new UnreadableActiveRunError(
      "The active run pointer or its run manifest is unreadable. Refusing to overwrite .pi/baton/active-run.json.",
    );
  }
  if (inspection.status === "ok" && !isTerminalRunState(inspection.manifest.state)) {
    throw new ActiveRunGuardError(
      `Active run ${inspection.manifest.id} is ${inspection.manifest.state}. Use /baton:status or /baton:run before starting a new run.`,
    );
  }

  const timestamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const runId = `${timestamp}-${randomUUID().slice(0, 8)}`;
  await ensureRunDirs(cwd, runId);

  const manifest: RunManifest = {
    id: runId,
    state: "idle",
    workflowId: input.workflowId,
    workflowName: input.workflowName,
    workflowPath: input.workflowPath,
    workflowSource: input.workflowSource,
    taskBrief: input.taskBrief,
    targetDirectory: input.targetDirectory,
    entryStep: input.entryStep,
    currentStep: input.entryStep,
    lastStep: null,
    iteration: 0,
    iterationCap: input.iterationCap,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };

  await saveRunManifest(cwd, manifest);
  await setActiveRunPointer(cwd, runId);
  return manifest;
}

export async function updateRunState(
  cwd: string,
  runId: string,
  patch: Partial<RunManifest> & { state?: RunState },
): Promise<RunManifest> {
  const manifest = await readRunManifest(cwd, runId);
  const next = { ...manifest, ...patch, updatedAt: nowIso() };
  await saveRunManifest(cwd, next);
  return next;
}

export async function writeStepRecord(cwd: string, runId: string, record: StepRecord): Promise<string> {
  const fileName = `${record.stepName}-${record.iteration}-${record.finishedAt.replace(/[:.]/g, "")}.json`;
  const filePath = `${getRunStepsDir(cwd, runId)}/${fileName}`;
  await writeJson(filePath, record);
  return filePath;
}
