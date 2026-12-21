import { describe, expect, it } from "vitest";
import {
  cameraSettingsSchema,
  clientIdSchema,
  configureClientsSchema,
  emulatorCreateSchema,
  pullFolderSchema,
  rescueFolderSchema,
  screenInputSchema,
  serialSchema,
  wifiPairSchema,
} from "./validate.js";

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

describe("cameraSettingsSchema", () => {
  const valid = {
    serial: "SERIAL1",
    camera: { kind: "facing", facing: "back" },
    width: 1280,
    height: 720,
    fps: 30,
    mic: true,
    phoneSpeaker: false,
  };

  it("accepts facing or listed camera ids", () => {
    expect(cameraSettingsSchema.safeParse(valid).success).toBe(true);
    expect(cameraSettingsSchema.safeParse({ ...valid, camera: { kind: "id", id: "0,2" } }).success).toBe(true);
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
