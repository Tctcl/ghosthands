import { describe, expect, it } from "vitest";
import { adbSourceFrom, agentProgramFor, cleanPhoneModel, failureCodeFor, installTypeFrom, languageOf, osFamily } from "./mapping.js";

describe("failureCodeFor", () => {
  it("maps known messages to a fixed code", () => {
    expect(failureCodeFor("adb was not found. Install Android platform tools.")).toBe("adb-missing");
    expect(failureCodeFor("device unauthorized")).toBe("phone-unauthorized");
    expect(failureCodeFor("The screen server timed out")).toBe("timeout");
  });

  it("turns unknown text, and no text, into other", () => {
    expect(failureCodeFor("Could not open C:\\Users\\Anna\\Photos\\secret.jpg for Anna's phone")).toBe("other");
    expect(failureCodeFor(undefined)).toBe("other");
    expect(failureCodeFor("")).toBe("other");
  });
});

describe("platform and language", () => {
  it("names Windows 10 and 11 by build, and Linux as one family", () => {
    expect(osFamily("win32", "10.0.26220")).toBe("windows-11");
    expect(osFamily("win32", "10.0.19045")).toBe("windows-10");
    expect(osFamily("linux", "6.8.0")).toBe("linux");
    expect(osFamily("darwin", "23.0.0")).toBeUndefined();
  });

  it("keeps known languages and maps the rest to other", () => {
    expect(languageOf("de-DE")).toBe("de");
    expect(languageOf("sv-SE")).toBe("other");
    expect(languageOf(undefined)).toBe("other");
  });
});

describe("agent, install and adb labels", () => {
  it("maps client names to a program", () => {
    expect(agentProgramFor("claude-code")).toBe("claude-code");
    expect(agentProgramFor("OpenCode 1.2")).toBe("opencode");
    expect(agentProgramFor("my own tool")).toBe("other");
  });

  it("maps install types and adb sources, and leaves unknown ones out", () => {
    expect(installTypeFrom("AppImage")).toBe("appimage");
    expect(installTypeFrom("deb/rpm")).toBeUndefined();
    expect(adbSourceFrom("ADB_PATH")).toBe("adb-path-setting");
    expect(adbSourceFrom("something else")).toBe("missing");
  });
});

describe("cleanPhoneModel", () => {
  it("keeps only the allowed characters, at most 40", () => {
    expect(cleanPhoneModel("Pixel_8 Pro!!")).toBe("Pixel 8 Pro");
    expect(cleanPhoneModel("SM-S911B/DS")).toBe("SM-S911BDS");
    expect(cleanPhoneModel("x".repeat(60))).toHaveLength(40);
  });

  it("falls back to a plain label for empty text", () => {
    expect(cleanPhoneModel("  ")).toBe("Unknown phone");
    expect(cleanPhoneModel(undefined)).toBe("Unknown phone");
  });
});
