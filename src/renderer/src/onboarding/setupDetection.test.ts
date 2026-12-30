import { describe, expect, it } from "vitest";
import { buildAudioSetupPlan } from "../../../shared/audio.js";
import type { CameraModeInfo } from "../../../shared/camera.js";
import type { DoctorCheck } from "../../../shared/devices.js";
import {
  SETUP_SWITCH_BAN_TEXT,
  buildSwitchRows,
  connectedPhoneNotice,
  detectAdb,
  detectMediaSetup,
  detectPhone,
  maskToken,
  sanitizeMessagePaths,
  shortenPath,
} from "./setupDetection";

const WINDOWS_CABLE_PLAN = buildAudioSetupPlan({
  platform: "win32",
  scanOk: true,
  windows: {
    endpoints: [
      {
        id: "in-1",
        name: "CABLE Input (VB-Audio Virtual Cable)",
        direction: "playback",
        isCable: true,
        isCableInput: true,
        isCableOutput: false,
      },
      {
        id: "out-1",
        name: "CABLE Output (VB-Audio Virtual Cable)",
        direction: "recording",
        isCable: true,
        isCableInput: false,
        isCableOutput: true,
      },
    ],
    defaults: { playback: "Speakers", recording: "Microphone" },
  },
  options: {
    windowsAudioHelper: true,
    phoneAudioDex: true,
    tools: { pactl: false, pwDump: false, pwCat: false, pacat: false, parec: false },
  },
});

const CAMERA_READY: CameraModeInfo = {
  virtualCamera: { available: true, backend: "directshow" },
  virtualMic: { available: true, backend: "vb-cable" },
  platform: "win32",
};

const CAMERA_MISSING: CameraModeInfo = {
  virtualCamera: { available: false, backend: "directshow", reason: "The helper is not registered." },
  virtualMic: { available: false, backend: "vb-cable", reason: "VB-Cable was not found." },
  platform: "win32",
};

const CHECKS_FOUND: readonly DoctorCheck[] = [
  { id: "switch_sys_botbase", title: "sys-botbase reachable", status: "ok", explanation: "sys-botbase 2.4.0 answered on port 6000." },
  { id: "switch_sysdvr", title: "SysDVR ready", status: "ok", explanation: "SysDVR is ready in tcp-bridge mode." },
  { id: "switch_ftpd", title: "ftpd reachable", status: "ok", explanation: "ftpd answered on port 5000." },
  { id: "switch_hbmenu", title: "Homebrew menu files", status: "ok", explanation: "hbmenu.nro is in the SD card root." },
  { id: "switch_takeover_key", title: "Title takeover key", status: "ok", explanation: "The title takeover key is R." },
  { id: "switch_atmosphere_current", title: "Atmosphere version current", status: "ok", explanation: "Atmosphere 1.7.1 is current." },
];

const CHECKS_MISSING: readonly DoctorCheck[] = [
  { id: "switch_sys_botbase", title: "sys-botbase reachable", status: "fail", explanation: "sys-botbase did not answer on TCP port 6000." },
  { id: "switch_sysdvr", title: "SysDVR ready", status: "warn", explanation: "SysDVR is not streaming on port 9911 or 6666." },
  { id: "switch_ftpd", title: "ftpd reachable", status: "warn", explanation: "ftpd did not answer on port 5000." },
  { id: "switch_hbmenu", title: "Homebrew menu files", status: "fail", explanation: "hbmenu.nro is missing from the SD card root." },
  { id: "switch_takeover_key", title: "Title takeover key", status: "fail", explanation: "The title takeover key is missing." },
  { id: "switch_atmosphere_current", title: "Atmosphere version current", status: "warn", explanation: "The installed Atmosphere version is unknown." },
];

