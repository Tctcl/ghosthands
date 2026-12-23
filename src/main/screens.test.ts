import type { Duplex } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdbRunner, AdbSpawner } from "./adb.js";
import { ScreenManager, type ManagedSession, type ScreenManagerHooks, type SessionFactory } from "./screens.js";
import type { SessionDeps, SessionEvent, SessionOptions } from "./scrcpy/session.js";
import type { ScreenEvent } from "../shared/screen.js";

interface FakeSession extends ManagedSession {
  readonly serial: string;
  readonly options: SessionOptions | undefined;
  readonly emit: (event: SessionEvent) => void;
  readonly startMock: ReturnType<typeof vi.fn<() => void>>;
  readonly stopMock: ReturnType<typeof vi.fn<() => void>>;
}

function setup() {
  const events: ScreenEvent[] = [];
  const sessions: FakeSession[] = [];
  const deps: SessionDeps = {
    runAdb: vi.fn<AdbRunner>(),
    spawnAdb: vi.fn<AdbSpawner>(),
    connect: vi.fn<(port: number) => Duplex>(),
    serverPath: "x",
    serverVersion: "5.1",
  };
  const createSession: SessionFactory = (serial, onEvent, options) => {
    const startMock = vi.fn<() => void>();
    const stopMock = vi.fn<() => void>(() => {
      onEvent({ type: "status", status: "stopped" });
    });
    const session: FakeSession = {
      serial,
      options,
      emit: (event) => onEvent(event),
      startMock,
      stopMock,
      start: startMock,
      stop: stopMock,
      input: vi.fn<ManagedSession["input"]>(),
      startApp: vi.fn<ManagedSession["startApp"]>(),
      setClipboard: vi.fn<ManagedSession["setClipboard"]>(),
      wake: vi.fn<ManagedSession["wake"]>(),
      resendVideo: vi.fn<() => void>(),
      size: () => ({ width: 1080, height: 2400 }),
    };
    sessions.push(session);
    return session;
  };
  const hooks: ScreenManagerHooks = {
    emit: (event) => events.push(event),
    onDeviceClipboard: () => undefined,
  };
  const manager = new ScreenManager(deps, hooks, createSession);
  const statuses = () => events.filter((event) => event.kind === "status").map((event) => (event.kind === "status" ? event.status : ""));
  return { manager, events, sessions, statuses };
}

