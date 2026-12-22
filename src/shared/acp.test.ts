import { describe, expect, it } from "vitest";
import {
  classifyAdbGuard,
  extractPanelTokens,
  extractToolCommand,
  extractToolDetail,
  folderLabel,
  mergeAdbGuardResults,
  visiblePermissionOptions,
  type AcpPermissionOption,
} from "./acp.js";

function base64Utf16(text: string): string {
  let binary = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    binary += String.fromCharCode(code & 0xff, code >> 8);
  }
  return btoa(binary);
}

describe("classifyAdbGuard", () => {
  it("flags direct adb commands and reads the serial", () => {
    expect(classifyAdbGuard("adb -s emulator-5554 shell input tap 100 200")).toEqual({
      bypassesGhosthands: true,
      tools: ["adb"],
      serials: ["emulator-5554"],
    });
    expect(classifyAdbGuard("adb devices").bypassesGhosthands).toBe(true);
    expect(classifyAdbGuard("adb install app.apk").bypassesGhosthands).toBe(true);
  });

  it("flags quoted and full Windows paths to adb.exe", () => {
    const quoted = classifyAdbGuard(
      '"C:\\Users\\test\\AppData\\Local\\Android\\Sdk\\platform-tools\\adb.exe" -s R58M12 shell input tap 10 20',
    );
    expect(quoted).toEqual({ bypassesGhosthands: true, tools: ["adb"], serials: ["R58M12"] });
    expect(classifyAdbGuard("C:\\Android\\platform-tools\\adb.exe shell").bypassesGhosthands).toBe(true);
    expect(classifyAdbGuard("ADB.EXE devices").bypassesGhosthands).toBe(true);
  });

  it("flags adb through npx, sudo, env, wsl and xargs", () => {
    expect(classifyAdbGuard("npx adb shell input keyevent 3").bypassesGhosthands).toBe(true);
    expect(classifyAdbGuard("npx -y adb install app.apk").bypassesGhosthands).toBe(true);
    expect(classifyAdbGuard("sudo adb devices").bypassesGhosthands).toBe(true);
    expect(classifyAdbGuard("wsl adb devices").bypassesGhosthands).toBe(true);
    expect(classifyAdbGuard("xargs adb shell").bypassesGhosthands).toBe(true);
    expect(classifyAdbGuard("pnpm exec adb devices").bypassesGhosthands).toBe(true);
  });

  it("flags nested shell command strings", () => {
    expect(classifyAdbGuard('sh -c "adb devices"').bypassesGhosthands).toBe(true);
    expect(classifyAdbGuard("bash -lc 'adb -s emulator-5554 shell input tap 1 2'")).toEqual({
      bypassesGhosthands: true,
      tools: ["adb"],
      serials: ["emulator-5554"],
    });
    expect(classifyAdbGuard('cmd /c "adb devices"').bypassesGhosthands).toBe(true);
    expect(classifyAdbGuard("cmd.exe /c adb -s R58M shell").serials).toEqual(["R58M"]);
    expect(classifyAdbGuard('powershell -NoProfile -Command "adb -s R58M shell pm list packages"')).toEqual({
      bypassesGhosthands: true,
      tools: ["adb"],
      serials: ["R58M"],
    });
    expect(classifyAdbGuard('pwsh -c "& \'C:\\platform-tools\\adb.exe\' devices"').bypassesGhosthands).toBe(true);
    expect(classifyAdbGuard(`powershell -EncodedCommand ${base64Utf16("adb devices")}`).bypassesGhosthands).toBe(true);
  });

  it("flags fastboot and scrcpy", () => {
    expect(classifyAdbGuard("fastboot flash boot boot.img")).toEqual({
      bypassesGhosthands: true,
      tools: ["fastboot"],
      serials: [],
    });
    expect(classifyAdbGuard("fastboot -s R58M getvar all").serials).toEqual(["R58M"]);
    expect(classifyAdbGuard("scrcpy --serial R58M --window-title demo")).toEqual({
      bypassesGhosthands: true,
      tools: ["scrcpy"],
      serials: ["R58M"],
    });
    expect(classifyAdbGuard("scrcpy -s abc123")).toEqual({
      bypassesGhosthands: true,
      tools: ["scrcpy"],
      serials: ["abc123"],
    });
  });

  it("reads ANDROID_SERIAL and splits command chains", () => {
    expect(classifyAdbGuard("ANDROID_SERIAL=abc adb shell")).toEqual({
      bypassesGhosthands: true,
      tools: ["adb"],
      serials: ["abc"],
    });
    expect(classifyAdbGuard("env ANDROID_SERIAL=abc fastboot devices")).toEqual({
      bypassesGhosthands: true,
      tools: ["fastboot"],
      serials: ["abc"],
    });
    const chain = classifyAdbGuard("echo start && adb devices; fastboot devices");
    expect(chain.tools).toEqual(["adb", "fastboot"]);
    expect(classifyAdbGuard("cd /tmp && adb devices").bypassesGhosthands).toBe(true);
  });

  it("does not flag commands that only mention adb in arguments", () => {
    for (const command of [
      "echo adb",
      "git commit -m \"adb shell input tap\"",
      "npm test",
      "cat adb.log",
      "node script.js adb",
      "rg adb src",
      "code adb.md",
      "npx eslint adb.js",
      "echo fastboot scrcpy",
    ]) {
      expect(classifyAdbGuard(command).bypassesGhosthands).toBe(false);
    }
  });

  it("merges guard results without duplicates", () => {
    expect(
      mergeAdbGuardResults([
        classifyAdbGuard("adb -s a devices"),
        classifyAdbGuard("adb -s a devices"),
        classifyAdbGuard("scrcpy -s b"),
      ]),
    ).toEqual({ bypassesGhosthands: true, tools: ["adb", "scrcpy"], serials: ["a", "b"] });
  });
});

describe("ACL helper parsers", () => {
  it("hides always-allow options by default", () => {
    const options: AcpPermissionOption[] = [
      { optionId: "a", name: "Allow once", kind: "allow_once" },
      { optionId: "b", name: "Always", kind: "allow_always" },
      { optionId: "c", name: "Deny", kind: "reject_once" },
    ];
    expect(visiblePermissionOptions(options).map((option) => option.optionId)).toEqual(["a", "c"]);
    expect(visiblePermissionOptions(options, true).map((option) => option.optionId)).toEqual(["a", "b", "c"]);
  });

  it("extracts commands, details and panel tokens from raw input", () => {
    expect(extractToolCommand({ command: "npm test" })).toBe("npm test");
    expect(extractToolCommand({ command: ["bash", "-lc", "adb devices"] })).toBe("bash -lc adb devices");
    expect(extractToolCommand({ cmd: "fastboot devices" })).toBe("fastboot devices");
    expect(extractToolCommand({ cwd: "/tmp" })).toBeUndefined();
    expect(extractToolDetail({ file_path: "/tmp/app.ts" })).toBe("/tmp/app.ts");
    expect(extractToolDetail({ a: 1 })).toBe('{"a":1}');
    expect(extractPanelTokens({ input: { serial: "R58M", display: "main", nested: { device: "Pixel 7 Pro" } } })).toEqual([
      "R58M",
      "main",
      "Pixel 7 Pro",
    ]);
  });

  it("labels folders from either path separator", () => {
    expect(folderLabel("C:\\Users\\me\\ghosthands project")).toBe("ghosthands project");
    expect(folderLabel("/home/me/project/")).toBe("project");
    expect(folderLabel("")).toBeUndefined();
    expect(folderLabel(undefined)).toBeUndefined();
  });
});
