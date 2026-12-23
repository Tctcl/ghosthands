import { describe, expect, it } from "vitest";
import { AppLog, APP_LOG_KEEP_OLD, APP_LOG_MAX_BYTES, formatLogMessage, type AppLogFs } from "./app-log.js";

/** The log joins paths with the PC's own separator; the tests always read them with "/". */
const slashes = (path: string): string => path.replaceAll("\\", "/");

class MemoryFs implements AppLogFs {
  readonly files = new Map<string, string>();
  readonly operations: string[] = [];

  mkdir(path: string): void {
    this.operations.push(`mkdir ${path}`);
  }

  exists(path: string): boolean {
    return this.files.has(slashes(path));
  }

  size(path: string): number {
    return new TextEncoder().encode(this.files.get(slashes(path)) ?? "").length;
  }

  append(path: string, text: string): void {
    this.operations.push(`append ${path}`);
    this.files.set(slashes(path), `${this.files.get(slashes(path)) ?? ""}${text}`);
  }

  rename(from: string, to: string): void {
    this.operations.push(`rename ${from} ${to}`);
    const data = this.files.get(slashes(from));
    if (data === undefined) return;
    this.files.delete(slashes(from));
    this.files.set(slashes(to), data);
  }

  remove(path: string): void {
    this.operations.push(`remove ${path}`);
    this.files.delete(slashes(path));
  }

  read(path: string): string {
    return this.files.get(slashes(path)) ?? "";
  }
}

function manualSchedule(): { schedule: (callback: () => void) => void; run: () => void } {
  const tasks: Array<() => void> = [];
  return {
    schedule: (callback) => {
      tasks.push(callback);
    },
    run: () => {
      for (const task of tasks.splice(0)) task();
    },
  };
}

function createLog(fs: AppLogFs, overrides: Partial<ConstructorParameters<typeof AppLog>[0]> = {}) {
  const scheduler = manualSchedule();
  const log = new AppLog({
    dir: "/logs",
    fs,
    now: () => new Date("2026-12-23T12:00:00.000Z"),
    schedule: scheduler.schedule,
    ...overrides,
  });
  return { log, scheduler };
}

