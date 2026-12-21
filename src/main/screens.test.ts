import type { Duplex } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdbRunner, AdbSpawner } from "./adb.js";
import { ScreenManager, type ManagedSession, type ScreenManagerHooks, type SessionFactory } from "./screens.js";
import type { SessionDeps, SessionEvent } from "./scrcpy/session.js";
import type { ScreenEvent } from "../shared/screen.js";

interface FakeSession extends ManagedSession {
  readonly serial: string;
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
  const createSession: SessionFactory = (serial, onEvent) => {
    const startMock = vi.fn<() => void>();
    const stopMock = vi.fn<() => void>(() => {
      onEvent({ type: "status", status: "stopped" });
    });
    const session: FakeSession = {
      serial,
      emit: (event) => onEvent(event),
      startMock,
      stopMock,
      start: startMock,
      stop: stopMock,
      input: vi.fn<ManagedSession["input"]>(),
      startApp: vi.fn<ManagedSession["startApp"]>(),
      setClipboard: vi.fn<ManagedSession["setClipboard"]>(),
      wake: vi.fn<ManagedSession["wake"]>(),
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
      { serial: "SERIAL1", kind: "status", status: "error", message: "last failure" },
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
