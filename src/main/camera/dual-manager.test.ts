import { describe, expect, it, vi } from "vitest";
import type { DualCameraEvent } from "../../shared/dual-camera.js";
import { DualCameraManager, type DualCameraManagerDeps } from "./dual-manager.js";

function managerWithSession() {
  let send: ((event: DualCameraEvent) => void) | undefined;
  const session = {
    start: vi.fn<() => Promise<void>>(async () => undefined),
    stop: vi.fn<() => void>(),
  };
  const events: DualCameraEvent[] = [];
  const deps: DualCameraManagerDeps = {
    runAdb: async () => Buffer.alloc(0),
    spawnAdb: () => {
      throw new Error("not used");
    },
    connect: () => {
      throw new Error("not used");
    },
    dexPath: undefined,
    exists: () => false,
    emit: (event) => events.push(event),
    sessionFactory: (_serial, onEvent) => {
      send = onEvent;
      return session;
    },
  };
  return { manager: new DualCameraManager(deps), session, events, emit: (event: DualCameraEvent) => send?.(event) };
}

describe("DualCameraManager", () => {
  it("owns one session and clears state on stop", async () => {
    const { manager, session } = managerWithSession();
    await manager.start("device-1");
    expect(manager.state()).toEqual({ running: true, serial: "device-1" });
    await expect(manager.start("device-2")).rejects.toThrow(/already running/);
    manager.stop();
    expect(session.stop).toHaveBeenCalledOnce();
    expect(manager.state()).toEqual({ running: false });
  });

  it("clears state and emits error status when the session fails", async () => {
    const { manager, events, emit } = managerWithSession();
    await manager.start("device-1");
    emit({ type: "status", serial: "device-1", status: "error", message: "failed" });
    expect(manager.state()).toEqual({ running: false });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "status", status: "error" });
  });
});
