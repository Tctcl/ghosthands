import { describe, expect, it } from "vitest";
import {
  broadcastInputSchema,
  broadcastRequestSchema,
  cameraSettingsSchema,
  clientIdSchema,
  configureClientsSchema,
  devicePinClearRequestSchema,
  devicePinSetRequestSchema,
  emulatorCreateSchema,
  orientationRequestSchema,
  popoutAlwaysOnTopSchema,
  pullFolderSchema,
  rescueFolderSchema,
  screenInputSchema,
  screenStartOptionsSchema,
  serialSchema,
  signatureResultSchema,
  startVirtualDisplayRequestSchema,
  unlockRequestSchema,
  wifiDeviceAddressSchema,
  wifiDeviceEnabledSchema,
  wifiPairSchema,
} from "./validate.js";

describe("screen, display and PIN IPC schemas", () => {
  it("validates screen start options and virtual display requests", () => {
    expect(screenStartOptionsSchema.safeParse({}).success).toBe(true);
    expect(screenStartOptionsSchema.safeParse({ keepScreenOff: true, app: "com.example.app" }).success).toBe(true);
    expect(
      screenStartOptionsSchema.safeParse({
        virtualDisplay: { width: 720, height: 1280, dpi: 240 },
      }).success,
    ).toBe(true);
    for (const bad of [
      { keepScreenOff: "yes" },
      { app: "not a package" },
      { extra: true },
      { virtualDisplay: { width: 10, height: 1280, dpi: 240 } },
      { virtualDisplay: { width: 720, height: 1280, dpi: 1 } },
    ]) {
      expect(screenStartOptionsSchema.safeParse(bad).success).toBe(false);
    }
    expect(startVirtualDisplayRequestSchema.safeParse({ serial: "SERIAL1", width: 720 }).success).toBe(true);
    expect(startVirtualDisplayRequestSchema.safeParse({ serial: "SERIAL1", keepScreenOff: true }).success).toBe(true);
    expect(startVirtualDisplayRequestSchema.safeParse({ serial: "bad serial" }).success).toBe(false);
    expect(startVirtualDisplayRequestSchema.safeParse({ serial: "SERIAL1", app: "x" }).success).toBe(false);
    expect(unlockRequestSchema.safeParse({ serial: "SERIAL1" }).success).toBe(true);
    expect(unlockRequestSchema.safeParse({ serial: "SERIAL1", pin: "1234" }).success).toBe(false);
  });

  it("validates device PIN messages without accepting plain or malformed PINs", () => {
    expect(devicePinSetRequestSchema.safeParse({ serial: "SERIAL1", pin: "123456" }).success).toBe(true);
    expect(devicePinSetRequestSchema.safeParse({ serial: "SERIAL1", pin: "1234" }).success).toBe(true);
    for (const pin of ["", "123", "1234567890123", "12ab", " 1234", "1234\n"]) {
      expect(devicePinSetRequestSchema.safeParse({ serial: "SERIAL1", pin }).success).toBe(false);
    }
    expect(devicePinSetRequestSchema.safeParse({ serial: "bad serial", pin: "1234" }).success).toBe(false);
    expect(devicePinSetRequestSchema.safeParse({ serial: "SERIAL1", pin: "1234", extra: true }).success).toBe(false);
    expect(devicePinClearRequestSchema.safeParse({ serial: "SERIAL1" }).success).toBe(true);
    expect(devicePinClearRequestSchema.safeParse({ serial: "SERIAL1", pin: "1234" }).success).toBe(false);
  });
});

describe("signatureResultSchema", () => {
  it("accepts only a 32 x 64 grayscale signature or a clear error", () => {
    const id = "123e4567-e89b-12d3-a456-426614174000";
    expect(signatureResultSchema.safeParse({ id, ok: true, data: new Uint8Array(2048) }).success).toBe(true);
    expect(signatureResultSchema.safeParse({ id, ok: true, data: new Uint8Array(2047) }).success).toBe(false);
    expect(signatureResultSchema.safeParse({ id, ok: true, data: new Uint8Array(2049) }).success).toBe(false);
    expect(signatureResultSchema.safeParse({ id, ok: true, data: new Uint8Array(0) }).success).toBe(false);
    expect(signatureResultSchema.safeParse({ id, ok: true, data: "not bytes" }).success).toBe(false);
    expect(signatureResultSchema.safeParse({ id: "bad", ok: true, data: new Uint8Array(2048) }).success).toBe(false);
    expect(signatureResultSchema.safeParse({ id, ok: false, error: "The screen is not showing." }).success).toBe(true);
  });
});

