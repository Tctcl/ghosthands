import { describe, expect, it } from "vitest";
import {
  SWITCH_ONLINE_BAN_WARNING,
  SWITCH_UNSIGNED_REJECTED,
  compareSwitchVersions,
  isSafeRelativePath,
  isSafeSwitchRemotePath,
  isValidIpv4,
  switchInstallErrorMessage,
  switchIpSchema,
  switchRelativePathSchema,
  switchRemotePathSchema,
} from "./switch.js";

describe("Switch shared helpers", () => {
  it("validates IPv4 addresses and rejects host names and odd octets", () => {
    expect(isValidIpv4("192.168.1.50")).toBe(true);
    expect(isValidIpv4("0.0.0.0")).toBe(true);
    expect(switchIpSchema.parse(" 10.0.0.5 ")).toBe("10.0.0.5");
    expect(isValidIpv4("192.168.1.256")).toBe(false);
    expect(isValidIpv4("192.168.1")).toBe(false);
    expect(isValidIpv4("192.168.01.1")).toBe(false);
    expect(isValidIpv4("switch.local")).toBe(false);
    expect(switchIpSchema.safeParse("switch.local").success).toBe(false);
  });

  it("keeps remote paths absolute and free of traversal or line breaks", () => {
    expect(isSafeSwitchRemotePath("/")).toBe(true);
    expect(isSafeSwitchRemotePath("/Nintendo/Album")).toBe(true);
    expect(isSafeSwitchRemotePath("switch")).toBe(false);
    expect(isSafeSwitchRemotePath("/switch/../atmosphere")).toBe(false);
    expect(isSafeSwitchRemotePath("/switch\\evil")).toBe(false);
    expect(isSafeSwitchRemotePath("/switch\r\nDELE x")).toBe(false);
    expect(switchRemotePathSchema.safeParse("/switch/").success).toBe(false);
  });

  it("keeps relative PC paths inside the chosen folder", () => {
    expect(isSafeRelativePath("backup/save.bin")).toBe(true);
    expect(isSafeRelativePath("../outside")).toBe(false);
    expect(isSafeRelativePath("/absolute")).toBe(false);
    expect(isSafeRelativePath("folder\\file")).toBe(false);
    expect(switchRelativePathSchema.safeParse("Album/2026").success).toBe(true);
  });

  it("turns signature rejections into a plain message", () => {
    expect(switchInstallErrorMessage(new Error("Invalid NCA signature detected"))).toBe(SWITCH_UNSIGNED_REJECTED);
    expect(switchInstallErrorMessage("unsigned content is not allowed")).toBe(SWITCH_UNSIGNED_REJECTED);
    expect(switchInstallErrorMessage(new Error("Connection timed out"))).toBe("Connection timed out");
    expect(SWITCH_UNSIGNED_REJECTED).toBe(
      "The Switch rejected this file because it is not signed for this console. Ghosthands cannot install it.",
    );
    expect(SWITCH_UNSIGNED_REJECTED.endsWith("!")).toBe(false);
  });

  it("compares dotted versions and keeps the online-ban warning plain", () => {
    expect(compareSwitchVersions("1.10.0", "1.8.0")).toBeGreaterThan(0);
    expect(compareSwitchVersions("v6.2.2", "6.2.2")).toBe(0);
    expect(compareSwitchVersions("1.7.1", "1.8.0")).toBeLessThan(0);
    expect(SWITCH_ONLINE_BAN_WARNING.toLowerCase()).toContain("banned");
    expect(SWITCH_ONLINE_BAN_WARNING.endsWith("!")).toBe(false);
  });
});
