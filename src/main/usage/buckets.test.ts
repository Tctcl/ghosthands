import { describe, expect, it } from "vitest";
import { countRange, firstPictureRange, phonesAtOnceRange, runLengthRange, timeSinceInstallRange } from "./buckets.js";
import { localDay, localMonth, localWeek, openFlags, parseLocalDates } from "./dates.js";

describe("buckets", () => {
  it("puts counts and times into fixed ranges", () => {
    expect(countRange(0)).toBe("0");
    expect(countRange(6)).toBe("6-20");
    expect(countRange(101)).toBe("gt-100");
    expect(runLengthRange(4 * 60_000)).toBe("1-5m");
    expect(phonesAtOnceRange(3)).toBe("2-3");
    expect(firstPictureRange(7_000)).toBe("5-15s");
    expect(timeSinceInstallRange(0)).toBe("first-day");
    expect(timeSinceInstallRange(30)).toBe("5-12-weeks");
  });
});

describe("local dates", () => {
  it("uses local calendar keys: the Monday of the week and the month", () => {
    const wednesday = new Date(2026, 11, 23, 9, 30);
    expect(localDay(wednesday)).toBe("2026-12-23");
    expect(localWeek(wednesday)).toBe("2026-12-21");
    expect(localMonth(wednesday)).toBe("2026-12");
  });

  it("reports first opens and days since install, and saves the new dates", () => {
    const first = openFlags(undefined, new Date(2026, 11, 23, 9));
    expect(first.flags).toEqual({ firstOpenToday: true, firstOpenWeek: true, firstOpenMonth: true, daysSinceInstall: 0 });

    const later = openFlags(first.next, new Date(2026, 11, 25, 9));
    expect(later.flags.firstOpenToday).toBe(true);
    expect(later.flags.firstOpenWeek).toBe(false);
    expect(later.flags.firstOpenMonth).toBe(false);
    expect(later.flags.daysSinceInstall).toBe(2);

    const again = openFlags(later.next, new Date(2026, 11, 25, 18));
    expect(again.flags.firstOpenToday).toBe(false);
  });

  it("rejects a saved file with the wrong shape", () => {
    expect(parseLocalDates({ installDay: "2026-12-01" })).toBeUndefined();
    expect(parseLocalDates({ installDay: "x", lastOpenDay: "x", lastOpenWeek: "x", lastOpenMonth: "x" })).toBeUndefined();
  });
});
