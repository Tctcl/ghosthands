import { describe, expect, it } from "vitest";
import { earlyEnvSetting, earlySettingEnabled, earlyVariableReason, needsEarlyRestart } from "./early.js";

describe("early controls helpers", () => {
  it("only lets 1 and 0 decide", () => {
    expect(earlyEnvSetting("1")).toBe("on");
    expect(earlyEnvSetting("0")).toBe("off");
    expect(earlyEnvSetting("true")).toBeUndefined();
    expect(earlyEnvSetting(undefined)).toBeUndefined();
  });

  it("turns a feature on from the switch or 1, and off from 0", () => {
    expect(earlySettingEnabled(undefined, false)).toBe(false);
    expect(earlySettingEnabled(undefined, true)).toBe(true);
    expect(earlySettingEnabled("on", false)).toBe(true);
    expect(earlySettingEnabled("off", true)).toBe(false);
  });

  it("says why a switch is fixed by a variable", () => {
    expect(earlyVariableReason("GHOSTHANDS_BROWSER", "on")).toBe(
      "Fixed on by GHOSTHANDS_BROWSER=1. Unset it to use the switch.",
    );
    expect(earlyVariableReason("GHOSTHANDS_DESKTOP", "off")).toBe(
      "Fixed off by GHOSTHANDS_DESKTOP=0. Unset it to use the switch.",
    );
    expect(earlyVariableReason("GHOSTHANDS_BROWSER", undefined)).toBeUndefined();
  });

  it("asks for a restart only when a saved switch differs and no variable decides", () => {
    expect(needsEarlyRestart(true, { running: false, fixed: false, reason: undefined })).toBe(true);
    expect(needsEarlyRestart(false, { running: false, fixed: false, reason: undefined })).toBe(false);
    expect(
      needsEarlyRestart(true, {
        running: false,
        fixed: true,
        reason: "Fixed off by GHOSTHANDS_BROWSER=0. Unset it to use the switch.",
      }),
    ).toBe(false);
  });
});
