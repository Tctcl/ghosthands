import { describe, expect, it } from "vitest";
import {
  DEVICE_COLOR_IDS,
  DEVICE_ICONS,
  defaultDeviceLook,
  defaultIcon,
  defaultNickname,
  deviceLookSchema,
  lastSeenText,
  parseStoredLooks,
  serializeLooks,
  shortenHardwareId,
  type DeviceLookRecord,
} from "./looks.js";

describe("device look helpers", () => {
  it("builds a default look from the kind and model", () => {
    const pixel = defaultDeviceLook("8F3CA19D2B7E4C10", "Pixel_7_Pro", "android");
    expect(pixel.hardwareId).toBe("8F3CA19D2B7E4C10");
    expect(pixel.nickname).toBe("Pixel 7 Pro");
    expect(pixel.icon).toBe("phone");
    expect(DEVICE_COLOR_IDS).toContain(pixel.color);

    const sw = defaultDeviceLook("4D2117C0E9A80000", undefined, "switch");
    expect(sw.nickname).toBe("Nintendo Switch");
    expect(sw.icon).toBe("switch");
    expect(sw.color).toBe("amber");
  });

  it("chooses icons for models", () => {
    expect(defaultIcon("Pixel_8", "android")).toBe("phone");
    expect(defaultIcon("Galaxy_Tab_S9", "android")).toBe("tablet");
    expect(defaultIcon("SM-X710", "android")).toBe("tablet");
    expect(defaultIcon("Android_TV", "android")).toBe("tv");
    expect(defaultIcon("Galaxy_Watch_6", "android")).toBe("watch");
    expect(defaultIcon("Odin_2", "android")).toBe("handheld");
    expect(defaultIcon("Nintendo Switch", "switch")).toBe("switch");
    expect(defaultNickname("  ", "android")).toBe("Android device");
  });

  it("picks the same default colour for the same hardware id", () => {
    expect(defaultDeviceLook("abc", "Pixel", "android").color).toBe(defaultDeviceLook("abc", "Other", "android").color);
    expect(DEVICE_COLOR_IDS).toContain(defaultDeviceLook("abc", "Pixel", "android").color);
  });

  it("shortens hardware ids for display", () => {
    expect(shortenHardwareId("8f3ca19d2b7e4c10")).toBe("8F3C...4C10");
    expect(shortenHardwareId("abc123")).toBe("ABC123");
    expect(shortenHardwareId("  ")).toBe("Unknown");
  });

  it("formats last seen times in plain words", () => {
    const now = Date.parse("2026-12-22T12:00:00.000Z");
    expect(lastSeenText("2026-12-22T11:59:40.000Z", now)).toBe("Last seen just now");
    expect(lastSeenText("2026-12-22T11:45:00.000Z", now)).toBe("Last seen 15 min ago");
    expect(lastSeenText("2026-12-22T09:00:00.000Z", now)).toBe("Last seen 3 h ago");
    expect(lastSeenText("2026-12-21T11:00:00.000Z", now)).toBe("Last seen yesterday");
    expect(lastSeenText("2026-12-19T11:00:00.000Z", now)).toBe("Last seen 3 days ago");
    expect(lastSeenText("2026-12-01T11:00:00.000Z", now)).toBe("Last seen 2026-12-01");
    expect(lastSeenText("not a date", now)).toBe("Last seen unknown");
  });

  it("validates looks and reads stored JSON tolerantly", () => {
    const look = defaultDeviceLook("R5CT1234567", "Pixel_7_Pro", "android");
    expect(deviceLookSchema.parse(look)).toEqual(look);
    expect(deviceLookSchema.safeParse({ ...look, icon: "fridge" }).success).toBe(false);
    expect(deviceLookSchema.safeParse({ ...look, nickname: "  " }).success).toBe(false);
    expect(DEVICE_ICONS).toEqual(["phone", "tablet", "switch", "handheld", "tv", "watch"]);

    const record: DeviceLookRecord = {
      ...look,
      lastSeen: "2026-12-22T12:00:00.000Z",
      serials: ["R5CT1234567", "192.168.1.5:5555"],
    };
    const text = serializeLooks([record]);
    expect(parseStoredLooks(text)).toEqual([record]);
    expect(parseStoredLooks(undefined)).toEqual([]);
    expect(parseStoredLooks("{ broken")).toEqual([]);
    expect(
      parseStoredLooks(
        JSON.stringify({
          schemaVersion: 1,
          looks: {
            good: record,
            bad: { ...record, hardwareId: "bad", icon: "fridge" },
          },
        }),
      ),
    ).toEqual([record]);
  });
});
