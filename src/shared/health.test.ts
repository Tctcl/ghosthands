import { describe, expect, it } from "vitest";
import {
  HIGH_TEMPERATURE_CELSIUS,
  LOW_BATTERY_PERCENT,
  isHighTemperature,
  isLowBattery,
} from "./health.js";

describe("health warnings", () => {
  it("warns for a low battery at or below the threshold", () => {
    expect(isLowBattery({ battery: { level: LOW_BATTERY_PERCENT } })).toBe(true);
    expect(isLowBattery({ battery: { level: 10 } })).toBe(true);
    expect(isLowBattery({ battery: { level: LOW_BATTERY_PERCENT + 1 } })).toBe(false);
    expect(isLowBattery({ battery: {} })).toBe(false);
  });

  it("warns for a hot battery at or above the threshold", () => {
    expect(isHighTemperature({ battery: { temperatureCelsius: HIGH_TEMPERATURE_CELSIUS } })).toBe(true);
    expect(isHighTemperature({ battery: { temperatureCelsius: 44.5 } })).toBe(true);
    expect(isHighTemperature({ battery: { temperatureCelsius: HIGH_TEMPERATURE_CELSIUS - 0.1 } })).toBe(false);
    expect(isHighTemperature({ battery: {} })).toBe(false);
  });
});