describe("serialSchema", () => {
  it.each(["3A281FDH2000QS", "192.168.1.5:5555", "emulator-5554", "adb-3A281FDH-AbCdEf._adb-tls-connect._tcp"])(
    "accepts %s",
    (serial) => expect(serialSchema.safeParse(serial).success).toBe(true),
  );

  it.each(["", "a b", "x;rm -rf /", "$(id)", "a".repeat(201)])("rejects %j", (serial) => {
    expect(serialSchema.safeParse(serial).success).toBe(false);
  });
});

describe("screenInputSchema", () => {
  it("accepts each kind of input", () => {
    for (const input of [
      { kind: "touch", action: "down", x: 1, y: 2 },
      { kind: "touch", action: "down", x: 1, y: 2, pointerId: 0 },
      { kind: "touch", action: "down", x: 1, y: 2, pointerId: 9 },
      { kind: "scroll", x: 1, y: 2, dx: 0, dy: -1 },
      { kind: "key", keycode: 4, ctrl: false },
      { kind: "clipboard", action: "paste" },
      { kind: "text", text: "hello" },
      { kind: "hidKey", key: "right", modifiers: { alt: true } },
      { kind: "hidKey", key: "enter" },
      { kind: "hidText", text: "1234" },
    ]) {
      expect(screenInputSchema.safeParse(input).success).toBe(true);
    }
  });

  it("rejects malformed input", () => {
    for (const input of [
      { kind: "touch", action: "press", x: 1, y: 2 },
      { kind: "touch", action: "down", x: -1, y: 2 },
      { kind: "touch", action: "down", x: Number.NaN, y: 2 },
      { kind: "touch", action: "down", x: 1, y: 2, pointerId: -1 },
      { kind: "touch", action: "down", x: 1, y: 2, pointerId: 10 },
      { kind: "touch", action: "down", x: 1, y: 2, pointerId: 1.5 },
      { kind: "touch", action: "down", x: 1, y: 2, pointerId: "1" },
      { kind: "scroll", x: 1, y: 2, dx: 0, dy: 100 },
      { kind: "key", keycode: 4.5, ctrl: false },
      { kind: "key", keycode: 4 },
      { kind: "clipboard", action: "read" },
      { kind: "text", text: "" },
      { kind: "hidKey", key: "volume" },
      { kind: "hidKey", key: "right", modifiers: { meta: true } },
      { kind: "hidText", text: "" },
      { kind: "shell", command: "reboot" },
      "touch",
    ]) {
      expect(screenInputSchema.safeParse(input).success).toBe(false);
    }
  });
});

