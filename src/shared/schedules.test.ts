import { describe, expect, it } from "vitest";
import { describeSchedule, scheduleInputSchema, scheduleSchema } from "./schedules.js";

const base = {
  id: "11111111-1111-4111-8111-111111111111",
  macroId: "macro-1",
  enabled: true,
};

describe("schedules for every device", () => {
  it("keeps loading old phone schedules", () => {
    const old = scheduleSchema.parse({ ...base, mode: "daily", time: "07:30", serials: ["PIXEL7PRO"] });
    expect(old.serials).toEqual(["PIXEL7PRO"]);
    expect(old.devices).toBeUndefined();
    expect(describeSchedule(old)).toBe("Daily at 07:30");
  });

  it("allows devices beside serials, with serials empty", () => {
    const daily = scheduleSchema.parse({
      ...base,
      mode: "daily",
      time: "09:00",
      serials: [],
      devices: [{ slot: "shop", device: "saved:work" }],
    });
    expect(daily.devices).toEqual([{ slot: "shop", device: "saved:work" }]);
    expect(daily.serials).toEqual([]);
    const input = scheduleInputSchema.parse({
      macroId: "macro-1",
      mode: "interval",
      everyMinutes: 30,
      serials: [],
      devices: [{ slot: "notes", device: "app-1", display: "main" }],
    });
    expect(input.devices).toHaveLength(1);
  });

  it("needs at least one phone or device", () => {
    expect(scheduleSchema.safeParse({ ...base, mode: "daily", time: "07:30", serials: [] }).success).toBe(false);
    expect(scheduleInputSchema.safeParse({ macroId: "macro-1", mode: "daily", time: "07:30", serials: [] }).success).toBe(false);
  });

  it("allows at most six device choices", () => {
    const seven = Array.from({ length: 7 }, (_value, index) => ({ slot: `slot-${index}`, device: `device-${index}` }));
    expect(
      scheduleSchema.safeParse({ ...base, mode: "daily", time: "07:30", serials: [], devices: seven }).success,
    ).toBe(false);
  });
});
