import { describe, expect, it, vi } from "vitest";
import type { AdbRunner } from "../adb.js";
import { readPhoneAudioRoute } from "./route.js";

describe("readPhoneAudioRoute", () => {
  it("reads dumpsys audio and bluetooth_manager through adb with the serial", async () => {
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      if (args.includes("audio")) return Buffer.from("device: TYPE_BLUETOOTH_A2DP\n");
      if (args.includes("bluetooth_manager")) return Buffer.from("mActiveDevice=AA:BB:CC:DD:EE:FF\n");
      return Buffer.from("");
    });
    const route = await readPhoneAudioRoute({ runAdb, serial: "SERIAL1" });
    expect(runAdb).toHaveBeenCalledWith(["-s", "SERIAL1", "shell", "dumpsys", "audio"], { timeoutMs: 8_000 });
    expect(runAdb).toHaveBeenCalledWith(["-s", "SERIAL1", "shell", "dumpsys", "bluetooth_manager"], {
      timeoutMs: 8_000,
    });
    expect(route.kind).toBe("bluetooth");
  });

  it("still uses one dump when the other fails", async () => {
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      if (args.includes("audio")) throw new Error("dumpsys audio timed out");
      return Buffer.from("mActiveDevice=AA:BB:CC:DD:EE:FF\nA2DP connected\nAA:BB:CC:DD:EE:FF: Pixel Buds\n");
    });
    const route = await readPhoneAudioRoute({ runAdb, serial: "SERIAL1" });
    expect(route.kind).toBe("bluetooth");
    expect(route.label).toBe("Playing on Pixel Buds");
  });

  it("reports a clear error when both dumps fail", async () => {
    const runAdb = vi.fn<AdbRunner>(async () => {
      throw new Error("adb failed");
    });
    await expect(readPhoneAudioRoute({ runAdb, serial: "SERIAL1" })).rejects.toThrow(
      /Could not read the phone's audio route/,
    );
  });
});