describe("broadcastInputSchema", () => {
  it("accepts normalized taps, swipes, scrolls, keys and text", () => {
    for (const input of [
      { kind: "tap", point: { x: 0.5, y: 0.25 } },
      { kind: "swipe", from: { x: 0, y: 1 }, to: { x: 1, y: 0 }, durationMs: 300 },
      { kind: "scroll", point: { x: 0.5, y: 0.5 }, dx: 0, dy: -3 },
      { kind: "key", keycode: 4, ctrl: false },
      { kind: "text", text: "hello" },
      { kind: "hidKey", key: "right", modifiers: { alt: true } },
      { kind: "hidText", text: "1234" },
    ]) {
      expect(broadcastInputSchema.safeParse(input).success).toBe(true);
    }
  });

  it("rejects bad coordinates, device lists and unknown input", () => {
    for (const input of [
      { kind: "tap", point: { x: 1.5, y: 0.5 } },
      { kind: "tap", point: { x: 0.5 } },
      { kind: "swipe", from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, durationMs: 10 },
      { kind: "scroll", point: { x: 0.5, y: 0.5 }, dx: 0, dy: 100 },
      { kind: "key", keycode: 4 },
      { kind: "text", text: "" },
      { kind: "hidKey", key: "volume" },
      { kind: "clipboard", action: "paste" },
    ]) {
      expect(broadcastInputSchema.safeParse(input).success).toBe(false);
    }
    expect(
      broadcastRequestSchema.safeParse({
        targets: [{ serial: "SERIAL1" }, { serial: "192.168.1.20:5555", display: "room-1" }],
        input: { kind: "tap", point: { x: 0.5, y: 0.5 } },
      }).success,
    ).toBe(true);
    expect(broadcastRequestSchema.safeParse({ targets: [], input: { kind: "key", keycode: 4, ctrl: false } }).success).toBe(
      false,
    );
    expect(
      broadcastRequestSchema.safeParse({
        targets: [{ serial: "bad serial" }],
        input: { kind: "key", keycode: 4, ctrl: false },
      }).success,
    ).toBe(false);
    expect(
      broadcastRequestSchema.safeParse({
        targets: Array.from({ length: 33 }, (_, i) => ({ serial: `S${i}` })),
        input: { kind: "key", keycode: 4, ctrl: false },
      }).success,
    ).toBe(false);
  });
});

describe("Wi-Fi device schemas", () => {
  it("validates addresses and toggle messages", () => {
    expect(wifiDeviceAddressSchema.safeParse("192.168.1.20:5555").success).toBe(true);
    expect(wifiDeviceEnabledSchema.safeParse({ address: "phone.local:37099", enabled: true }).success).toBe(true);
    expect(wifiDeviceEnabledSchema.safeParse({ address: "192.168.1.20", enabled: true }).success).toBe(false);
    expect(wifiDeviceEnabledSchema.safeParse({ address: "192.168.1.20:5555", enabled: "yes" }).success).toBe(false);
    expect(wifiDeviceEnabledSchema.safeParse({ address: "192.168.1.20:5555" }).success).toBe(false);
  });
});

describe("cameraSettingsSchema", () => {
  const valid = {
    serial: "SERIAL1",
    audioOnly: false,
    camera: { kind: "facing", facing: "back" },
    width: 1280,
    height: 720,
    fps: 30,
    mic: true,
    phoneSpeaker: false,
    audioSampleRate: 48_000,
    audioChannels: 2,
    audioBufferMs: 80,
  };

  it("accepts facing or listed camera ids", () => {
    expect(cameraSettingsSchema.safeParse(valid).success).toBe(true);
    expect(cameraSettingsSchema.safeParse({ ...valid, camera: { kind: "id", id: "0,2" } }).success).toBe(true);
    expect(cameraSettingsSchema.safeParse({ ...valid, audioOnly: true, audioSampleRate: 44_100, audioChannels: 1, audioBufferMs: 160 }).success).toBe(true);
  });

  it("rejects invalid camera sources and out-of-range sizes", () => {
    for (const input of [
      { ...valid, serial: "bad serial" },
      { ...valid, camera: { kind: "id", id: "0;rm" } },
      { ...valid, camera: { kind: "facing", facing: "external" } },
      { ...valid, width: 0 },
      { ...valid, height: 9999 },
      { ...valid, fps: 0 },
      { ...valid, mic: "yes" },
      { ...valid, audioOnly: "no" },
      { ...valid, audioSampleRate: 22_050 },
      { ...valid, audioChannels: 3 },
      { ...valid, audioBufferMs: 20 },
      { ...valid, extra: true },
    ]) {
      expect(cameraSettingsSchema.safeParse(input).success).toBe(false);
    }
  });
});

