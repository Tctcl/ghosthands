import { describe, expect, it } from "vitest";
import { scheduleInputSchema, scheduleSchema } from "./schedules.js";

describe("schedules', devices", () => {
  it("keeps old schedule files with serials loading", () => {
    const old = scheduleSchema.parse({
      id: "8a2f9a9a-1c40-4d4e-9e8e-40c1f5f9d111",
      macroId: "m1",
      mode: "daily",
      time: "07:30",
      serials: ["SERIAL1"],
      enabled: true,
    });
    expect(old.serials).toEqual(["SERIAL1"]);
    expect(old.devices).toBeUndefined();
  });

  it("takes devices beside an empty serials list, and serials may stay empty", () => {
    const parsed = scheduleSchema.parse({
      id: "8a2f9a9a-1c40-4d4e-9e8e-40c1f5f9d111",
      macroId: "m1",
      mode: "interval",
      everyMinutes: 15,
      serials: [],
      devices: [{ slot: "phone", device: "SERIAL1", display: "main" }],
      enabled: true,
    });
    expect(parsed.devices).toEqual([{ slot: "phone", device: "SERIAL1", display: "main" }]);
    expect(parsed.serials).toEqual([]);
  });

  it("requires a phone or a device choice", () => {
    expect(
      scheduleSchema.safeParse({
        id: "8a2f9a9a-1c40-4d4e-9e8e-40c1f5f9d111",
        macroId: "m1",
        mode: "daily",
        time: "07:30",
        serials: [],
        enabled: true,
      }).success,
    ).toBe(false);
    expect(
      scheduleInputSchema.safeParse({
        macroId: "m1",
        mode: "daily",
        time: "07:30",
        devices: [{ slot: "phone", device: "SERIAL1" }],
      }).success,
    ).toBe(true);
    expect(
      scheduleInputSchema.safeParse({
        macroId: "m1",
        mode: "interval",
        everyMinutes: 5,
        serials: ["SERIAL1"],
        devices: [{ slot: "phone", device: "SERIAL1" }],
      }).success,
    ).toBe(true);
  });
});
