import { describe, expect, it } from "vitest";
import {
  DEFAULT_UPDATE_SETTINGS,
  canRestartUpdate,
  compareVersions,
  describeUpdateError,
  highestVersion,
  initialUpdateState,
  isCheckingOrDownloading,
  isNewerVersion,
  parseVersion,
  reduceUpdateState,
  updateCommandFor,
  updateErrorCode,
  type UpdateState,
} from "./updates.js";

const STARTED: UpdateState = reduceUpdateState(initialUpdateState("1.2.3"), {
  type: "check-started",
  at: "2026-12-22T10:00:00.000Z",
});

describe("update state", () => {
  it("starts idle with the default settings", () => {
    const state = initialUpdateState("1.2.3");
    expect(state).toEqual({
      phase: "idle",
      currentVersion: "1.2.3",
      settings: DEFAULT_UPDATE_SETTINGS,
    });
    expect(isCheckingOrDownloading(state)).toBe(false);
    expect(canRestartUpdate(state)).toBe(false);
  });

  it("moves from checking to downloading, progress and ready", () => {
    const available = reduceUpdateState(STARTED, { type: "downloading", version: "1.3.0" });
    expect(available.phase).toBe("downloading");
    expect(available.latestVersion).toBe("1.3.0");
    expect(available.progress).toBe(0);
    expect(isCheckingOrDownloading(available)).toBe(true);

    const halfway = reduceUpdateState(available, { type: "download-progress", progress: 42.6 });
    expect(halfway.progress).toBe(43);
    const clamped = reduceUpdateState(halfway, { type: "download-progress", progress: 150 });
    expect(clamped.progress).toBe(100);
    const negative = reduceUpdateState(clamped, { type: "download-progress", progress: -5 });
    expect(negative.progress).toBe(0);

    const ready = reduceUpdateState(negative, { type: "ready", version: "1.3.0" });
    expect(ready.phase).toBe("ready");
    expect(ready.progress).toBe(100);
    expect(ready.latestVersion).toBe("1.3.0");
    expect(ready.lastCheckedAt).toBe("2026-12-22T10:00:00.000Z");
    expect(canRestartUpdate(ready)).toBe(true);
    expect(isCheckingOrDownloading(ready)).toBe(false);
  });

  it("ignores download progress outside the downloading phase", () => {
    expect(reduceUpdateState(STARTED, { type: "download-progress", progress: 10 })).toBe(STARTED);
    const ready = reduceUpdateState(STARTED, { type: "ready", version: "2.0.0" });
    expect(reduceUpdateState(ready, { type: "download-progress", progress: 10 })).toBe(ready);
  });

  it("keeps managed installs on available with the package manager command", () => {
    const available = reduceUpdateState(STARTED, {
      type: "available",
      version: "2.0.0",
      managedBy: "winget",
      updateCommand: updateCommandFor("winget"),
    });
    expect(available.phase).toBe("available");
    expect(available.managedBy).toBe("winget");
    expect(available.updateCommand).toBe("winget upgrade --id Tctcl.Ghosthands -e");
    expect(available.latestVersion).toBe("2.0.0");
    expect(canRestartUpdate(available)).toBe(false);
  });

  it("shows safe errors and clears old versions", () => {
    const failed = reduceUpdateState(reduceUpdateState(STARTED, { type: "downloading", version: "2.0.0" }), {
      type: "failed",
      error: "The update check failed. Try again later.",
    });
    expect(failed.phase).toBe("error");
    expect(failed.error).toBe("The update check failed. Try again later.");
    expect(failed.latestVersion).toBeUndefined();
    expect(failed.progress).toBeUndefined();
    expect(failed.lastCheckedAt).toBe("2026-12-22T10:00:00.000Z");
  });

  it("resets idle results when settings change but keeps a download in progress", () => {
    const available = reduceUpdateState(STARTED, {
      type: "available",
      version: "2.0.0",
      managedBy: "scoop",
      updateCommand: updateCommandFor("scoop"),
    });
    const changed = reduceUpdateState(available, {
      type: "settings",
      settings: { autoCheck: false, channel: "preview" },
    });
    expect(changed.phase).toBe("idle");
    expect(changed.settings).toEqual({ autoCheck: false, channel: "preview" });
    expect(changed.latestVersion).toBeUndefined();
    expect(changed.updateCommand).toBeUndefined();

    const downloading = reduceUpdateState(STARTED, { type: "downloading", version: "2.0.0" });
    const kept = reduceUpdateState(downloading, {
      type: "settings",
      settings: { autoCheck: true, channel: "preview" },
    });
    expect(kept.phase).toBe("downloading");
    expect(kept.latestVersion).toBe("2.0.0");
    expect(kept.settings.channel).toBe("preview");
  });

  it("never allows restart while a managed install is available", () => {
    const state: UpdateState = {
      phase: "available",
      currentVersion: "1.0.0",
      settings: DEFAULT_UPDATE_SETTINGS,
      managedBy: "deb",
      updateCommand: updateCommandFor("deb"),
      latestVersion: "1.1.0",
    };
    expect(canRestartUpdate(state)).toBe(false);
  });
});

