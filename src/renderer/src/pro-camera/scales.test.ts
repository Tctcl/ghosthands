import { describe, expect, it } from "vitest";
import {
  autoResetChange,
  bitrateOptions,
  canUseEv,
  focusFrameDuration,
  focusOutcome,
  focusOutcomeAfterClick,
  focusOutcomeLabel,
  focusStops,
  formatBitrateValue,
  formatEv,
  formatFocusDistance,
  formatZoom,
  frameRatesFor,
  isoStops,
  lensButtonLabel,
  lensButtonTitle,
  nearestStopIndex,
  shutterStops,
  stopAtIndex,
  visibleLenses,
  zoomForWheel,
} from "./scales";
import { BACK_LENSES, makeLens, makeMeasured, makeSettings } from "./fixtures";

describe("stop scales", () => {
  it("climbs ISO in stops instead of equal steps", () => {
    const lens = makeLens({ iso: [100, 6400] });
    const stops = isoStops(lens);
    expect(stops[0]).toBe(100);
    expect(stops[stops.length - 1]).toBe(6400);
    const low = stops.indexOf(100);
    const next = stops[low + 1] ?? 0;
    const far = stops[Math.min(stops.length - 1, low + 6)] ?? 0;
    expect(next - 100).toBeLessThan(far - next);
    expect(next / 100).toBeCloseTo(1.25, 2);
  });

  it("climbs shutter speeds in stops and keeps the measured value between them", () => {
    const lens = makeLens({ shutterNs: [125_000, 1_000_000_000] });
    const stops = shutterStops(lens);
    expect(stops[0]).toBe(125_000);
    expect(stops[stops.length - 1]).toBe(1_000_000_000);
    const withMeasured = shutterStops(lens, 333_333);
    expect(withMeasured).toContain(333_333);
    expect(withMeasured.length).toBe(stops.length + 1);
    expect(nearestStopIndex(withMeasured, 333_333)).toBe(withMeasured.indexOf(333_333));
  });

  it("climbs focus distances by stops from infinity to the nearest focus", () => {
    const stops = focusStops(10);
    expect(stops[0]).toBe(0);
    expect(stops[stops.length - 1]).toBe(10);
    expect(stops).toContain(0.0781);
    expect(stops.length).toBeGreaterThan(5);
    const doubles = stops.filter((value) => value > 0);
    for (let index = 1; index < doubles.length - 1; index += 1) {
      const before = doubles[index - 1] ?? 0;
      const here = doubles[index] ?? 0;
      const after = doubles[index + 1] ?? 0;
      expect(here / before).toBeCloseTo(2, 1);
      expect(after / here).toBeCloseTo(2, 1);
    }
    expect(focusStops(0)).toEqual([]);
  });

  it("inserts a measured value into the ISO stops so manual starts from there", () => {
    const lens = makeLens({ iso: [100, 1600] });
    const stops = isoStops(lens, 333);
    expect(stops).toContain(333);
    expect(stopAtIndex(stops, stops.indexOf(333))).toBe(333);
  });

  it("stops the ISO scale at 12800 with the phone's brightening included", () => {
    const stops = isoStops(makeLens({ iso: [50, 12800] }));
    expect(stops.at(-1)).toBe(12800);
    expect(stops).toContain(12800);
  });

  it("shows measured values while automatic and formats units", () => {
    const lens = makeLens();
    const settings = makeSettings();
    expect(canUseEv(settings, lens)).toBe(true);
    expect(canUseEv({ ...settings, iso: 100, shutterNs: 8_000_000 }, lens)).toBe(false);
    expect(formatFocusDistance(0)).toBe("Infinity");
    expect(formatFocusDistance(2)).toBe("50 cm");
    expect(formatFocusDistance(0.5)).toBe("2 m");
    expect(formatEv(0)).toBe("0 EV");
    expect(formatEv(0.3)).toBe("+0.3 EV");
    expect(formatEv(-1)).toBe("-1 EV");
    expect(formatZoom(1)).toBe("1x");
    expect(formatZoom(1.26)).toBe("1.3x");
    expect(formatBitrateValue(16_000_000)).toBe("16 Mb/s");
    expect(formatBitrateValue(500_000)).toBe("500 kb/s");
  });
});

