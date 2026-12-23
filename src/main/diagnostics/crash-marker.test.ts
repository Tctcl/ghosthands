import { describe, expect, it } from "vitest";
import { CrashMarker, type CrashMarkerFs } from "./crash-marker.js";

class MemoryMarkerFs implements CrashMarkerFs {
  readonly files = new Map<string, string>();
  writes = 0;
  removes = 0;

  exists(path: string): boolean {
    return this.files.has(path);
  }

  read(path: string): string {
    return this.files.get(path) ?? "";
  }

  write(path: string, text: string): void {
    this.writes += 1;
    this.files.set(path, text);
  }

  remove(path: string): void {
    this.removes += 1;
    this.files.delete(path);
  }
}

describe("CrashMarker", () => {
  it("writes the marker at start and sees no crash on the first run", () => {
    const fs = new MemoryMarkerFs();
    const marker = new CrashMarker("/data/crash.marker", fs, () => 1000);
    expect(marker.begin(true)).toBe(false);
    expect(fs.exists("/data/crash.marker")).toBe(true);
    expect(fs.read("/data/crash.marker")).toContain("startedAt");
    expect(marker.hasMarker()).toBe(true);
  });

  it("reports an unexpected close when the marker is still there at the next start", () => {
    const fs = new MemoryMarkerFs();
    fs.files.set("/data/crash.marker", '{"startedAt":"old"}');
    const marker = new CrashMarker("/data/crash.marker", fs, () => 2000);
    expect(marker.begin(true)).toBe(true);
    expect(marker.hasMarker()).toBe(true);
  });

  it("removes the marker on a clean quit and records the clean time", () => {
    const fs = new MemoryMarkerFs();
    let now = 5000;
    const marker = new CrashMarker("/data/crash.marker", fs, () => now);
    marker.begin(true);
    now = 6000;
    marker.markClean(true);
    expect(marker.hasMarker()).toBe(false);
    expect(marker.lastCleanAt()).toBe(6000);
    expect(marker.begin(true)).toBe(false);
  });

  it("lets a second app instance leave the marker untouched", () => {
    const fs = new MemoryMarkerFs();
    fs.files.set("/data/crash.marker", "primary-session");
    const marker = new CrashMarker("/data/crash.marker", fs, () => 7000);
    const writesBefore = fs.writes;
    expect(marker.begin(false)).toBe(false);
    expect(fs.read("/data/crash.marker")).toBe("primary-session");
    expect(fs.writes).toBe(writesBefore);
    marker.markClean(false);
    expect(fs.exists("/data/crash.marker")).toBe(true);
    expect(marker.lastCleanAt()).toBeUndefined();
  });

  it("never throws when the marker file cannot be read or written", () => {
    const failing: CrashMarkerFs = {
      exists: () => {
        throw new Error("denied");
      },
      read: () => {
        throw new Error("denied");
      },
      write: () => {
        throw new Error("denied");
      },
      remove: () => {
        throw new Error("denied");
      },
    };
    const marker = new CrashMarker("/data/crash.marker", failing, () => 8000);
    expect(() => marker.begin(true)).not.toThrow();
    expect(marker.begin(true)).toBe(false);
    expect(() => marker.markClean(true)).not.toThrow();
    expect(marker.lastCleanAt()).toBeUndefined();
  });
});
