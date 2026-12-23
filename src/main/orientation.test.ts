import { describe, expect, it, vi } from "vitest";
import type { PermissionAnswer } from "../shared/agents.js";
import type { ScreenInput } from "../shared/screen.js";
import type { AdbRunner } from "./adb.js";
import { AgentHub, type ScreenControl } from "./agents/hub.js";
import { createSession } from "./agents/identity.js";
import { OrientationManager, buildOrientationCommands } from "./orientation.js";

const shell = (...args: string[]) => ["-s", "SERIAL1", "shell", ...args];

describe("buildOrientationCommands", () => {
  it("unlocks rotation for Auto and locks it for a fixed orientation", () => {
    expect(buildOrientationCommands("SERIAL1", "auto")).toEqual({
      settings: [shell("settings", "put", "system", "accelerometer_rotation", "1")],
      ignoreAppRequests: shell("cmd", "window", "set-ignore-orientation-request", "reset"),
    });
    expect(buildOrientationCommands("SERIAL1", "landscape")).toEqual({
      settings: [
        shell("settings", "put", "system", "accelerometer_rotation", "0"),
        shell("settings", "put", "system", "user_rotation", "1"),
      ],
      ignoreAppRequests: shell("cmd", "window", "set-ignore-orientation-request", "true"),
    });
    expect(buildOrientationCommands("SERIAL1", "portrait").ignoreAppRequests.at(-1)).toBe("reset");
    expect(buildOrientationCommands("SERIAL1", "portrait_reverse").settings[1]?.at(-1)).toBe("2");
    expect(buildOrientationCommands("SERIAL1", "landscape_reverse").settings[1]?.at(-1)).toBe("3");
  });

  it("rejects a bad serial before running anything", () => {
    expect(() => buildOrientationCommands("bad serial", "auto")).toThrow(/serial/i);
    expect(() => buildOrientationCommands("x;rm -rf /", "landscape")).toThrow(/serial/i);
  });
});

describe("OrientationManager", () => {
  it("reads the orientation from the phone", async () => {
    const runAdb = vi.fn<AdbRunner>();
    const manager = new OrientationManager(runAdb);
    runAdb.mockResolvedValueOnce(Buffer.from("0\r\n3\r\n"));
    expect(await manager.read("SERIAL1")).toBe("landscape_reverse");
    runAdb.mockResolvedValueOnce(Buffer.from("1\n1\n"));
    expect(await manager.read("SERIAL1")).toBe("auto");
    runAdb.mockResolvedValueOnce(Buffer.from("null\nnull\n"));
    expect(await manager.read("SERIAL1")).toBe("auto");
  });

  it("still rotates when the phone lacks the ignore command, and fails when a setting fails", async () => {
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      if (args.includes("cmd")) throw new Error("Unknown command");
      return Buffer.from("");
    });
    const manager = new OrientationManager(runAdb);
    expect(await manager.set("SERIAL1", "landscape")).toBe("landscape");
    expect(runAdb).toHaveBeenCalledTimes(3);
    runAdb.mockRejectedValueOnce(new Error("adb failed"));
    await expect(manager.set("SERIAL1", "portrait")).rejects.toThrow("adb failed");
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
    const { hub, agent, runAdb } = setupHub("deny");
    await expect(hub.setOrientation(agent, "SERIAL1", "portrait")).rejects.toThrow(/did not allow/);
    expect(runAdb.mock.calls.some((call) => call[0].includes("settings"))).toBe(false);
  });
});
