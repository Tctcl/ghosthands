import { existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

/** File system operations the crash marker needs, injectable for tests. */
export interface CrashMarkerFs {
  exists(path: string): boolean;
  read(path: string): string;
  write(path: string, text: string): void;
  remove(path: string): void;
}

const nodeCrashMarkerFs: CrashMarkerFs = {
  exists: (path) => existsSync(path),
  read: (path) => readFileSync(path, "utf8"),
  write: (path, text) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, "utf8");
  },
  remove: (path) => {
    rmSync(path, { force: true });
  },
};

/**
 * A small marker written at start and removed on a clean quit. If it is still
 * there at the next start, the last session ended unexpectedly. A second app
 * instance (single-instance lock not held) must not touch it.
 */
export class CrashMarker {
  /** Timestamp of the last clean quit, used to count crash dumps from this run. */
  readonly lastCleanPath: string;

  constructor(
    readonly markerPath: string,
    private readonly fs: CrashMarkerFs = nodeCrashMarkerFs,
    private readonly now: () => number = Date.now,
  ) {
    this.lastCleanPath = `${markerPath}.last-clean`;
  }

  /** Marks this run as active and returns whether the previous run left the marker behind. */
  begin(isPrimaryInstance: boolean = true): boolean {
    if (!isPrimaryInstance) return false;
    const crashedLastTime = this.safeExists(this.markerPath);
    this.safeWrite(this.markerPath, JSON.stringify({ startedAt: new Date(this.now()).toISOString() }));
    return crashedLastTime;
  }

  /** Removes the marker after a clean quit and remembers when it happened. */
  markClean(isPrimaryInstance: boolean = true): void {
    if (!isPrimaryInstance) return;
    this.safeRemove(this.markerPath);
    try {
      this.safeWrite(this.lastCleanPath, String(this.now()));
    } catch {
      // The clean timestamp is only a report hint.
    }
  }

  /** True while this run has an active crash marker. */
  hasMarker(): boolean {
    return this.safeExists(this.markerPath);
  }

  /** When the last clean quit happened, if it was recorded. */
  lastCleanAt(): number | undefined {
    try {
      if (!this.fs.exists(this.lastCleanPath)) return undefined;
      const value = Number.parseInt(this.fs.read(this.lastCleanPath).trim(), 10);
      return Number.isFinite(value) ? value : undefined;
    } catch {
      return undefined;
    }
  }

  private safeExists(path: string): boolean {
    try {
      return this.fs.exists(path);
    } catch {
      return false;
    }
  }

  private safeWrite(path: string, text: string): void {
    try {
      this.fs.write(path, text);
    } catch {
      // A marker failure must never stop the app or logging.
    }
  }

  private safeRemove(path: string): void {
    try {
      this.fs.remove(path);
    } catch {
      // Ignore removal failures; the next start may show the notice once more.
    }
  }
}