describe("AppLog", () => {
  it("uses the 1 MB rotation defaults and writes one line with time, level, area and message", () => {
    expect(APP_LOG_MAX_BYTES).toBe(1024 * 1024);
    expect(APP_LOG_KEEP_OLD).toBe(2);
    const fs = new MemoryFs();
    const { log } = createLog(fs);
    log.info("adb", "Device connected: Pixel 8 (USB, device)");
    log.flush();
    const content = fs.read("/logs/app.log");
    expect(content).toBe("2026-12-23T12:00:00.000Z INFO adb Device connected: Pixel 8 (USB, device)\n");
  });

  it("buffers info and warn but flushes errors synchronously with earlier lines first", () => {
    const fs = new MemoryFs();
    const { log, scheduler } = createLog(fs);
    log.info("screen", "Screen starting");
    log.warn("updates", "Update check failed");
    expect(fs.exists("/logs/app.log")).toBe(false);
    log.error("camera", formatLogMessage([new Error("boom")]));
    const content = fs.read("/logs/app.log");
    expect(content.indexOf("INFO screen Screen starting")).toBeLessThan(content.indexOf("WARN updates Update check failed"));
    expect(content.indexOf("WARN updates Update check failed")).toBeLessThan(content.indexOf("ERROR camera Error: boom"));
    expect(content.trim().split("\n")).toHaveLength(3);
    log.info("app", "Later line");
    scheduler.run();
    expect(fs.read("/logs/app.log")).toContain("Later line");
  });

  it("flattens multi-line errors into one physical line and keeps the stack", () => {
    const fs = new MemoryFs();
    const { log } = createLog(fs);
    const error = new Error("boom");
    error.stack = "Error: boom\n    at one\n    at two";
    log.error("app", formatLogMessage([error]));
    const lines = fs.read("/logs/app.log").trimEnd().split("\n");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("at one");
    expect(lines[0]).toContain("Error: boom | at one | at two");
  });

  it("redacts every line after formatting and keeps serial labels stable across lines", () => {
    const fs = new MemoryFs();
    const { log } = createLog(fs, {
      redactContext: {
        homeDir: "C:\\Users\\alice",
        userName: "alice",
        hostName: "DESKTOP-ABC123",
      },
    });
    log.error("adb", "device R58M1234ABCD at 192.168.1.40:5555 token gh_abcdef123456 Bearer secret");
    log.error("screen", "screen R58M1234ABCD failed on C:\\Users\\alice\\AppData at host DESKTOP-ABC123");
    log.error("adb", "second device FA69H1A00234 at 10.0.0.9 mail alice@example.com");
    log.flush();
    const content = fs.read("/logs/app.log");
    expect(content).not.toContain("R58M1234ABCD");
    expect(content).not.toContain("FA69H1A00234");
    expect(content).not.toContain("192.168.1.40");
    expect(content).not.toContain("gh_abcdef123456");
    expect(content).not.toContain("Bearer secret");
    expect(content).not.toContain("alice");
    expect(content).not.toContain("DESKTOP-ABC123");
    expect(content).not.toContain("10.0.0.9");
    expect(content).toContain("phone-1");
    expect(content).toContain("phone-2");
    expect(content).toContain("<home>");
    expect(content).toContain("<token>");
    expect(content).toContain("<email>");
  });

  it("rotates at the size limit and keeps only two old files", () => {
    const fs = new MemoryFs();
    const { log } = createLog(fs, { maxBytes: 120, keepOld: 2 });
    for (let index = 1; index <= 7; index++) {
      log.error("app", `entry number ${index} xxxx`);
    }
    expect(fs.exists("/logs/app.log")).toBe(true);
    expect(fs.exists("/logs/app.log.1")).toBe(true);
    expect(fs.exists("/logs/app.log.2")).toBe(true);
    expect(fs.exists("/logs/app.log.3")).toBe(false);
    expect(fs.read("/logs/app.log.2")).toContain("entry number 3");
    expect(fs.read("/logs/app.log.1")).toContain("entry number 5");
    expect(fs.read("/logs/app.log")).toContain("entry number 7");
    expect(fs.read("/logs/app.log")).not.toContain("entry number 6");
  });

  it("keeps a bounded in-memory tail and recent errors", () => {
    const fs = new MemoryFs();
    const { log } = createLog(fs);
    log.info("app", "one");
    log.error("app", "two");
    log.warn("app", "three");
    log.error("app", "four");
    expect(log.tailLines(2).map((line) => line.split(" ").at(-1))).toEqual(["three", "four"]);
    expect(log.recentErrors(2).map((line) => line.split(" ").at(-1))).toEqual(["three", "four"]);
    // An error is written at once, together with everything before it.
    expect(log.readFile()).toContain("three");
    expect(log.readFile()).toContain("four");
  });

  it("never throws when the file system fails", () => {
    const failing: AppLogFs = {
      mkdir: () => {
        throw new Error("no disk");
      },
      exists: () => {
        throw new Error("no disk");
      },
      size: () => {
        throw new Error("no disk");
      },
      append: () => {
        throw new Error("no disk");
      },
      rename: () => {
        throw new Error("no disk");
      },
      remove: () => {
        throw new Error("no disk");
      },
      read: () => {
        throw new Error("no disk");
      },
    };
    const { log } = createLog(failing);
    expect(() => {
      log.info("app", "info");
      log.warn("app", "warn");
      log.error("app", "error");
      log.flush();
      log.readFile();
      log.tailLines(5);
      log.recentErrors(5);
    }).not.toThrow();
    expect(log.readFile()).toBe("");
  });
});
