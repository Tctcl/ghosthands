import { describe, expect, it } from "vitest";
import { extractSerials, redact, truncateToUtf8Bytes } from "./redact.js";

describe("redact", () => {
  it("removes bearer tokens and gh_ tokens", () => {
    expect(redact("Authorization: Bearer abc123DEF.456-_~")).toBe("Authorization: Bearer <token>");
    expect(redact("token gh_abcdefghijklmnopqrstuvwxyz0123456789")).toBe("token gh_<token>");
    expect(redact('headers {"Authorization":"Bearer secret"}')).toBe('headers {"Authorization":"Bearer <token>"}');
  });

  it("removes PINs in key, JSON and prose forms", () => {
    expect(redact("pin=1234")).toBe("pin=<pin>");
    expect(redact('"pin":"4321"')).toBe('"pin":"<pin>"');
    expect(redact("PIN is 123456")).toBe("PIN is <pin>");
    expect(redact("passcode: ab12")).toBe("passcode: <pin>");
    expect(redact("The device is pinned.")).toBe("The device is pinned.");
  });

  it("replaces every realistic adb serial form with stable phone labels", () => {
    const adb = [
      "List of devices attached",
      "R58M1234ABCD\tdevice product:panther model:Pixel_7 device:panther transport_id:1",
      "192.168.1.40:5555\tdevice product:panther model:Pixel_7 device:panther transport_id:2",
      "adb-R58M1234ABCD-abc123._adb-tls-connect._tcp\tdevice model:Pixel_7",
      "emulator-5554\toffline",
      "adb -s FA69H1A00234 shell getprop ro.build.version.release",
    ].join("\n");
    const output = redact(adb);
    expect(output).not.toContain("R58M1234ABCD");
    expect(output).not.toContain("192.168.1.40");
    expect(output).not.toContain("emulator-5554");
    expect(output).not.toContain("FA69H1A00234");
    expect(output).toContain("phone-1\tdevice");
    expect(output).toContain("Pixel_7");
    expect(output).toContain("phone-3\tdevice model:Pixel_7");
    expect(output).toContain("phone-4\toffline");
    expect(output).toContain("-s phone-5 shell");
  });

  it("keeps the same label for repeated serials across lines when given a label map", () => {
    const labels = new Map<string, string>([["SERIAL-XYZ-1", "phone-1"]]);
    const first = redact("[scrcpy SERIAL-XYZ-1] started", { serialLabels: labels });
    const second = redact("adb -s SERIAL-XYZ-1 shell", { serialLabels: labels });
    expect(first).toContain("phone-1");
    expect(second).toContain("-s phone-1");
    expect(second).not.toContain("SERIAL-XYZ-1");
  });

  it("removes a known serial that does not match a generic pattern", () => {
    expect(redact("device abcdef connected", { knownSerials: ["abcdef"] })).toBe("device phone-1 connected");
    expect(extractSerials("device abcdef connected", ["abcdef"])).toEqual(["abcdef"]);
  });

  it("removes IPv4, IPv6 and MAC addresses", () => {
    expect(redact("from 10.0.0.5 to 127.0.0.1:47110")).toBe("from <ip> to <ip>");
    expect(redact("listen on [::1]:8080 and fe80::1 and 2001:db8::1")).toBe("listen on <ip> and <ip> and <ip>");
    expect(redact("NIC AA:BB:CC:DD:EE:FF or aa-bb-cc-dd-ee-ff")).toBe("NIC <mac> or <mac>");
    expect(redact("at 12:34:56.000Z")).toBe("at 12:34:56.000Z");
  });

  it("removes e-mail addresses and URL query strings", () => {
    expect(redact("mail alice@example.com for help")).toBe("mail <email> for help");
    expect(redact("open https://github.com/Tctcl/ghosthands/issues/new?title=secret&body=x now")).toBe(
      "open https://github.com/Tctcl/ghosthands/issues/new?<query> now",
    );
  });

  it("removes Windows and Linux home folders and user names, including escaped backslashes", () => {
    expect(redact(String.raw`C:\Users\alice\AppData\Roaming\Ghosthands\logs\app.log`)).toBe(
      String.raw`C:\Users\<user>\AppData\Roaming\Ghosthands\logs\app.log`,
    );
    expect(redact("C:\\\\Users\\\\alice\\\\AppData\\\\Ghosthands")).toBe("C:\\\\Users\\\\<user>\\\\AppData\\\\Ghosthands");
    expect(redact("C:/Users/alice/AppData/Ghosthands")).toBe("C:/Users/<user>/AppData/Ghosthands");
    expect(redact("/home/alice/.config/Ghosthands/logs/app.log")).toBe("/home/<user>/.config/Ghosthands/logs/app.log");
    expect(redact("/Users/alice/Library/Logs")).toBe("/Users/<user>/Library/Logs");
    expect(
      redact(String.raw`C:\Users\alice\AppData`, {
        homeDir: String.raw`C:\Users\alice`,
        userName: "alice",
      }),
    ).toBe("<home>\\AppData");
    expect(redact("path C:\\Users\\alice and user alice and ALICE", { userName: "alice" })).toBe(
      "path C:\\Users\\<user> and user <user> and <user>",
    );
  });

  it("removes the PC host name", () => {
    expect(redact("host DESKTOP-ABC123 ready for desktop-abc123", { hostName: "DESKTOP-ABC123" })).toBe(
      "host <host> ready for <host>",
    );
    expect(redact("desktop-abc1234", { hostName: "desktop" })).toBe("desktop-abc1234");
  });

  it("keeps the kind of adb command but not what it was given", () => {
    expect(redact("adb -s R58M1234ABCD shell input text 'it failed. secret' failed with code 1. Exception")).toBe(
      "adb shell input failed with code 1. Exception",
    );
    expect(redact("adb pair 192.168.1.40:37000 123456 failed with code 1.")).toBe("adb pair failed with code 1.");
    expect(redact("adb push C:/Temp/tax 2026.pdf /sdcard/Download/tax 2026.pdf failed.")).toBe("adb push failed.");
    expect(redact("adb: error: failed to stat remote object '/sdcard/DCIM/me and you.jpg': No such file")).toBe(
      "adb: error: failed to stat remote object '<phone path>': No such file",
    );
    expect(redact("Error: Command failed: adb.exe shell input text secret")).toBe("Error: Command failed");
  });

  it("leaves ordinary log text and versions alone", () => {
    const line = "2026-12-23T12:00:00.000Z INFO screen Scrcpy 5.1 on Pixel_7 with Android 14";
    expect(redact(line)).toBe(line);
  });

  it("truncates UTF-8 text without splitting a character", () => {
    expect(truncateToUtf8Bytes("abc", 2)).toBe("ab");
    expect(truncateToUtf8Bytes("éé", 3)).toBe("é");
    expect(truncateToUtf8Bytes("anything", 0)).toBe("");
  });
});