describe("ScreenManager reconnect watchdog", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends the video again when a window asks for a screen that already runs", () => {
    const { manager, sessions, statuses } = setup();
    manager.start("SERIAL1");
    manager.start("SERIAL1");
    expect(sessions[0]?.resendVideo).not.toHaveBeenCalled();
    sessions[0]?.emit({ type: "status", status: "running" });
    manager.start("SERIAL1");
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.stopMock).not.toHaveBeenCalled();
    expect(sessions[0]?.resendVideo).toHaveBeenCalledTimes(1);
    expect(statuses()).toEqual(["running", "running"]);
  });

  it("reconnects after 1 s, 3 s and 10 s, and stops after the third failed try", () => {
    const { manager, events, sessions, statuses } = setup();
    manager.start("SERIAL1");
    expect(sessions).toHaveLength(1);
    const first = sessions[0];
    first?.emit({ type: "status", status: "error", message: "first failure" });
    expect(statuses()).toEqual(["starting"]);
    expect(manager.isRunning("SERIAL1")).toBe(false);

    vi.advanceTimersByTime(999);
    expect(sessions).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sessions).toHaveLength(2);
    sessions[1]?.emit({ type: "status", status: "error", message: "second failure" });

    vi.advanceTimersByTime(2_999);
    expect(sessions).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sessions).toHaveLength(3);
    sessions[2]?.emit({ type: "status", status: "error", message: "third failure" });

    vi.advanceTimersByTime(9_999);
    expect(sessions).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(sessions).toHaveLength(4);
    expect(statuses()).toEqual(["starting", "starting", "starting"]);
    sessions[3]?.emit({ type: "status", status: "error", message: "last failure" });

    expect(statuses().at(-1)).toBe("error");
    expect(events.filter((event) => event.kind === "status" && event.status === "error")).toEqual([
      { serial: "SERIAL1", display: "main", kind: "status", status: "error", message: "last failure" },
    ]);
    expect(sessions).toHaveLength(4);
    vi.advanceTimersByTime(60_000);
    expect(sessions).toHaveLength(4);
  });

  it("emits starting while reconnecting and fails over to the new session", async () => {
    const { manager, sessions, statuses } = setup();
    manager.start("SERIAL1");
    const waiting = manager.waitRunning("SERIAL1", 5_000);
    sessions[0]?.emit({ type: "status", status: "running" });
    await waiting;
    expect(manager.isRunning("SERIAL1")).toBe(true);

    sessions[0]?.emit({ type: "status", status: "error", message: "stream closed" });
    expect(manager.isRunning("SERIAL1")).toBe(false);
    expect(statuses().at(-1)).toBe("starting");
    vi.advanceTimersByTime(1_000);
    expect(sessions).toHaveLength(2);
    sessions[1]?.emit({ type: "status", status: "starting" });
    sessions[1]?.emit({ type: "status", status: "running" });
    expect(manager.isRunning("SERIAL1")).toBe(true);
    expect(manager.size("SERIAL1")).toEqual({ width: 1080, height: 2400 });
  });

  it("resolves waiters after a reconnect and rejects them when retries are exhausted", async () => {
    const { manager, sessions } = setup();
    manager.start("SERIAL1");
    const waiting = manager.waitRunning("SERIAL1", 60_000);
    sessions[0]?.emit({ type: "status", status: "error", message: "gone" });
    vi.advanceTimersByTime(1_000);
    sessions[1]?.emit({ type: "status", status: "running" });
    await expect(waiting).resolves.toBeUndefined();

    const failing = setup();
    failing.manager.start("SERIAL1");
    const rejected = failing.manager.waitRunning("SERIAL1", 60_000);
    for (let attempt = 0; attempt < 4; attempt++) {
      failing.sessions[attempt]?.emit({ type: "status", status: "error", message: "still gone" });
      if (attempt < 3) vi.advanceTimersByTime([1_000, 3_000, 10_000][attempt] ?? 0);
    }
    await expect(rejected).rejects.toThrow("still gone");
  });

  it("does not reconnect after a user stop", () => {
    const { manager, sessions, statuses } = setup();
    manager.start("SERIAL1");
    manager.stop("SERIAL1");
    expect(sessions[0]?.stopMock).toHaveBeenCalledTimes(1);
    expect(statuses().at(-1)).toBe("stopped");
    vi.advanceTimersByTime(60_000);
    expect(sessions).toHaveLength(1);
  });

  it("cancels a pending reconnect when the user stops during the wait", () => {
    const { manager, sessions, statuses } = setup();
    manager.start("SERIAL1");
    sessions[0]?.emit({ type: "status", status: "error", message: "gone" });
    manager.stop("SERIAL1");
    expect(statuses().at(-1)).toBe("stopped");
    vi.advanceTimersByTime(60_000);
    expect(sessions).toHaveLength(1);
  });

  it("starts over with the first delay after a reconnect succeeds", () => {
    const { manager, sessions } = setup();
    manager.start("SERIAL1");
    sessions[0]?.emit({ type: "status", status: "error", message: "first" });
    vi.advanceTimersByTime(1_000);
    sessions[1]?.emit({ type: "status", status: "running" });
    sessions[1]?.emit({ type: "status", status: "error", message: "second" });
    vi.advanceTimersByTime(999);
    expect(sessions).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sessions).toHaveLength(3);
  });
});

