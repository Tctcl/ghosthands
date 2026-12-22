import { describe, expect, it } from "vitest";
import {
  HOMEBREW_MODE_EXPLANATION,
  hasTitleTakeoverKey,
  mergeHomebrewOverrideConfig,
  parseHblConfig,
} from "./homebrew.js";

describe("Switch homebrew menu config", () => {
  it("recognizes the title takeover key in [hbl_config]", () => {
    expect(hasTitleTakeoverKey("[hbl_config]\noverride_any_app=true\noverride_any_app_key=R\n")).toBe(true);
    expect(hasTitleTakeoverKey("[hbl_config]\noverride_key=R\n")).toBe(true);
    expect(hasTitleTakeoverKey("[hbl_config]\noverride_any_app=true\noverride_any_app_key=!R\n")).toBe(false);
    expect(hasTitleTakeoverKey("[hbl_config]\noverride_any_app=false\noverride_any_app_key=R\n")).toBe(false);
    expect(hasTitleTakeoverKey(undefined)).toBe(false);
    expect(parseHblConfig("[other]\noverride_key=R\n[hbl_config]\noverride_key=R\n").get("override_key")).toBe("R");
  });

  it("writes or repairs override_config.ini without dropping other sections", () => {
    expect(mergeHomebrewOverrideConfig(undefined)).toBe("[hbl_config]\noverride_any_app=true\noverride_any_app_key=R\n");
    const existing = "[hbl_config]\noverride_any_app=false\noverride_key=!R\n\n[default_config]\noverride_key=!L\n";
    const merged = mergeHomebrewOverrideConfig(existing);
    expect(hasTitleTakeoverKey(merged)).toBe(true);
    expect(merged).toContain("override_any_app=true");
    expect(merged).toContain("override_key=R");
    expect(merged).toContain("[default_config]\noverride_key=!L");
    const appended = mergeHomebrewOverrideConfig("[default_config]\ncheat_enable_key=!L\n");
    expect(hasTitleTakeoverKey(appended)).toBe(true);
    expect(appended).toContain("[default_config]");
  });

  it("explains applet mode and full-memory mode in plain words", () => {
    expect(HOMEBREW_MODE_EXPLANATION).toContain("Album");
    expect(HOMEBREW_MODE_EXPLANATION).toContain("applet mode");
    expect(HOMEBREW_MODE_EXPLANATION).toContain("full-memory mode");
    expect(HOMEBREW_MODE_EXPLANATION.endsWith("!")).toBe(false);
  });
});
