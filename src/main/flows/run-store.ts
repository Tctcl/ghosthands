import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import type { Recording } from "../../shared/flows/recording.js";
import { checkRecording } from "../../shared/flows/recording.js";
import {
  MAX_FLOW_RUN_JSON_BYTES,
  MAX_FLOW_RUN_PICTURE_BYTES,
  flowRunIdSchema,
  flowRunPictureRequestSchema,
  pictureMimeType,
  type FlowRunListResult,
  type FlowRunPictureResult,
  type FlowRunReadResult,
  type FlowRunRemoveResult,
  type FlowRunSaveResult,
  type FlowRunSource,
  type FlowRunSummary,
} from "../../shared/flows/runs.js";

export type FlowRunFileKind = "file" | "directory" | "symlink" | "other";

export interface FlowRunFileStat {
  readonly kind: FlowRunFileKind;
  readonly size: number;
  readonly mtimeMs?: number;
}

/** The file operations the run store needs, injected so tests can use an in-memory folder. */
export interface FlowRunFiles {
  exists(path: string): boolean;
  list(path: string): readonly string[];
  readText(path: string): string | undefined;
  readBytes(path: string): Uint8Array;
  lstat(path: string): FlowRunFileStat | undefined;
  realPath(path: string): string | undefined;
  remove(path: string): void;
  makeDirectory(path: string): void;
  writeText(path: string, text: string): void;
  rename(from: string, to: string): void;
}

const TEMP_RUN_PREFIX = ".tmp-";
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_LOCAL_RUNS = 200;

function statOf(path: string): FlowRunFileStat | undefined {
  try {
    const stat = lstatSync(path);
    const kind: FlowRunFileKind = stat.isSymbolicLink()
      ? "symlink"
      : stat.isFile()
        ? "file"
        : stat.isDirectory()
          ? "directory"
          : "other";
    return { kind, size: stat.size, mtimeMs: stat.mtimeMs };
  } catch {
    return undefined;
  }
}

/** Reads flow runs from folders on disk. */
export function nodeFlowRunFiles(): FlowRunFiles {
  return {
    exists: (path) => existsSync(path),
    list: (path) => {
      if (!existsSync(path)) return [];
      return readdirSync(path);
    },
    readText: (path) => {
      try {
        return readFileSync(path, "utf8");
      } catch {
        return undefined;
      }
    },
    readBytes: (path) => readFileSync(path),
    lstat: statOf,
    realPath: (path) => {
      try {
        return realpathSync(path);
      } catch {
        return undefined;
      }
    },
    remove: (path) => rmSync(path, { recursive: true, force: true }),
    makeDirectory: (path) => {
      mkdirSync(path, { recursive: true, mode: 0o700 });
    },
    writeText: (path, text) => {
      writeFileSync(path, text, { encoding: "utf8", mode: 0o600 });
    },
    rename: (from, to) => {
      renameSync(from, to);
    },
  };
}

export interface RunStoreOptions {
  /** Local runs in <userData>/flow-runs. */
  readonly localFolder: string;
  /** Read-only example runs shipped with the app. */
  readonly examplesFolder: string;
  readonly files: FlowRunFiles;
}

interface ResolvedFolder {
  readonly folder: string;
  readonly rootReal: string;
  readonly folderReal: string;
}

interface SourceRun {
  readonly source: FlowRunSource;
  readonly id: string;
  readonly folder: ResolvedFolder;
  readonly recording: Recording;
}