describe("lens helpers", () => {
  it("labels the automatic camera Auto and the others by their factor", () => {
    const [automatic, ultra, tele, periscope] = BACK_LENSES;
    if (automatic === undefined || ultra === undefined || tele === undefined || periscope === undefined) {
      throw new Error("fixture lenses missing");
    }
    expect(lensButtonLabel(automatic, BACK_LENSES)).toBe("Auto");
    expect(lensButtonLabel(ultra, BACK_LENSES)).toBe("0.5x");
    expect(lensButtonLabel(tele, BACK_LENSES)).toBe("2x");
    expect(lensButtonLabel(periscope, BACK_LENSES)).toBe("5x");
    expect(lensButtonLabel(makeLens({ id: "0:8", automatic: false, equivalentMm: 24 }), BACK_LENSES)).toBe("1x");
    const close = makeLens({ id: "0:7", automatic: false, equivalentMm: 120, nearestFocus: 1.25 });
    expect(lensButtonTitle(close, BACK_LENSES)).toBe("5x, sharp from 80 cm");
    expect(lensButtonTitle(makeLens({ nearestFocus: 0 }), BACK_LENSES)).toBe("Auto");
  });

  it("keeps the lenses of the shown side", () => {
    const front = makeLens({ id: "1", facing: "front", automatic: true });
    const lenses = [...BACK_LENSES, front];
    expect(visibleLenses(lenses, "back")).toHaveLength(4);
    expect(visibleLenses(lenses, "front").map((lens) => lens.id)).toEqual(["1"]);
  });
});

describe("wheel zoom and automatic reset", () => {
  it("zooms in for a wheel up, out for a wheel down and stays in the lens range", () => {
    expect(zoomForWheel(1, -100, [0.5, 5])).toBeGreaterThan(1);
    expect(zoomForWheel(1, 100, [0.5, 5])).toBeLessThan(1);
    expect(zoomForWheel(4.9, -10_000, [0.5, 5])).toBe(5);
    expect(zoomForWheel(0.51, 10_000, [0.5, 5])).toBe(0.5);
  });

  it("returns exposure, focus and colour to automatic on a double click", () => {
    expect(autoResetChange()).toEqual({
      iso: "auto",
      shutterNs: "auto",
      ev: 0,
      focus: "auto",
      whiteBalance: "auto",
      lockExposure: false,
      lockWhiteBalance: false,
    });
  });
});

describe("focus frame and video options", () => {
  it("shows whether focus became sharp", () => {
    expect(focusOutcome("focused")).toBe("focused");
    expect(focusOutcome("failed")).toBe("failed");
    expect(focusOutcome("searching")).toBe("searching");
    expect(focusOutcome("idle")).toBe("searching");
    expect(focusOutcome(undefined)).toBe("searching");
    expect(focusOutcomeLabel("focused")).toBe("Sharp");
    expect(focusOutcomeLabel("failed")).toBe("Not sharp");
    expect(focusFrameDuration("searching")).toBe(4_000);
    expect(focusFrameDuration("focused")).toBe(1_200);
  });

  it("shows the focus frame searching until a measurement arrives after the click", () => {
    const before = makeMeasured({ focusState: "focused" });
    const after = makeMeasured({ focusState: "focused" });
    expect(focusOutcomeAfterClick(before, before)).toBe("searching");
    expect(focusOutcomeAfterClick(after, before)).toBe("focused");
    expect(focusOutcomeAfterClick(makeMeasured({ focusState: "failed" }), before)).toBe("failed");
    expect(focusOutcomeAfterClick(undefined, undefined)).toBe("searching");
    expect(focusOutcomeAfterClick(after, undefined)).toBe("focused");
  });

  it("offers frame rates and bitrates that include the current value", () => {
    expect(frameRatesFor(60, 30)).toEqual([15, 24, 25, 30, 48, 60]);
    expect(frameRatesFor(20, 20)).toEqual([15, 20]);
    expect(frameRatesFor(24, 30)).toEqual([15, 24]);
    expect(bitrateOptions(20_000_000)).toContain(20_000_000);
    expect(bitrateOptions(16_000_000)).toEqual([2_000_000, 4_000_000, 8_000_000, 12_000_000, 16_000_000, 24_000_000, 32_000_000, 48_000_000, 64_000_000, 100_000_000, 150_000_000, 200_000_000]);
  });
});
