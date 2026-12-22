import { describe, expect, it, vi } from "vitest";
import { cableInputEndpointId, detectAudioSetup, type ExecText } from "./setup.js";

const WINDOWS_OUTPUT = [
  "ENDPOINT\tplayback\t{spk}\tSpeakers (Realtek(R) Audio)",
  "ENDPOINT\tplayback\t{cable-in}\tCABLE Input (VB-Audio Virtual Cable)",
  "ENDPOINT\trecording\t{mic}\tMicrophone Array",
  "ENDPOINT\trecording\t{cable-out}\tCABLE Output (VB-Audio Virtual Cable)",
  "DEFAULT\tplayback\tconsole\t{spk}\tSpeakers (Realtek(R) Audio)",
  "DEFAULT\tplayback\tcommunications\t{spk}\tSpeakers (Realtek(R) Audio)",
  "DEFAULT\trecording\tconsole\t{mic}\tMicrophone Array",
  "DEFAULT\trecording\tcommunications\t{mic}\tMicrophone Array",
].join("\n");

function linuxTestToolExists(path: string): boolean {
  return ["/usr/bin/pactl", "/usr/bin/pw-dump", "/usr/bin/pw-cat", "/usr/bin/parec"].includes(path);
}

describe("detectAudioSetup", () => {
  it("runs a fixed PowerShell script with an argument array on Windows", async () => {
    const run = vi.fn<ExecText>(async () => WINDOWS_OUTPUT);
    const plan = await detectAudioSetup({
      platform: "win32",
      pathEnv: undefined,
      exists: () => false,
      run,
      windowsAudioHelper: true,
      phoneAudioDex: true,
    });
    expect(run).toHaveBeenCalledTimes(1);
    const call = run.mock.calls[0];
    expect(call?.[0]).toBe("powershell.exe");
    expect(call?.[1]).toContain("-NoProfile");
    expect(call?.[1]?.some((arg) => arg.includes("GhosthandsAudioProbe"))).toBe(true);
    expect(call?.[1]?.join(" ")).not.toMatch(/[;&|]\\s*Invoke/);
    expect(plan.scanOk).toBe(true);
    expect(plan.exists.cableInstalled).toBe(true);
    expect(plan.cableInUseAsDefault).toBe(false);
    expect(plan.ready).toEqual({ phoneMic: true, phoneSpeaker: true });
    expect(cableInputEndpointId(plan)).toBe("{cable-in}");
  });

  it("returns a plan with notes when the Windows probe fails", async () => {
    const run = vi.fn<ExecText>(async () => {
      throw new Error("powershell.exe is not available.");
    });
    const plan = await detectAudioSetup({
      platform: "win32",
      pathEnv: undefined,
      exists: () => false,
      run,
      windowsAudioHelper: false,
      phoneAudioDex: false,
    });
    expect(plan.scanOk).toBe(false);
    expect(plan.scanError).toContain("powershell.exe");
    expect(plan.notes.join(" ")).toContain("Could not read the Windows sound devices");
    expect(plan.willNotTouch).toContain("The Windows default playback and recording devices.");
  });

  it("reads pactl lists, defaults and pw-dump on Linux", async () => {
    const calls: string[][] = [];
    const run = vi.fn<ExecText>(async (_command, args) => {
      calls.push([...args]);
      if (args[0] === "list" && args[2] === "sinks") {
        return "0\talsa_output.speakers\tPipeWire\ts16le 2ch 48000Hz\tRUNNING\n";
      }
      if (args[0] === "list" && args[2] === "sources") {
        return "0\talsa_output.speakers.monitor\tPipeWire\ts16le 2ch 48000Hz\tRUNNING\n";
      }
      if (args.join(" ") === "get-default-sink") return "alsa_output.speakers\n";
      if (args.join(" ") === "get-default-source") return "alsa_output.speakers.monitor\n";
      if (args.length === 0) return "[]";
      return "";
    });
    const plan = await detectAudioSetup({
      platform: "linux",
      pathEnv: "/usr/bin",
      exists: linuxTestToolExists,
      run,
      windowsAudioHelper: false,
      phoneAudioDex: true,
    });
    expect(plan.scanOk).toBe(true);
    expect(plan.linux?.defaultSink).toBe("alsa_output.speakers");
    expect(plan.exists.tools).toMatchObject({ pactl: true, pwCat: true, parec: true, pacat: false });
    expect(plan.ready).toEqual({ phoneMic: true, phoneSpeaker: true });
    expect(calls.some((args) => args[0] === "get-default-sink")).toBe(true);
  });

  it("explains missing pactl on Linux without running commands", async () => {
    const run = vi.fn<ExecText>(async () => "");
    const plan = await detectAudioSetup({
      platform: "linux",
      pathEnv: "/usr/bin",
      exists: () => false,
      run,
      windowsAudioHelper: false,
      phoneAudioDex: false,
    });
    expect(run).not.toHaveBeenCalled();
    expect(plan.scanOk).toBe(false);
    expect(plan.notes.join(" ")).toContain("pactl was not found");
  });

  it("returns an unsupported plan on other systems", async () => {
    const plan = await detectAudioSetup({
      platform: "darwin",
      pathEnv: "/usr/bin",
      exists: () => false,
      run: async () => "",
      windowsAudioHelper: false,
      phoneAudioDex: false,
    });
    expect(plan.platform).toBe("unsupported");
    expect(plan.ready).toEqual({ phoneMic: false, phoneSpeaker: false });
    expect(plan.willNotTouch).toEqual(["This system's audio settings."]);
  });
});
