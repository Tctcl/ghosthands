import { describe, expect, it, vi } from "vitest";
import type { PermissionAnswer } from "../shared/agents.js";
import type { ScreenInput } from "../shared/screen.js";
import type { AdbRunner } from "./adb.js";
import { AgentHub, type ScreenControl } from "./agents/hub.js";
import { createSession } from "./agents/identity.js";
import { OrientationManager, buildOrientationCommands } from "./orientation.js";

describe("buildOrientationCommands", () => {
  it("builds adb argument arrays for Auto and the four fixed orientations", () => {
    expect(buildOrientationCommands("SERIAL1", "auto")).toEqual([
      ["-s", "SERIAL1", "shell", "settings", "put", "system", "accelerometer_rotation", "1"],
    ]);
    expect(buildOrientationCommands("192.168.1.5:5555", "portrait")).toEqual([
      ["-s", "192.168.1.5:5555", "shell", "settings", "put", "system", "accelerometer_rotation", "0"],
      ["-s", "192.168.1.5:5555", "shell", "settings", "put", "system", "user_rotation", "0"],
    ]);
    expect(buildOrientationCommands("SERIAL1", "landscape")).toEqual([
      ["-s", "SERIAL1", "shell", "settings", "put", "system", "accelerometer_rotation", "0"],
      ["-s", "SERIAL1", "shell", "settings", "put", "system", "user_rotation", "1"],
    ]);
    expect(buildOrientationCommands("SERIAL1", "portrait_reverse")).toEqual([
      ["-s", "SERIAL1", "shell", "settings", "put", "system", "accelerometer_rotation", "0"],
      ["-s", "SERIAL1", "shell", "settings", "put", "system", "user_rotation", "2"],
    ]);
    expect(buildOrientationCommands("SERIAL1", "landscape_reverse")).toEqual([
      ["-s", "SERIAL1", "shell", "settings", "put", "system", "accelerometer_rotation", "0"],
      ["-s", "SERIAL1", "shell", "settings", "put", "system", "user_rotation", "3"],
    ]);
  });

  it("rejects a bad serial before running anything", () => {
    expect(() => buildOrientationCommands("bad serial", "auto")).toThrow(/serial/i);
    expect(() => buildOrientationCommands("x;rm -rf /", "landscape")).toThrow(/serial/i);
  });
});

describe("OrientationManager", () => {
  it("tracks the last applied orientation per device, defaulting to auto", async () => {
    const calls: string[][] = [];
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      calls.push([...args]);
      return Buffer.from("");
    });
    const manager = new OrientationManager(runAdb);
    expect(manager.state("SERIAL1")).toBe("auto");

    await manager.set("SERIAL1", "landscape");
    expect(manager.state("SERIAL1")).toBe("landscape");
    expect(calls).toEqual(buildOrientationCommands("SERIAL1", "landscape"));

    await manager.set("SERIAL1", "auto");
    expect(manager.state("SERIAL1")).toBe("auto");
    expect(calls).toHaveLength(3);
    expect(calls[2]).toEqual(["-s", "SERIAL1", "shell", "settings", "put", "system", "accelerometer_rotation", "1"]);
  });

  it("keeps the previous state when adb fails", async () => {
    let call = 0;
    const runAdb = vi.fn<AdbRunner>(async () => {
      call += 1;
      if (call >= 3) throw new Error("adb failed");
      return Buffer.from("");
    });
    const manager = new OrientationManager(runAdb);
    await manager.set("SERIAL1", "portrait");
    await expect(manager.set("SERIAL1", "landscape")).rejects.toThrow("adb failed");
    expect(manager.state("SERIAL1")).toBe("portrait");
  });
});

function setupHub(answer: PermissionAnswer = "allow") {
  const inputs: ScreenInput[] = [];
  const logs: string[] = [];
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from("List of devices attached\nSERIAL1  device model:Pixel_8\n");
    if (args.includes("power")) return Buffer.from("Power Manager State:\n  mWakefulness=Awake\n");
    return Buffer.from("");
  });
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => ({ width: 1080, height: 2400 }),
    waitRunning: async () => undefined,
    input: (_serial, input) => inputs.push(input),
    startApp: () => undefined,
    pasteText: () => undefined,
  };
  const events: Array<{ kind: string }> = [];
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") {
        // Answer only after the hub has stored the prompt resolver.
        queueMicrotask(() => hub.answerPermission(event.prompt.id, answer));
      }
    },
    appendLog: (line) => logs.push(line),
    screenshotMaxSide: 1280,
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return { hub, agent, runAdb, logs };
}

describe("AgentHub orientation action", () => {
  it("runs the adb settings commands through control permission and updates state", async () => {
    const { hub, agent, runAdb, logs } = setupHub();
    const result = await hub.setOrientation(agent, "SERIAL1", "landscape");
    expect(result.orientation).toBe("landscape");
    expect(hub.orientationFor("SERIAL1")).toBe("landscape");
    expect(runAdb.mock.calls.map((call) => call[0])).toContainEqual([
      "-s",
      "SERIAL1",
      "shell",
      "settings",
      "put",
      "system",
      "user_rotation",
      "1",
    ]);
    expect(logs.some((line) => line.includes("set_orientation"))).toBe(true);
  });

  it("refuses when the user denies control permission", async () => {
    const { hub, agent } = setupHub("deny");
    await expect(hub.setOrientation(agent, "SERIAL1", "portrait")).rejects.toThrow(/did not allow/);
    expect(hub.orientationFor("SERIAL1")).toBe("auto");
  });
});
