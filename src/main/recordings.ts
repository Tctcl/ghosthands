import { join } from "node:path";
import type { RecordingLayer, RecordingStart } from "../shared/recordings.js";

export interface RecordingFiles {
  exists(path: string): boolean;
  createFolder(path: string): void;
  create(path: string): void;
  append(path: string, data: Uint8Array): Promise<void>;
}

interface Recording {
  readonly folder: string;
  readonly paths: ReadonlyMap<RecordingLayer, string>;
  last: Promise<void>;
}

/** A name that works as a folder on Windows, macOS and Linux. */
function folderName(name: string, now: Date): string {
  const two = (value: number): string => String(value).padStart(2, "0");
  const time = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`;
  const safe = name
    .replace(/[^\p{L}\p{N} _-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return safe === "" ? time : `${time} ${safe}`;
}

/** Writes what the window records, piece by piece, so a long video never has to fit in memory. */
export class Recordings {
  private readonly open = new Map<string, Recording>();
  private nextId = 1;
  private newest: string | undefined;

  constructor(
    private readonly baseFolder: string,
    private readonly files: RecordingFiles,
    private readonly now: () => Date = () => new Date(),
  ) {}

  start(request: RecordingStart): string {
    const wanted = join(this.baseFolder, folderName(request.name, this.now()));
    let folder = wanted;
    for (let copy = 2; this.files.exists(folder); copy++) folder = `${wanted} (${copy})`;
    this.files.createFolder(folder);
    const paths = new Map<RecordingLayer, string>();
    for (const { layer, extension } of request.files) {
      const path = join(folder, `${layer}.${extension}`);
      this.files.create(path);
      paths.set(layer, path);
    }
    const id = `rec-${this.nextId++}`;
    this.open.set(id, { folder, paths, last: Promise.resolve() });
    this.newest = folder;
    return id;
  }

  append(id: string, layer: RecordingLayer, data: Uint8Array): Promise<void> {
    const recording = this.open.get(id);
    const path = recording?.paths.get(layer);
    if (recording === undefined || path === undefined) return Promise.reject(new Error("This recording is not running any more."));
    // One after the other, so the pieces of a file never change places.
    const next = recording.last.then(() => this.files.append(path, data));
    recording.last = next.catch(() => undefined);
    return next;
  }

  async stop(id: string): Promise<void> {
    const recording = this.open.get(id);
    if (recording === undefined) return;
    await recording.last;
    this.open.delete(id);
  }

  /** The folder of the last recording, to show it to the user. */
  newestFolder(): string | undefined {
    return this.newest;
  }
}
