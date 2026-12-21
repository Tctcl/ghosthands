import { describe, expect, it, vi } from "vitest";
import type { AdbRunner } from "../adb.js";
import { RescueService } from "./service.js";

function service(runAdb: AdbRunner, choose: () => Promise<{ ok: true; path: string } | { ok: false; error: string; cancelled?: boolean }>) {
  const connected: string[] = [];
  const rescue = new RescueService({
    runAdb,
    getAdbPath: () => "/sdk/platform-tools/adb",
    platform: "linux",
    sdk: () => ({ root: undefined, tools: {}, images: [] }),
    speech: { info: { available: false, backend: "none", reason: "none" }, speak: async () => undefined },
    chooseFolder: choose,
    onWifiConnected: (serial) => connected.push(serial),
    now: () => new Date("2026-12-21T12:00:00.000Z"),
  });
  return { rescue, connected };
}

describe("RescueService", () => {
  it("copies only into the folder the user picked and reports progress", async () => {
    const calls: string[][] = [];
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      calls.push([...args]);
      return Buffer.from("/sdcard/DCIM/: 2 files pulled, 1 skipped. 1.2 MB/s (1234 bytes in 0.001s)\n");
    });
    const { rescue } = service(runAdb, async () => ({ ok: true, path: "/home/me/phone" }));
    const before = await rescue.pullFolder("SERIAL1", "DCIM");
    expect(before).toEqual({ ok: false, folder: "DCIM", error: "Choose a PC folder before copying files." });

    expect(await rescue.chooseFolder()).toEqual({ ok: true, path: "/home/me/phone" });
    const result = await rescue.pullFolder("SERIAL1", "DCIM");
    expect(result).toMatchObject({ ok: true, folder: "DCIM", filesPulled: 2, filesSkipped: 1, bytes: 1234 });
    expect(calls).toEqual([["-s", "SERIAL1", "pull", "/sdcard/DCIM", "/home/me/phone"]]);
    expect(rescue.progress().copy).toMatchObject({
      active: false,
      serial: "SERIAL1",
      folder: "DCIM",
      index: 1,
      total: 1,
      results: [expect.objectContaining({ ok: true, folder: "DCIM" })],
    });
  });

  it("lists sdcard folders and records rehearsal runs", async () => {
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      if (args.includes("ls")) {
        if (args.some((arg) => arg.includes("com.whatsapp"))) throw new Error("not present");
        return Buffer.from("DCIM/\nDownload/\nnotes.txt\n");
      }
      return Buffer.from("");
    });
    const { rescue } = service(runAdb, async () => ({ ok: false, error: "No folder was chosen.", cancelled: true }));
    const listed = await rescue.listFolders("SERIAL1");
    expect(listed).toMatchObject({
      ok: true,
      folders: [
        { name: "DCIM", path: "/sdcard/DCIM" },
        { name: "Download", path: "/sdcard/Download" },
      ],
    });
    rescue.recordRehearsal({
      macroId: "macro-1",
      macroName: "Dead screen",
      completed: false,
      stepsRun: 1,
      totalSteps: 3,
      failedStep: { index: 2, kind: "checkpoint", error: "not visible" },
      serial: "emulator-5554",
    });
    expect(rescue.progress().rehearsal).toEqual({
      active: false,
      last: {
        macroName: "Dead screen",
        serial: "emulator-5554",
        completed: false,
        stepsRun: 1,
        totalSteps: 3,
        failedStep: { index: 2, kind: "checkpoint", error: "not visible" },
        at: "2026-12-21T12:00:00.000Z",
      },
    });
  });

  it("pairs and connects over Wi-Fi and remembers the serial", async () => {
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      if (args[0] === "pair") return Buffer.from("Successfully paired to 192.168.1.20:37099\n");
      return Buffer.from("connected to 192.168.1.20:5555\n");
    });
    const { rescue, connected } = service(runAdb, async () => ({ ok: false, error: "cancelled", cancelled: true }));
    const paired = await rescue.wifiPair({
      host: "192.168.1.20",
      pairingPort: 37099,
      code: "123456",
      connectPort: 5555,
    });
    expect(paired).toEqual({
      ok: true,
      message: "Paired and connected to 192.168.1.20:5555.",
      serial: "192.168.1.20:5555",
    });
    const connectedResult = await rescue.wifiConnect({ host: "192.168.1.20", port: 5555 });
    expect(connectedResult).toEqual({
      ok: true,
      message: "Connected to 192.168.1.20:5555.",
      serial: "192.168.1.20:5555",
    });
    expect(connected).toEqual(["192.168.1.20:5555", "192.168.1.20:5555"]);
  });

  it("reports the emulator setup from the SDK it was given", () => {
    const rescue = new RescueService({
      runAdb: async () => Buffer.from(""),
      getAdbPath: () => "adb",
      platform: "linux",
      sdk: () => ({
        root: "/sdk",
        tools: { emulatorPath: "/sdk/emulator/emulator", avdmanagerPath: "/sdk/cmdline-tools/latest/bin/avdmanager" },
        images: [{ apiLevel: 34, tag: "google_apis_playstore", abi: "x86_64" }],
      }),
      speech: { info: { available: false, backend: "none" }, speak: async () => undefined },
      chooseFolder: async () => ({ ok: false, error: "cancelled" }),
    });
    expect(rescue.emulatorInfo("shiba")).toMatchObject({
      sdkFound: true,
      sdkRoot: "/sdk",
      recommendedApi: 34,
      recommendedImage: { apiLevel: 34, tag: "google_apis_playstore", abi: "x86_64" },
    });
  });
});