describe("versions", () => {
  it("parses and compares semantic versions", () => {
    expect(parseVersion("v1.2.3")).toEqual({ major: 1, minor: 2, patch: 3, prerelease: [] });
    expect(parseVersion("1.2.3-beta.4")).toEqual({
      major: 1,
      minor: 2,
      patch: 3,
      prerelease: ["beta", 4],
    });
    expect(parseVersion("not a version")).toBeUndefined();
    expect(parseVersion("1.2")).toBeUndefined();
    expect(compareVersions("1.2.3", "1.2.3")).toBe(0);
    expect(compareVersions("1.2.3", "1.2.4")).toBe(-1);
    expect(compareVersions("1.10.0", "1.9.9")).toBe(1);
    expect(compareVersions("1.2.3-beta.1", "1.2.3")).toBe(-1);
    expect(compareVersions("1.2.3-beta.2", "1.2.3-beta.10")).toBe(-1);
    expect(compareVersions("1.2.3-beta.1", "1.2.3-alpha.9")).toBe(1);
    expect(compareVersions("garbage", "1.0.0")).toBeUndefined();
  });

  it("finds the highest valid release version", () => {
    expect(isNewerVersion("1.2.4", "1.2.3")).toBe(true);
    expect(isNewerVersion("1.2.3", "1.2.3")).toBe(false);
    expect(isNewerVersion("1.2.3", "1.2.4")).toBe(false);
    expect(highestVersion(["v1.2.0", "bad", "1.3.0-beta.1", "1.2.9"])).toBe("1.3.0-beta.1");
    expect(highestVersion(["download", "notes"])).toBeUndefined();
  });
});

describe("package manager commands and errors", () => {
  it("gives the right update command for each manager", () => {
    expect(updateCommandFor("winget")).toBe("winget upgrade --id Tctcl.Ghosthands -e");
    expect(updateCommandFor("scoop")).toBe("scoop update ghosthands");
    expect(updateCommandFor("aur")).toBe("yay -S ghosthands-bin");
    expect(updateCommandFor("deb")).toBe("sudo apt update && sudo apt install --only-upgrade ghosthands");
    expect(updateCommandFor("rpm")).toBe("sudo dnf upgrade ghosthands");
  });

  it("maps update errors to plain text and safe log codes", () => {
    expect(describeUpdateError({ code: "ENOTFOUND" })).toBe(
      "Could not reach GitHub. Check your internet connection and try again.",
    );
    expect(describeUpdateError({ code: "NO_RELEASES" })).toBe("No release has been published yet.");
    expect(describeUpdateError({ code: "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND" })).toBe(
      "No update files were found for this channel yet.",
    );
    expect(describeUpdateError(new Error("C:\\Users\\someone\\secret path failed"))).toBe(
      "The update check failed. Try again later.",
    );
    expect(updateErrorCode({ code: "ETIMEDOUT" })).toBe("ETIMEDOUT");
    expect(updateErrorCode(new TypeError("local path"))).toBe("TypeError");
    expect(updateErrorCode("plain")).toBe("unknown error");
  });
});