describe("ScreenManager device+display sessions", () => {
  it("keeps main and room sessions apart on one device and routes calls by display", () => {
    const { manager, sessions, events } = setup();
    manager.start("SERIAL1");
    manager.start("SERIAL1", "room-1", {
      app: "com.example.app",
      virtualDisplay: { width: 1080, height: 1920, dpi: 320 },
    });
    manager.start("SERIAL1", "room-2");
    manager.start("SERIAL2", "room-1");
    expect(sessions).toHaveLength(4);
    expect(sessions.map((session) => [session.serial, session.options?.display])).toEqual([
      ["SERIAL1", "main"],
      ["SERIAL1", "room-1"],
      ["SERIAL1", "room-2"],
      ["SERIAL2", "room-1"],
    ]);
    expect(sessions[1]?.options?.app).toBe("com.example.app");
    expect(sessions[1]?.options?.virtualDisplay).toEqual({ width: 1080, height: 1920, dpi: 320 });
    expect(sessions[0]?.options?.app).toBeUndefined();

    const room = sessions[1];
    room?.emit({ type: "status", status: "running" });
    expect(manager.isRunning("SERIAL1")).toBe(false);
    expect(manager.isRunning("SERIAL1", "room-1")).toBe(true);
    expect(manager.size("SERIAL1", "room-1")).toEqual({ width: 1080, height: 2400 });
    expect(events.some((event) => event.kind === "status" && event.display === "room-1")).toBe(true);

    manager.input("SERIAL1", { kind: "key", keycode: 4, ctrl: false }, "room-1");
    manager.startApp("SERIAL1", "com.example.app", "room-1");
    manager.paste("SERIAL1", "hello", "room-1");
    expect(room?.input).toHaveBeenCalledTimes(1);
    expect(room?.startApp).toHaveBeenCalledWith("com.example.app");
    expect(room?.setClipboard).toHaveBeenCalledWith("hello", true);
    expect(sessions[0]?.input).not.toHaveBeenCalled();

    manager.stop("SERIAL1", "room-1");
    expect(room?.stop).toHaveBeenCalledTimes(1);
    expect(sessions[0]?.stop).not.toHaveBeenCalled();
    expect(sessions[2]?.stop).not.toHaveBeenCalled();
    expect(manager.isRunning("SERIAL1", "room-2")).toBe(false);
    manager.start("SERIAL1", "room-2");
    expect(sessions[2]?.stop).not.toHaveBeenCalled();
  });

  it("keeps the phone screen off option and physical display id apart per display", () => {
    const { manager, sessions } = setup();
    manager.start("SERIAL1", "main", { keepScreenOff: true });
    manager.start("SERIAL1", "display-2");
    expect(sessions).toHaveLength(2);
    expect(sessions[0]?.options?.keepScreenOff).toBe(true);
    expect(sessions[0]?.options?.androidDisplayId).toBeUndefined();
    expect(sessions[1]?.options?.androidDisplayId).toBe(2);
    expect(manager.isKeepingScreenOff("SERIAL1")).toBe(true);
    expect(manager.isKeepingScreenOff("SERIAL1", "display-2")).toBe(false);
    expect(manager.active("SERIAL1").map((screen) => [screen.display, screen.keepScreenOff, screen.androidDisplayId])).toEqual([
      ["main", true, undefined],
      ["display-2", undefined, 2],
    ]);

    // Asking for the same screen with keep_screen_off restarts it with the flag; asking again does not.
    manager.start("SERIAL1", "display-2", { keepScreenOff: true });
    expect(sessions).toHaveLength(3);
    expect(sessions[2]?.options?.keepScreenOff).toBe(true);
    expect(sessions[1]?.stop).toHaveBeenCalledTimes(1);
    manager.start("SERIAL1", "display-2", { keepScreenOff: true });
    expect(sessions).toHaveLength(3);
  });

  it("asks scrcpy for lower max_size and max_fps on grid quality and restores full quality per display", () => {
    const { manager, sessions } = setup();
    manager.start("SERIAL1");
    manager.start("SERIAL1", "room-1");
    sessions[0]?.emit({ type: "status", status: "running" });
    sessions[1]?.emit({ type: "status", status: "running" });
    expect(sessions[0]?.options?.video).toEqual({ maxSize: 1920, maxFps: 60, bitRate: 8_000_000 });

    manager.setQuality("SERIAL1", "room-1", "grid");
    expect(sessions).toHaveLength(3);
    const roomGrid = sessions[2];
    expect(roomGrid?.options?.display).toBe("room-1");
    expect(roomGrid?.options?.video?.maxSize).toBeLessThan(1920);
    expect(roomGrid?.options?.video?.maxFps).toBeLessThan(60);
    expect(sessions[0]?.stop).not.toHaveBeenCalled();
    expect(sessions[1]?.stop).toHaveBeenCalledTimes(1);

    manager.setQuality("SERIAL1", "room-1", "grid");
    expect(sessions).toHaveLength(3);

    manager.setQuality("SERIAL1", "room-1", "full");
    expect(sessions).toHaveLength(4);
    expect(sessions[3]?.options?.video).toEqual({ maxSize: 1920, maxFps: 60, bitRate: 8_000_000 });
  });

  it("watches and reconnects one display without touching another session", () => {
    vi.useFakeTimers();
    try {
      const { manager, sessions } = setup();
      manager.start("SERIAL1");
      manager.start("SERIAL1", "room-1");
      sessions[0]?.emit({ type: "status", status: "running" });
      sessions[1]?.emit({ type: "status", status: "running" });

      sessions[1]?.emit({ type: "status", status: "error", message: "room dropped" });
      expect(manager.isRunning("SERIAL1", "room-1")).toBe(false);
      expect(manager.isRunning("SERIAL1")).toBe(true);
      vi.advanceTimersByTime(1_000);
      expect(sessions).toHaveLength(3);
      expect(sessions[2]?.options?.display).toBe("room-1");
      sessions[2]?.emit({ type: "status", status: "starting" });
      sessions[2]?.emit({ type: "status", status: "running" });
      expect(manager.isRunning("SERIAL1", "room-1")).toBe(true);
      expect(sessions[0]?.stop).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
