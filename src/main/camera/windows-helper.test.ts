import { Duplex } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { SpawnedProcess } from "./process.js";
import {
  DIRECTSHOW_FILTER_CLSID,
  HELPER_DLL,
  HELPER_EXECUTABLE,
  MF_SOURCE_CLSID,
  WindowsHelperCameraBackend,
  clsidForKind,
  helperDllPath,
  resolveWindowsCameraHelperPath,
  type WindowsCameraHelperKind,
  type WindowsHelperCameraEnvironment,
} from "./windows-helper.js";

class FakeChild implements SpawnedProcess {
  readonly stdin: Duplex;
  readonly stdout: Duplex;
  readonly stderr = null;
  readonly written: Buffer[] = [];
  readonly kill = vi.fn<() => boolean>(() => true);
  private readonly exitListeners: ((code: number | null) => void)[] = [];
  private readonly errorListeners: ((error: Error) => void)[] = [];

  constructor(onWritten?: (text: string, child: FakeChild) => void) {
    const written = this.written;
    this.stdin = new Duplex({
      read() {},
      write: (chunk: Buffer, _encoding, callback) => {
        written.push(chunk);
        onWritten?.(chunk.toString("utf8"), this);
        callback();
      },
    });
    this.stdout = new Duplex({
      read() {},
      write(_chunk, _encoding, callback) {
        callback();
      },
    });
  }

  once(event: "exit", listener: (code: number | null) => void): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
  once(event: "exit" | "error", listener: ((code: number | null) => void) | ((error: Error) => void)): unknown {
    if (event === "exit") this.exitListeners.push(listener as (code: number | null) => void);
    else this.errorListeners.push(listener as (error: Error) => void);
    return this;
  }

  reply(message: Record<string, unknown>): void {
    this.stdout.push(Buffer.from(`${JSON.stringify(message)}\n`));
  }

  emitExit(code: number | null): void {
    for (const listener of this.exitListeners) listener(code);
  }

  emitError(error: Error): void {
    for (const listener of this.errorListeners) listener(error);
  }
}

function helperChild(): (text: string, child: FakeChild) => void {
  return (text, child) => {
    if (text.includes('"type":"start"')) queueMicrotask(() => child.reply({ type: "started" }));
    if (text.includes('"type":"stop"')) queueMicrotask(() => child.reply({ type: "stopped" }));
  };
}

function env(
  options: {
    kind?: WindowsCameraHelperKind;
    helperPath?: string | undefined;
    exists?: (path: string) => boolean;
    registered?: boolean;
    spawn?: WindowsHelperCameraEnvironment["spawn"];
  } = {},
): WindowsHelperCameraEnvironment {
  return {
    kind: options.kind ?? "mf",
    helperPath: "helperPath" in options ? options.helperPath : "C:\\app\\camera-helper\\ghosthands-camera-helper.exe",
    exists: options.exists ?? (() => true),
    spawn: options.spawn ?? vi.fn<WindowsHelperCameraEnvironment["spawn"]>(() => new FakeChild()),
    isRegistered: async () => options.registered ?? true,
  };
}

describe("Windows camera helper paths", () => {
  it("resolves the packaged resources path and the Cargo release path in development", () => {
    expect(
      resolveWindowsCameraHelperPath({
        packaged: true,
        resourcesPath: "C:\\Program Files\\Ghosthands\\resources",
        appPath: "C:\\Program Files\\Ghosthands\\resources\\app.asar",
      }),
    ).toBe(`C:\\Program Files\\Ghosthands\\resources\\camera-helper\\${HELPER_EXECUTABLE}`);
    expect(
      resolveWindowsCameraHelperPath({
        packaged: false,
        resourcesPath: "ignored",
        appPath: "C:\\repo\\ghosthands",
      }),
    ).toBe(`C:\\repo\\ghosthands\\native\\camera-helper\\target\\release\\${HELPER_EXECUTABLE}`);
  });

  it("finds the DLL next to the helper and maps backend kinds to CLSIDs", () => {
    const helper = "C:\\tools\\ghosthands-camera-helper.exe";
    expect(helperDllPath(helper)).toBe(`C:\\tools\\${HELPER_DLL}`);
    expect(clsidForKind("mf")).toBe(MF_SOURCE_CLSID);
    expect(clsidForKind("directshow")).toBe(DIRECTSHOW_FILTER_CLSID);
    expect(MF_SOURCE_CLSID).not.toBe(DIRECTSHOW_FILTER_CLSID);
  });
});

describe("WindowsHelperCameraBackend availability", () => {
  it("reports a missing helper executable with an action", async () => {
    const backend = new WindowsHelperCameraBackend(
      env({ exists: (path) => path !== "C:\\app\\camera-helper\\ghosthands-camera-helper.exe" }),
    );
    const state = await backend.available();
    expect(state.available).toBe(false);
    expect(state.backend).toBe("mf");
    expect(state.reason).toMatch(/cargo build --release/);
    expect(state.guideUrl).toContain("camera-and-audio");
  });

  it("reports a missing helper DLL", async () => {
    const missing = `C:\\app\\camera-helper\\${HELPER_DLL}`;
    const backend = new WindowsHelperCameraBackend(env({ exists: (path) => path !== missing }));
    const state = await backend.available();
    expect(state.available).toBe(false);
    expect(state.reason).toMatch(/helper DLL/);
  });

  it("reports an unregistered camera for both backends", async () => {
    const mf = await new WindowsHelperCameraBackend(env({ registered: false })).available();
    expect(mf.available).toBe(false);
    expect(mf.reason).toMatch(/ghosthands-camera-helper register/);

    const directshow = await new WindowsHelperCameraBackend(
      env({ kind: "directshow", registered: false }),
    ).available();
    expect(directshow.available).toBe(false);
    expect(directshow.reason).toMatch(/Windows Camera app/);
  });

  it("reports the helper path as missing when not configured", async () => {
    const state = await new WindowsHelperCameraBackend(env({ helperPath: undefined })).available();
    expect(state.available).toBe(false);
    expect(state.reason).toMatch(/not configured/);
  });

  it("is available when the helper, DLL and registration are present", async () => {
    for (const kind of ["mf", "directshow"] as const) {
      const backend = new WindowsHelperCameraBackend(env({ kind }));
      expect(await backend.available()).toEqual({ available: true, backend: kind });
    }
  });
});