describe("rescue schemas", () => {
  it("accepts a valid Wi-Fi pairing request and rejects bad hosts, ports and codes", () => {
    const valid = { host: "192.168.1.20", pairingPort: 37099, code: "123456", connectPort: 5555 };
    expect(wifiPairSchema.safeParse(valid).success).toBe(true);
    expect(wifiPairSchema.safeParse({ ...valid, host: "router.local" }).success).toBe(true);
    for (const bad of [
      { ...valid, host: "192.168.1.20;reboot" },
      { ...valid, host: "" },
      { ...valid, pairingPort: 0 },
      { ...valid, connectPort: 70000 },
      { ...valid, pairingPort: "5555" },
      { ...valid, code: "12345" },
      { ...valid, code: "12ab56" },
      { ...valid, extra: true },
    ]) {
      expect(wifiPairSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("accepts safe sdcard folders and rejects paths that try to escape /sdcard", () => {
    for (const folder of ["DCIM", "Download", "Android/media/com.whatsapp/WhatsApp/Media", "My Folder"]) {
      expect(rescueFolderSchema.safeParse(folder).success).toBe(true);
    }
    for (const bad of ["", "/sdcard/DCIM", "../secret", "DCIM/../..", "a//b", "a\\b", "a;rm -rf /", "DCIM/."]) {
      expect(rescueFolderSchema.safeParse(bad).success).toBe(false);
    }
    expect(pullFolderSchema.safeParse({ serial: "192.168.1.20:5555", folder: "DCIM" }).success).toBe(true);
    expect(pullFolderSchema.safeParse({ serial: "bad serial", folder: "DCIM" }).success).toBe(false);
  });

  it("validates emulator product codenames", () => {
    expect(emulatorCreateSchema.safeParse({}).success).toBe(true);
    expect(emulatorCreateSchema.safeParse({ product: "cheetah" }).success).toBe(true);
    expect(emulatorCreateSchema.safeParse({ product: "CHEETAH" }).success).toBe(true);
    expect(emulatorCreateSchema.safeParse({ product: "../x" }).success).toBe(false);
    expect(emulatorCreateSchema.safeParse({ product: "pixel 8" }).success).toBe(false);
  });
});

describe("orientation and pop-out schemas", () => {
  it("validates orientation requests and rejects unknown values", () => {
    expect(orientationRequestSchema.safeParse({ serial: "SERIAL1", orientation: "landscape" }).success).toBe(true);
    expect(orientationRequestSchema.safeParse({ serial: "SERIAL1", orientation: "auto" }).success).toBe(true);
    expect(orientationRequestSchema.safeParse({ serial: "bad serial", orientation: "auto" }).success).toBe(false);
    expect(orientationRequestSchema.safeParse({ serial: "SERIAL1", orientation: "sideways" }).success).toBe(false);
    expect(orientationRequestSchema.safeParse({ serial: "SERIAL1" }).success).toBe(false);
  });

  it("validates the always-on-top toggle", () => {
    expect(popoutAlwaysOnTopSchema.safeParse({ serial: "SERIAL1", alwaysOnTop: true }).success).toBe(true);
    expect(popoutAlwaysOnTopSchema.safeParse({ serial: "SERIAL1", display: "main", alwaysOnTop: false }).success).toBe(
      true,
    );
    expect(popoutAlwaysOnTopSchema.safeParse({ serial: "SERIAL1", alwaysOnTop: "yes" }).success).toBe(false);
    expect(popoutAlwaysOnTopSchema.safeParse({ serial: "bad serial", alwaysOnTop: true }).success).toBe(false);
  });
});

describe("configureClientsSchema", () => {
  const knownIds = ["claude-code", "codex", "opencode", "cursor", "vscode", "gemini-cli", "claude-desktop"];

  it("accepts the known client ids", () => {
    for (const id of knownIds) {
      expect(clientIdSchema.safeParse(id).success).toBe(true);
      expect(configureClientsSchema.safeParse([id]).success).toBe(true);
    }
    expect(configureClientsSchema.safeParse([]).success).toBe(true);
    expect(configureClientsSchema.safeParse(["cursor", "vscode"]).success).toBe(true);
  });

  it("rejects unknown and malformed ids", () => {
    for (const id of ["", "nope", "Cursor", "cursor ", 1, null, undefined, { id: "cursor" }]) {
      expect(clientIdSchema.safeParse(id).success).toBe(false);
    }
    for (const input of [
      "cursor",
      null,
      { ids: ["cursor"] },
      [["cursor"]],
      ["cursor", "nope"],
      Array.from({ length: knownIds.length + 1 }, () => "cursor"),
    ]) {
      expect(configureClientsSchema.safeParse(input).success).toBe(false);
    }
  });
});
