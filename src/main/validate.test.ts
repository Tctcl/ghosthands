import { describe, expect, it } from "vitest";
import {
  cameraSettingsSchema,
  clientIdSchema,
  configureClientsSchema,
  screenInputSchema,
  serialSchema,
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
