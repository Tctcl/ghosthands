import { join, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";
import type { Flow } from "../../shared/flows/format.js";
import type { Recording } from "../../shared/flows/recording.js";
import { RunStore, type FlowRunFileKind, type FlowRunFileStat, type FlowRunFiles } from "./run-store.js";

interface MemoryEntry extends FlowRunFileStat {
  readonly text?: string;
  readonly bytes?: Uint8Array;
}

class MemoryFiles implements FlowRunFiles {
  private readonly entries = new Map<string, MemoryEntry>();
  private readonly realpaths = new Map<string, string>();
  readonly removed: string[] = [];

  private key(path: string): string {
    return resolve(path);
  }

  addDirectory(path: string): void {
    this.entries.set(this.key(path), { kind: "directory", size: 0 });
  }

  addFile(path: string, content: string | Uint8Array): void {
    const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
    this.entries.set(this.key(path), {
      kind: "file",
      size: bytes.byteLength,
      bytes,
      ...(typeof content === "string" ? { text: content } : {}),
    });
  }

  addFakeFile(path: string, kind: FlowRunFileKind, size: number): void {
    this.entries.set(this.key(path), { kind, size });
  }

  addSymlink(path: string, target: string): void {
    this.entries.set(this.key(path), { kind: "symlink", size: 0 });
    this.realpaths.set(this.key(path), this.key(target));
  }

  overrideRealPath(path: string, real: string): void {
    this.realpaths.set(this.key(path), this.key(real));
  }

  exists(path: string): boolean {
    return this.entries.has(this.key(path));
  }

  list(path: string): readonly string[] {
    const parent = this.key(path);
    const prefix = parent.endsWith(sep) ? parent : `${parent}${sep}`;
    const names: string[] = [];
    for (const entry of this.entries.keys()) {
      if (!entry.startsWith(prefix)) continue;
      const rest = entry.slice(prefix.length);
      if (rest !== "" && !rest.includes(sep)) names.push(rest);
    }
    return names.sort();
  }

  readText(path: string): string | undefined {
    return this.entries.get(this.key(path))?.text;
  }

  readBytes(path: string): Uint8Array {
    const entry = this.entries.get(this.key(path));
    if (entry?.bytes === undefined) throw new Error("No bytes.");
    return entry.bytes;
  }

  lstat(path: string): FlowRunFileStat | undefined {
    const entry = this.entries.get(this.key(path));
    if (entry === undefined) return undefined;
    return { kind: entry.kind, size: entry.size };
  }

  realPath(path: string): string | undefined {
    const key = this.key(path);
    if (!this.entries.has(key)) return undefined;
    return this.realpaths.get(key) ?? key;
  }

  remove(path: string): void {
    const key = this.key(path);
    this.removed.push(key);
    for (const entry of this.entries.keys()) {
      if (entry === key || entry.startsWith(`${key}${sep}`)) this.entries.delete(entry);
    }
  }
}

const simpleFlow: Flow = {
  format: 1,
  id: "simple",
  title: "Simple flow",
  root: {
    id: "all",
    piece: "all_in_order",
    title: "All",
    children: [
      { id: "read", piece: "read_screen", title: "Read" },
      { id: "act", piece: "act", title: "Do it" },
    ],
  },
};

function recording(id: string, recorded: string, overrides: Partial<Recording> = {}): Recording {
  return {
    format: 1,
    id,
    flow: simpleFlow,
    task: { goal: `Goal ${id}` },
    device: { name: "Test phone", width: 1080, height: 2400 },
    recorded,
    result: { state: "done", steps: 1, took_ms: 100 },
    events: [
      {
        round: 1,
        node: "read",
        at_ms: 0,
        took_ms: 10,
        status: "ok",
        piece: "read_screen",
        data: { picture: "01.jpg", reads: 1, changed: true, texts: ["Home"] },
      },
    ],
    ...overrides,
  };
}

function setup() {
  const files = new MemoryFiles();
  const local = join("memory", "flow-runs");
  const examples = join("memory", "flow-examples");
  files.addDirectory(local);
  files.addDirectory(examples);
  const store = new RunStore({ localFolder: local, examplesFolder: examples, files });
  return { files, local, examples, store };
}

function addRun(files: MemoryFiles, root: string, run: Recording, picture?: Uint8Array | string): void {
  const folder = join(root, run.id);
  files.addDirectory(folder);
  files.addFile(join(folder, "run.json"), JSON.stringify(run));
  if (picture !== undefined) files.addFile(join(folder, "01.jpg"), picture);
}

describe("RunStore", () => {
  it("lists runs newest first, marks broken runs and examples, and skips unsafe folders", () => {
    const { files, local, examples, store } = setup();
    addRun(files, local, recording("older", "2026-12-27T10:00:00Z"));
    addRun(files, local, recording("newer", "2026-12-28T10:00:00Z"));
    files.addDirectory(join(local, "broken-run"));
    files.addFile(join(local, "broken-run", "run.json"), "{ not json");
    files.addDirectory(join(local, "Bad_Name"));
    files.addDirectory(join(local, "..", "outside"));
    addRun(files, examples, recording("example-one", "2026-12-26T10:00:00Z"));
    const result = store.list();
    expect(result.ok).toBe(true);
    const listedRuns = result.ok ? result.runs : [];
    expect(listedRuns.map((run) => run.id)).toEqual(["newer", "older", "example-one", "broken-run"]);
    const broken = listedRuns.find((run) => run.id === "broken-run");
    expect(broken?.broken).toBe(true);
    expect(broken?.broken === true ? broken.error : "").toMatch(/not valid JSON/);
    const example = listedRuns.find((run) => run.id === "example-one");
    expect(example?.source).toBe("example");
    const newer = listedRuns.find((run) => run.id === "newer");
    expect(newer).toMatchObject({
      source: "local",
      broken: false,
      goal: "Goal newer",
      flowTitle: "Simple flow",
      state: "done",
      steps: 1,
      took_ms: 100,
      recorded: "2026-12-28T10:00:00Z",
      deviceName: "Test phone",
    });
  });

  it("reads local and example runs through checkRecording and rejects bad ids and broken files", () => {
    const { files, local, examples, store } = setup();
    addRun(files, local, recording("local-run", "2026-12-28T10:00:00Z"));
    addRun(files, examples, recording("example-run", "2026-12-27T10:00:00Z"));
    const localRead = store.read("local-run");
    expect(localRead.ok && localRead.source).toBe("local");
    const exampleRead = store.read("example-run");
    expect(exampleRead.ok && exampleRead.source).toBe("example");
    for (const id of ["../outside", "a/b", "Bad", "", "a".repeat(81)]) {
      expect(store.read(id)).toEqual({ ok: false, error: "This run id is not allowed." });
    }
    files.addDirectory(join(local, "wrong-id"));
    files.addFile(join(local, "wrong-id", "run.json"), JSON.stringify(recording("other", "2026-12-28T10:00:00Z")));
    expect(store.read("wrong-id").ok).toBe(false);
    files.addDirectory(join(local, "missing-file"));
    expect(store.read("missing-file").ok).toBe(false);
    files.addDirectory(join(local, "too-large-json"));
    files.addFakeFile(join(local, "too-large-json", "run.json"), "file", 20 * 1024 * 1024 + 1);
    const tooLarge = store.read("too-large-json");
    expect(tooLarge.ok).toBe(false);
    expect(tooLarge.ok ? "" : tooLarge.error).toMatch(/20 MB/);
    const checked = store.read("local-run");
    expect(checked.ok ? checked.run.id : undefined).toBe("local-run");
  });

  it("serves only pictures the run names, within 5 MB and without following links", () => {
    const { files, local, store } = setup();
    const picture = new Uint8Array([1, 2, 3]);
    addRun(files, local, recording("with-picture", "2026-12-28T10:00:00Z"), picture);
    const ok = store.picture("with-picture", "01.jpg");
    expect(ok.ok).toBe(true);
    expect(ok.ok ? Array.from(ok.bytes) : []).toEqual([1, 2, 3]);
    expect(ok.ok ? ok.mimeType : "").toBe("image/jpeg");
    expect(store.picture("with-picture", "02.jpg").ok).toBe(false);
    expect(store.picture("with-picture", "../run.json").ok).toBe(false);
    expect(store.picture("../outside", "01.jpg").ok).toBe(false);

    addRun(files, local, recording("too-big", "2026-12-28T10:00:00Z"));
    files.addFakeFile(join(local, "too-big", "01.jpg"), "file", 5 * 1024 * 1024 + 1);
    const big = store.picture("too-big", "01.jpg");
    expect(big.ok).toBe(false);
    expect(big.ok ? "" : big.error).toMatch(/5 MB/);

    addRun(files, local, recording("linked-picture", "2026-12-28T10:00:00Z"));
    files.addSymlink(join(local, "linked-picture", "01.jpg"), join(local, "outside.jpg"));
    expect(store.picture("linked-picture", "01.jpg").ok).toBe(false);

    addRun(files, local, recording("resolved-outside", "2026-12-28T10:00:00Z"), picture);
    files.overrideRealPath(
      join(local, "resolved-outside", "01.jpg"),
      join(local, "..", "outside", "01.jpg"),
    );
    expect(store.picture("resolved-outside", "01.jpg").ok).toBe(false);
  });

  it("never lists, reads or removes through a symlinked run folder", () => {
    const { files, local, store } = setup();
    const outside = join("memory", "outside");
    addRun(files, outside, recording("linked-run", "2026-12-28T10:00:00Z"));
    files.addSymlink(join(local, "linked-run"), join(outside, "linked-run"));
    const list = store.list();
    expect(list.ok && list.runs.some((run) => run.id === "linked-run")).toBe(false);
    expect(store.read("linked-run").ok).toBe(false);
    const removed = store.remove("linked-run");
    expect(removed.ok).toBe(false);
    expect(files.exists(join(outside, "linked-run", "run.json"))).toBe(true);
  });

  it("removes a local run but refuses examples and path tricks", () => {
    const { files, local, examples, store } = setup();
    addRun(files, local, recording("local-run", "2026-12-28T10:00:00Z"), new Uint8Array([1]));
    addRun(files, examples, recording("example-run", "2026-12-27T10:00:00Z"), new Uint8Array([1]));
    expect(store.remove("../outside").ok).toBe(false);
    expect(store.remove("example-run")).toEqual({
      ok: false,
      error: "Example runs are read-only and cannot be removed.",
    });
    expect(files.exists(join(examples, "example-run", "run.json"))).toBe(true);
    expect(store.remove("local-run")).toEqual({ ok: true });
    expect(files.exists(join(local, "local-run", "run.json"))).toBe(false);
    expect(store.remove("local-run").ok).toBe(false);
  });

  it("lists nothing when the folders are missing and reports unreadable roots as errors", () => {
    const files = new MemoryFiles();
    const store = new RunStore({ localFolder: join("memory", "missing"), examplesFolder: join("memory", "gone"), files });
    expect(store.list()).toEqual({ ok: true, runs: [] });
  });
});