describe("WindowsHelperCameraBackend start and frames", () => {
  it("spawns the helper with --backend and speaks the control protocol", async () => {
    const calls: { command: string; args: readonly string[] }[] = [];
    let child: FakeChild | undefined;
    const spawn = vi.fn<WindowsHelperCameraEnvironment["spawn"]>((command, args) => {
      calls.push({ command, args });
      child = new FakeChild(helperChild());
      return child;
    });
    const backend = new WindowsHelperCameraBackend(env({ spawn }));
    const format = { width: 4, height: 2, fps: 30, pixelFormat: "nv12" as const };
    await backend.start(format);
    expect(calls).toEqual([
      { command: "C:\\app\\camera-helper\\ghosthands-camera-helper.exe", args: ["--backend", "mf"] },
    ]);
    expect(child?.written[0]?.toString("utf8")).toBe(
      '{"type":"start","width":4,"height":2,"fps":30,"pixelFormat":"nv12"}\n',
    );
    expect(backend.currentFormat()).toEqual(format);
    expect(backend.kind).toBe("mf");

    const frame = new Uint8Array(12).fill(3);
    backend.pushFrame({ data: frame });
    expect([...(child?.written[1] ?? [])]).toEqual([0, 0, 0, 12, ...frame]);

    expect(() => backend.pushFrame({ data: frame, format: "h264" })).toThrow(/expects nv12/);

    await backend.stop();
    expect(child?.written[2]?.toString("utf8")).toBe('{"type":"stop"}\n');
    expect(child?.kill).toHaveBeenCalled();
    expect(backend.currentFormat()).toBeUndefined();
    expect(() => backend.pushFrame({ data: frame })).toThrow(/Start the Windows virtual camera/);
  });

  it("passes the phone's virtual camera name to the helper", async () => {
    const calls: { command: string; args: readonly string[] }[] = [];
    const spawn = vi.fn<WindowsHelperCameraEnvironment["spawn"]>((command, args) => {
      calls.push({ command, args });
      return new FakeChild(helperChild());
    });
    const backend = new WindowsHelperCameraBackend(env({ spawn }));
    await backend.start({
      width: 4,
      height: 2,
      fps: 30,
      pixelFormat: "nv12",
      name: "Ghosthands Camera (Pixel 7 Pro)",
    });
    expect(calls).toEqual([
      {
        command: "C:\\app\\camera-helper\\ghosthands-camera-helper.exe",
        args: ["--backend", "mf", "--name", "Ghosthands Camera (Pixel 7 Pro)"],
      },
    ]);
    await backend.stop();
  });

  it("uses the directshow backend argument", async () => {
    const spawn = vi.fn<WindowsHelperCameraEnvironment["spawn"]>(() => new FakeChild(helperChild()));
    const backend = new WindowsHelperCameraBackend(env({ kind: "directshow", spawn }));
    await backend.start({ width: 4, height: 2, fps: 15, pixelFormat: "nv12" });
    expect(spawn).toHaveBeenCalledWith(expect.any(String), ["--backend", "directshow"]);
    await backend.stop();
  });

  it("rejects a start error from the helper and kills it", async () => {
    let child: FakeChild | undefined;
    const spawn = vi.fn<WindowsHelperCameraEnvironment["spawn"]>(() => {
      child = new FakeChild((text, process) => {
        if (text.includes('"type":"start"')) queueMicrotask(() => process.reply({ type: "error", message: "camera busy" }));
      });
      return child;
    });
    const backend = new WindowsHelperCameraBackend(env({ spawn }));
    await expect(backend.start({ width: 4, height: 2, fps: 30 })).rejects.toThrow("camera busy");
    expect(child?.kill).toHaveBeenCalled();
    expect(backend.currentFormat()).toBeUndefined();
  });

  it("refuses h264 and unavailable starts without spawning", async () => {
    const spawn = vi.fn<WindowsHelperCameraEnvironment["spawn"]>(() => new FakeChild());
    const backend = new WindowsHelperCameraBackend(env({ spawn }));
    await expect(backend.start({ width: 4, height: 2, fps: 30, pixelFormat: "h264" })).rejects.toThrow(/expects nv12/);
    expect(spawn).not.toHaveBeenCalled();

    const unavailable = new WindowsHelperCameraBackend(env({ exists: () => false, spawn }));
    await expect(unavailable.start({ width: 4, height: 2, fps: 30 })).rejects.toThrow(/was not found/);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("clears the running helper when the child exits", async () => {
    let child: FakeChild | undefined;
    const logs: string[] = [];
    const backend = new WindowsHelperCameraBackend({
      ...env({
        spawn: () => {
          child = new FakeChild(helperChild());
          return child;
        },
      }),
      log: (line) => logs.push(line),
    });
    await backend.start({ width: 4, height: 2, fps: 30 });
    child?.emitExit(2);
    expect(backend.currentFormat()).toBeUndefined();
    expect(() => backend.pushFrame({ data: new Uint8Array(12) })).toThrow(/Start the Windows virtual camera/);
    expect(logs.some((line) => line.includes("stopped with code 2"))).toBe(true);
  });
});
