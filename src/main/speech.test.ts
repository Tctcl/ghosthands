import { describe, expect, it } from "vitest";
import { detectSpeech, findOnPath, speechCommandFor } from "./speech.js";

describe("findOnPath", () => {
  it("finds an executable in a PATH folder on Linux", () => {
    expect(findOnPath("espeak-ng", "linux", "/usr/bin:/usr/local/bin", (path) => path === "/usr/local/bin/espeak-ng")).toBe(
      "/usr/local/bin/espeak-ng",
    );
    expect(findOnPath("espeak-ng", "linux", "", () => true)).toBeUndefined();
  });

  it("checks .exe on Windows and strips quotes around PATH entries", () => {
    expect(
      findOnPath("powershell", "win32", '"C:\\Windows\\System32";C:\\Tools', (path) => path === "C:\\Windows\\System32\\powershell.exe"),
    ).toBe("C:\\Windows\\System32\\powershell.exe");
  });
});

describe("detectSpeech", () => {
  it("detects SAPI through PowerShell on Windows", () => {
    const detection = detectSpeech({
      platform: "win32",
      pathEnv: "C:\\Windows\\System32",
      exists: (path) => path.endsWith("powershell.exe"),
    });
    expect(detection.info).toEqual({ available: true, backend: "sapi" });
    expect(detection.command).toContain("powershell.exe");
  });

  it("prefers espeak-ng, then spd-say on Linux", () => {
    expect(
      detectSpeech({
        platform: "linux",
        pathEnv: "/usr/bin:/usr/local/bin",
        exists: (path) => path.endsWith("espeak-ng"),
      }).info,
    ).toEqual({ available: true, backend: "espeak-ng" });
    expect(
      detectSpeech({
        platform: "linux",
        pathEnv: "/usr/bin",
        exists: (path) => path.endsWith("spd-say"),
      }).info,
    ).toEqual({ available: true, backend: "spd-say" });
  });

  it("explains what to install when speech is missing", () => {
    const info = detectSpeech({ platform: "linux", pathEnv: "/usr/bin", exists: () => false }).info;
    expect(info.available).toBe(false);
    expect(info.backend).toBe("none");
    expect(info.reason).toContain("espeak-ng");
  });
});

describe("speechCommandFor", () => {
  it("uses a tiny static SAPI COM script and sends the text through stdin", () => {
    const spec = speechCommandFor("sapi", "powershell.exe", 'Say "hi"; remove-item x');
    expect(spec.command).toBe("powershell.exe");
    expect(spec.args[0]).toBe("-NoProfile");
    expect(spec.args).toContain("-Command");
    expect(spec.args.join(" ")).not.toContain("remove-item");
    expect(spec.input).toBe('Say "hi"; remove-item x');
  });

  it("passes text as a single argument to espeak-ng and spd-say", () => {
    expect(speechCommandFor("espeak-ng", "/usr/bin/espeak-ng", "hello there")).toEqual({
      command: "/usr/bin/espeak-ng",
      args: ["--", "hello there"],
    });
    expect(speechCommandFor("spd-say", "/usr/bin/spd-say", "hello there")).toEqual({
      command: "/usr/bin/spd-say",
      args: ["-w", "--", "hello there"],
    });
  });

  it("puts -- before text starting with a hyphen so it is not read as options", () => {
    const espeak = speechCommandFor("espeak-ng", "/usr/bin/espeak-ng", "-w --help");
    expect(espeak.args).toEqual(["--", "-w --help"]);
    expect(espeak.args.at(-2)).toBe("--");

    const spd = speechCommandFor("spd-say", "/usr/bin/spd-say", "-e boom");
    expect(spd.args).toEqual(["-w", "--", "-e boom"]);
    expect(spd.args.at(-2)).toBe("--");
  });
});