describe("setup detection", () => {
  it("shortens adb paths and keeps developer paths out of messages", () => {
    expect(shortenPath("C:\\Android\\platform-tools\\adb.exe")).toBe("…\\Android\\platform-tools\\adb.exe");
    expect(shortenPath("C:\\Users\\me\\AppData\\Local\\Android\\Sdk\\platform-tools\\adb.exe")).toBe(
      "…\\Sdk\\platform-tools\\adb.exe",
    );
    expect(shortenPath("/usr/local/bin/adb")).toBe("…/local/bin/adb");
    expect(shortenPath("adb")).toBe("adb");
    expect(
      sanitizeMessagePaths("adb failed at C:\\Android\\platform-tools\\adb.exe", "C:\\Android\\platform-tools\\adb.exe"),
    ).toBe("adb failed at …\\Android\\platform-tools\\adb.exe");
  });

  it("detects adb as checking, found with a shortened path, or missing", () => {
    expect(detectAdb(undefined)).toEqual({ status: "checking" });
    expect(
      detectAdb({
        adbPath: "C:\\Android\\platform-tools\\adb.exe",
        platform: "win32",
        version: "Android Debug Bridge version 1.0.41\nVersion 35.0.2",
      }),
    ).toEqual({
      status: "found",
      path: "C:\\Android\\platform-tools\\adb.exe",
      displayPath: "…\\Android\\platform-tools\\adb.exe",
      version: "Android Debug Bridge version 1.0.41",
    });
    expect(detectAdb({ adbPath: "", platform: "win32", error: "adb was not found." })).toEqual({
      status: "missing",
      error: "adb was not found.",
    });
  });

  it("detects a waiting, unauthorized or connected phone for the chosen path", () => {
    const waiting = detectPhone([], "usb");
    expect(waiting.status).toBe("waiting");
    expect(waiting.title).toBe("Waiting for the phone to allow this computer");

    const unauthorized = detectPhone([{ serial: "USB123", state: "unauthorized" }], "usb");
    expect(unauthorized.status).toBe("unauthorized");

    const ready = detectPhone(
      [
        { serial: "192.168.1.20:37055", state: "device", model: "Pixel_7_Pro" },
        { serial: "USB123", state: "device", model: "Pixel_7_Pro" },
      ],
      "usb",
    );
    expect(ready.status).toBe("connected");
    expect(ready.detail).toBe("Pixel 7 Pro · USB debugging on");
    expect(ready.note).toBe("The screen is ready to add as a panel.");

    const wifi = detectPhone(
      [
        { serial: "192.168.1.20:37055", state: "device", model: "Pixel_7_Pro" },
        { serial: "USB123", state: "offline", model: "Pixel_7_Pro" },
      ],
      "wifi",
    );
    expect(wifi.status).toBe("connected");
    expect(wifi.detail).toBe("Pixel 7 Pro · Wi-Fi debugging on");
    expect(detectPhone([{ serial: "USB123", state: "offline" }], "wifi").status).toBe("waiting");
  });

  it("says a ready phone is connected over Wi-Fi or USB before adding another one", () => {
    expect(connectedPhoneNotice([])).toBeUndefined();
    expect(connectedPhoneNotice([{ serial: "USB123", state: "offline", model: "Pixel_7_Pro" }])).toBeUndefined();
    const wifi = connectedPhoneNotice([
      { serial: "192.168.1.20:37055", state: "device", model: "Pixel_7_Pro" },
      { serial: "USB123", state: "unauthorized", model: "Pixel_7_Pro" },
    ]);
    expect(wifi?.sentence).toBe("Pixel 7 Pro is connected over Wi-Fi.");
    expect(wifi?.detail).toContain("Nothing more is needed.");
    expect(wifi?.detail).toContain("add another phone");
    const usb = connectedPhoneNotice([{ serial: "USB123", state: "device", model: "Pixel_8" }]);
    expect(usb?.sentence).toBe("Pixel 8 is connected over USB.");
  });

  it("finds existing virtual mic, speaker and camera from the audio plan and vcam code", () => {
    expect(detectMediaSetup(WINDOWS_CABLE_PLAN, CAMERA_READY)).toEqual({
      mic: true,
      speaker: true,
      camera: true,
    });
    expect(detectMediaSetup(WINDOWS_CABLE_PLAN, CAMERA_MISSING)).toEqual({
      mic: true,
      speaker: true,
      camera: false,
    });
    const noCable = buildAudioSetupPlan({
      platform: "win32",
      scanOk: true,
      windows: { endpoints: [], defaults: {} },
      options: {
        windowsAudioHelper: false,
        phoneAudioDex: false,
        tools: { pactl: false, pwDump: false, pwCat: false, pacat: false, parec: false },
      },
    });
    expect(detectMediaSetup(noCable, CAMERA_MISSING)).toEqual({ mic: false, speaker: false, camera: false });
    expect(detectMediaSetup(undefined, undefined)).toEqual({ mic: false, speaker: false, camera: false });
  });

  it("masks tokens and keeps the gh_ prefix and last four characters", () => {
    expect(maskToken(undefined)).toBe(`gh_${"•".repeat(43)}`);
    expect(maskToken("short")).toBe(`gh_${"•".repeat(43)}`);
    expect(maskToken("gh_abcdefghijklmnopqrstuvwxyz0123456789abcdef7f2a")).toBe(`gh_${"•".repeat(14)}7f2a`);
  });

  it("builds six Switch rows from doctor checks and the probe", () => {
    const unchecked = buildSwitchRows([], undefined, "");
    expect(unchecked.map((row) => row.id)).toEqual([
      "atmosphere",
      "hekate",
      "sysbotbase",
      "sysdvr",
      "ftp",
      "homebrew",
    ]);
    expect(unchecked.every((row) => row.found === undefined)).toBe(true);

    const found = buildSwitchRows(
      CHECKS_FOUND,
      {
        ip: "192.168.1.42",
        probe: { sysBotbaseVersion: "2.4.0", sysDvrModes: ["tcp-bridge"], ftpd: true, atmosphereVersion: "1.7.1" },
        actions: [],
        warning: SETUP_SWITCH_BAN_TEXT,
      },
      "192.168.1.42",
      {
        checkedAt: "2026-12-22T00:00:00.000Z",
        installed: { atmosphereVersion: "1.7.1", hekateVersion: "6.2.2" },
        updates: { atmosphere: "current", hekate: "current" },
        errors: [],
        warning: SETUP_SWITCH_BAN_TEXT,
      },
    );
    expect(found.map((row) => row.found)).toEqual([true, true, true, true, true, true]);
    expect(found[0]?.detail).toBe("Custom firmware · version 1.7.1");
    expect(found[1]?.detail).toBe("Bootloader · version 6.2.2");
    expect(found[4]?.detail).toBe("Reachable at 192.168.1.42.");
    expect(found[5]?.detail).toBe("hbmenu found · title takeover key ready");
    expect(found[5]?.action).toBe("open-homebrew");

    const missing = buildSwitchRows(
      CHECKS_MISSING,
      { ip: "192.168.1.42", probe: {}, actions: [], warning: SETUP_SWITCH_BAN_TEXT },
      "192.168.1.42",
    );
    expect(missing.map((row) => row.found)).toEqual([false, false, false, false, false, false]);
    expect(missing.every((row) => row.action === "install")).toBe(true);
    expect(missing[5]?.detail).toBe("hbmenu.nro is missing from the SD card root.");
  });
});