function isInside(base: string, target: string): boolean {
  const rel = relative(base, target);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function pictureNames(recording: Recording): Set<string> {
  const names = new Set<string>();
  for (const event of recording.events) {
    if (event.piece === "read_screen" && event.data.picture !== undefined) names.add(event.data.picture);
  }
  return names;
}

function compareNewest(a: FlowRunSummary, b: FlowRunSummary): number {
  if (a.broken !== b.broken) return a.broken ? 1 : -1;
  const at = a.broken || b.broken ? 0 : Date.parse(a.recorded);
  const bt = a.broken || b.broken ? 0 : Date.parse(b.recorded);
  if (at !== bt) return bt - at;
  if (a.source !== b.source) return a.source === "local" ? -1 : 1;
  return a.id.localeCompare(b.id);
}

/** Reads, lists and removes recorded flow runs. Local runs are writable; examples are read-only. */
export class RunStore {
  constructor(private readonly options: RunStoreOptions) {}

  list(): FlowRunListResult {
    try {
      const local = this.listFolder(this.options.localFolder, "local");
      const examples = this.listFolder(this.options.examplesFolder, "example");
      const localIds = new Set(local.map((run) => run.id));
      const runs = [...local, ...examples.filter((run) => !localIds.has(run.id))];
      runs.sort(compareNewest);
      return { ok: true, runs };
    } catch (error) {
      return {
        ok: false,
        error: `Could not read flow runs: ${errorText(error)} Check that the flow-runs folder is readable, then try again.`,
      };
    }
  }

  read(id: string): FlowRunReadResult {
    const parsed = flowRunIdSchema.safeParse(id);
    if (!parsed.success) return { ok: false, error: "This run id is not allowed." };
    try {
      const found = this.findSource(parsed.data);
      if (found.kind === "error") return { ok: false, error: found.error };
      const loaded = this.readSource(found.source, parsed.data);
      if (loaded.kind === "error") return { ok: false, error: loaded.error };
      return { ok: true, run: loaded.run.recording, source: loaded.run.source };
    } catch (error) {
      return { ok: false, error: `Could not read this run: ${errorText(error)} Try again or remove the broken run.` };
    }
  }

  picture(id: string, name: string): FlowRunPictureResult {
    const request = flowRunPictureRequestSchema.safeParse({ id, name });
    if (!request.success) return { ok: false, error: "This picture is not allowed." };
    try {
      const found = this.findSource(request.data.id);
      if (found.kind === "error") return { ok: false, error: found.error };
      const loaded = this.readSource(found.source, request.data.id);
      if (loaded.kind === "error") return { ok: false, error: loaded.error };
      if (!pictureNames(loaded.run.recording).has(request.data.name)) {
        return { ok: false, error: "This picture is not named by the run." };
      }
      const path = join(loaded.run.folder.folder, request.data.name);
      if (!isInside(loaded.run.folder.folder, path) || !isInside(loaded.run.folder.rootReal, loaded.run.folder.folderReal)) {
        return { ok: false, error: "This picture points outside the run folder." };
      }
      const stat = this.options.files.lstat(path);
      if (stat === undefined) return { ok: false, error: "This picture is missing from the run folder." };
      if (stat.kind !== "file") return { ok: false, error: "This picture is not a plain file." };
      const real = this.options.files.realPath(path);
      if (real === undefined || !isInside(loaded.run.folder.folderReal, real)) {
        return { ok: false, error: "This picture points outside the run folder." };
      }
      if (stat.size > MAX_FLOW_RUN_PICTURE_BYTES) {
        return { ok: false, error: "This picture is larger than 5 MB and cannot be shown." };
      }
      const bytes = this.options.files.readBytes(path);
      if (bytes.byteLength > MAX_FLOW_RUN_PICTURE_BYTES) {
        return { ok: false, error: "This picture is larger than 5 MB and cannot be shown." };
      }
      return { ok: true, bytes, mimeType: pictureMimeType(request.data.name) };
    } catch (error) {
      return {
        ok: false,
        error: `Could not read this picture: ${errorText(error)} Check the run folder and try again.`,
      };
    }
  }

  remove(id: string): FlowRunRemoveResult {
    const parsed = flowRunIdSchema.safeParse(id);
    if (!parsed.success) return { ok: false, error: "This run id is not allowed." };
    try {
      const localFolder = join(this.options.localFolder, parsed.data);
      const stat = this.options.files.lstat(localFolder);
      if (stat === undefined) {
        const examples = join(this.options.examplesFolder, parsed.data);
        const exampleStat = this.options.files.lstat(examples);
        if (exampleStat !== undefined) {
          return { ok: false, error: "Example runs are read-only and cannot be removed." };
        }
        return { ok: false, error: "This run is already removed. Refresh the list." };
      }
      if (stat.kind === "symlink") {
        return { ok: false, error: "This run points outside the flow runs folder and cannot be removed." };
      }
      if (stat.kind !== "directory") {
        return { ok: false, error: "This run is not a folder, so it cannot be removed." };
      }
      const resolved = this.resolveFolder("local", parsed.data);
      if (resolved.kind === "error") return { ok: false, error: resolved.error };
      this.options.files.remove(resolved.folder);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: `Could not remove this run: ${errorText(error)} Check the folder and try again.` };
    }
  }

  save(recording: Recording): FlowRunSaveResult {
    let tempFolder: string | undefined;
    let committed = false;
    try {
      const checked = checkRecording(recording);
      if (!checked.ok) {
        const first = checked.problems[0]?.message ?? "The recording does not match the recording format.";
        return { ok: false, error: `This run is broken: ${first} Run the flow again to make a new run.` };
      }
      const id = checked.recording.id;
      const serialized = JSON.stringify(checked.recording);
      if (Buffer.byteLength(serialized, "utf8") > MAX_FLOW_RUN_JSON_BYTES) {
        return {
          ok: false,
          error: "This run is larger than 20 MB and cannot be saved. Run a shorter flow or turn off Record runs in Settings.",
        };
      }
      const localStat = this.options.files.lstat(this.options.localFolder);
      if (localStat?.kind === "symlink") {
        return { ok: false, error: "The flow runs folder is a link. Replace it with a plain folder, then try again." };
      }
      if (localStat !== undefined && localStat.kind !== "directory") {
        return { ok: false, error: "The flow runs path is not a folder. Move the file out of the way, then try again." };
      }
      if (
        this.options.files.lstat(join(this.options.localFolder, id)) !== undefined ||
        this.options.files.lstat(join(this.options.examplesFolder, id)) !== undefined
      ) {
        return { ok: false, error: "A run with this id already exists. Remove the old run or run the flow with a new id." };
      }
      if (localStat === undefined) this.options.files.makeDirectory(this.options.localFolder);
      tempFolder = join(this.options.localFolder, `${TEMP_RUN_PREFIX}${randomUUID()}`);
      this.options.files.makeDirectory(tempFolder);
      this.options.files.writeText(join(tempFolder, "run.json"), serialized);
      const target = join(this.options.localFolder, id);
      if (this.options.files.lstat(target) !== undefined) {
        return { ok: false, error: "A run with this id already exists. Remove the old run or run the flow with a new id." };
      }
      this.options.files.rename(tempFolder, target);
      committed = true;
      return { ok: true, id };
    } catch (error) {
      return {
        ok: false,
        error: `Could not save this run: ${errorText(error)} Check that the app's data folder is writable and has space, then try again.`,
      };
    } finally {
      if (tempFolder !== undefined && !committed) {
        try {
          this.options.files.remove(tempFolder);
        } catch {
          // The temporary folder is cleaned up by a later prune if it cannot be removed now.
        }
      }
    }
  }

  prune(keepDays: number, now: number): number {
    let removed = 0;
    const remaining: { readonly id: string; readonly recorded: number }[] = [];
    try {
      const rootStat = this.options.files.lstat(this.options.localFolder);
      if (rootStat === undefined || rootStat.kind !== "directory") return 0;
      const names = this.options.files.list(this.options.localFolder);
      for (const name of names) {
        try {
          if (name.startsWith(TEMP_RUN_PREFIX)) {
            const tempPath = join(this.options.localFolder, name);
            const tempStat = this.options.files.lstat(tempPath);
            if (tempStat === undefined || tempStat.kind !== "directory") continue;
            if (tempStat.mtimeMs === undefined || now - tempStat.mtimeMs <= DAY_MS) continue;
            try {
              this.options.files.remove(tempPath);
            } catch {
              // One failed temporary folder does not stop the rest.
            }
            continue;
          }
          if (!flowRunIdSchema.safeParse(name).success) continue;
          const folder = join(this.options.localFolder, name);
          const stat = this.options.files.lstat(folder);
          if (stat === undefined || stat.kind !== "directory") continue;
          const loaded = this.readSource("local", name);
          if (loaded.kind === "error") continue;
          const recorded = Date.parse(loaded.run.recording.recorded);
          if (Number.isNaN(recorded)) continue;
          if (now - recorded > keepDays * DAY_MS) {
            if (this.remove(name).ok) removed += 1;
            continue;
          }
          remaining.push({ id: name, recorded });
        } catch {
          // A run that cannot be checked or read stays for the user to look at.
        }
      }
    } catch {
      return removed;
    }
    remaining.sort((a, b) => a.recorded - b.recorded || a.id.localeCompare(b.id));
    let excess = remaining.length - MAX_LOCAL_RUNS;
    for (const entry of remaining) {
      if (excess <= 0) break;
      if (this.remove(entry.id).ok) {
        removed += 1;
        excess -= 1;
      }
    }
    return removed;
  }

  private listFolder(
    root: string,
    source: FlowRunSource,
  ): FlowRunSummary[] {
    const stat = this.options.files.lstat(root);
    if (stat === undefined) return [];
    if (stat.kind !== "directory" && stat.kind !== "symlink") return [];
    let names: readonly string[];
    try {
      names = this.options.files.list(root);
    } catch {
      return [];
    }
    const runs: FlowRunSummary[] = [];
    for (const name of names) {
      if (!flowRunIdSchema.safeParse(name).success) continue;
      const folder = join(root, name);
      const folderStat = this.options.files.lstat(folder);
      // A symlinked run folder is skipped: the store never follows links out of its folder.
      if (folderStat === undefined || folderStat.kind !== "directory") continue;
      const loaded = this.readSource(source, name);
      if (loaded.kind === "error") {
        runs.push({ id: name, source, broken: true, error: loaded.error });
        continue;
      }
      const recording = loaded.run.recording;
      runs.push({
        id: name,
        source,
        broken: false,
        goal: recording.task.goal,
        flowTitle: recording.flow.title,
        state: recording.result.state,
        steps: recording.result.steps,
        took_ms: recording.result.took_ms,
        recorded: recording.recorded,
        deviceName: recording.device.name,
      });
    }
    return runs;
  }

  private findSource(id: string): { readonly kind: "ok"; readonly source: FlowRunSource } | { readonly kind: "error"; readonly error: string } {
    for (const source of ["local", "example"] as const) {
      const root = source === "local" ? this.options.localFolder : this.options.examplesFolder;
      const folder = join(root, id);
      const stat = this.options.files.lstat(folder);
      if (stat === undefined) continue;
      if (stat.kind === "symlink") {
        return { kind: "error", error: "This run points outside the flow runs folder." };
      }
      if (stat.kind === "directory") return { kind: "ok", source };
    }
    return { kind: "error", error: "This run is not there any more. Refresh the list." };
  }

  private resolveFolder(
    source: FlowRunSource,
    id: string,
  ): ({ readonly kind: "ok" } & ResolvedFolder) | { readonly kind: "error"; readonly error: string } {
    const root = source === "local" ? this.options.localFolder : this.options.examplesFolder;
    const folder = join(root, id);
    const rel = relative(root, folder);
    if (rel !== id || rel.startsWith("..") || isAbsolute(rel)) {
      return { kind: "error", error: "This run id points outside the flow runs folder." };
    }
    const rootReal = this.options.files.realPath(root);
    if (rootReal === undefined) return { kind: "error", error: "This run is not there any more. Refresh the list." };
    const folderStat = this.options.files.lstat(folder);
    if (folderStat === undefined) return { kind: "error", error: "This run is not there any more. Refresh the list." };
    if (folderStat.kind !== "directory") {
      return { kind: "error", error: "This run is not a plain folder inside the flow runs folder." };
    }
    const folderReal = this.options.files.realPath(folder);
    if (folderReal === undefined) return { kind: "error", error: "This run folder cannot be read." };
    if (!isInside(rootReal, folderReal)) {
      return { kind: "error", error: "This run points outside the flow runs folder." };
    }
    return { kind: "ok", folder, rootReal, folderReal };
  }

  private readSource(
    source: FlowRunSource,
    id: string,
  ): { readonly kind: "ok"; readonly run: SourceRun } | { readonly kind: "error"; readonly error: string } {
    const resolved = this.resolveFolder(source, id);
    if (resolved.kind === "error") return resolved;
    const runPath = join(resolved.folder, "run.json");
    if (!isInside(resolved.folder, runPath)) return { kind: "error", error: "This run id points outside the flow runs folder." };
    const stat = this.options.files.lstat(runPath);
    if (stat === undefined) return { kind: "error", error: "This run has no run.json. Restore the file or remove the run." };
    if (stat.kind !== "file") return { kind: "error", error: "This run's run.json is not a plain file." };
    if (stat.size > MAX_FLOW_RUN_JSON_BYTES) {
      return {
        kind: "error",
        error: "This run's run.json is larger than 20 MB and cannot be read. Remove the run or replace the file.",
      };
    }
    const runReal = this.options.files.realPath(runPath);
    if (runReal === undefined || !isInside(resolved.folderReal, runReal)) {
      return { kind: "error", error: "This run's run.json points outside the run folder." };
    }
    const text = this.options.files.readText(runPath);
    if (text === undefined) return { kind: "error", error: "This run's run.json could not be read. Check the file and try again." };
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { kind: "error", error: "This run's run.json is not valid JSON. Fix the file or remove the run." };
    }
    const checked = checkRecording(parsed);
    if (!checked.ok) {
      const first = checked.problems[0]?.message ?? "The run file does not match the recording format.";
      return { kind: "error", error: `This run is broken: ${first}` };
    }
    if (checked.recording.id !== id) {
      return { kind: "error", error: "This run's id does not match its folder name. Fix run.json or rename the folder." };
    }
    return {
      kind: "ok",
      run: { source, id, folder: resolved, recording: checked.recording },
    };
  }
}
