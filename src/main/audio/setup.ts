import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import {
  buildAudioSetupPlan,
  mergeLinuxAudioSnapshot,
  parseWindowsAudioOutput,
  type AudioSetupPlan,
  type WindowsAudioSnapshot,
} from "../../shared/audio.js";
import { findExecutableOnPath } from "../camera/detect.js";

/** Fixed PowerShell script. It is passed as one argument to execFile, never through a shell. */
export const WINDOWS_AUDIO_PROBE_SCRIPT = [
  "$source = @\"",
  "using System;",
  "using System.Runtime.InteropServices;",
  "namespace GhosthandsAudioProbe {",
  "  [ComImport, Guid(\"A95664D2-9614-4F35-A746-DE8DB63617E6\"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]",
  "  interface IMMDeviceEnumerator {",
  "    int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);",
  "    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);",
  "    int GetDevice(string id, out IMMDevice device);",
  "    int RegisterEndpointNotificationCallback(IntPtr client);",
  "    int UnregisterEndpointNotificationCallback(IntPtr client);",
  "  }",
  "  [ComImport, Guid(\"0BD7A1BE-7A1A-44DB-8397-CC5392387B5E\"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]",
  "  interface IMMDeviceCollection {",
  "    int GetCount(out uint count);",
  "    int Item(uint index, out IMMDevice device);",
  "  }",
  "  [ComImport, Guid(\"D666063F-1587-4E43-81F1-B948E807363F\"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]",
  "  interface IMMDevice {",
  "    int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);",
  "    int OpenPropertyStore(int stgmAccess, out IPropertyStore properties);",
  "    int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);",
  "    int GetState(out int state);",
  "  }",
  "  [ComImport, Guid(\"886d8eeb-8cf2-4446-8d02-cdba1dbdcf99\"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]",
  "  interface IPropertyStore {",
  "    int GetCount(out uint count);",
  "    int GetAt(uint index, out PROPERTYKEY key);",
  "    int GetValue(ref PROPERTYKEY key, out PROPVARIANT value);",
  "    int SetValue(ref PROPERTYKEY key, ref PROPVARIANT value);",
  "    int Commit();",
  "  }",
  "  [StructLayout(LayoutKind.Sequential)]",
  "  struct PROPERTYKEY { public Guid fmtid; public uint pid; }",
  "  [StructLayout(LayoutKind.Explicit)]",
  "  struct PROPVARIANT { [FieldOffset(0)] public short vt; [FieldOffset(8)] public IntPtr ptr; }",
  "  [ComImport, Guid(\"BCDE0395-E52F-467C-8E3D-C4579291692E\")]",
  "  class MMDeviceEnumeratorCom { }",
  "  public static class Probe {",
  "    [DllImport(\"ole32.dll\")]",
  "    private static extern int PropVariantClear(ref PROPVARIANT value);",
  "    private static PROPERTYKEY FriendlyKey() {",
  "      PROPERTYKEY key;",
  "      key.fmtid = new Guid(\"a45c254e-df1c-4efd-8020-67d146a850e0\");",
  "      key.pid = 14;",
  "      return key;",
  "    }",
  "    private static string FriendlyName(IMMDevice device) {",
  "      IPropertyStore store;",
  "      if (device.OpenPropertyStore(0, out store) != 0 || store == null) return \"\";",
  "      PROPERTYKEY key = FriendlyKey();",
  "      PROPVARIANT value;",
  "      if (store.GetValue(ref key, out value) != 0) return \"\";",
  "      string name = \"\";",
  "      try { if (value.vt == 31 && value.ptr != IntPtr.Zero) name = Marshal.PtrToStringUni(value.ptr); }",
  "      finally { PropVariantClear(ref value); }",
  "      return name == null ? \"\" : name.Replace(\"\\t\", \" \").Replace(\"\\r\", \" \").Replace(\"\\n\", \" \");",
  "    }",
  "    private static string RoleName(int role) { return role == 2 ? \"communications\" : \"console\"; }",
  "    private static string DirName(int flow) { return flow == 0 ? \"playback\" : \"recording\"; }",
  "    private static void PrintDefault(IMMDeviceEnumerator enumerator, int flow, int role) {",
  "      IMMDevice device;",
  "      if (enumerator.GetDefaultAudioEndpoint(flow, role, out device) != 0 || device == null) return;",
  "      string id; if (device.GetId(out id) != 0 || id == null) return;",
  "      Console.WriteLine(\"DEFAULT\\t\" + DirName(flow) + \"\\t\" + RoleName(role) + \"\\t\" + id + \"\\t\" + FriendlyName(device));",
  "    }",
  "    public static void Run() {",
  "      IMMDeviceEnumerator enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorCom());",
  "      int[] flows = new int[] { 0, 1 };",
  "      for (int f = 0; f < flows.Length; f++) {",
  "        int flow = flows[f];",
  "        IMMDeviceCollection collection;",
  "        if (enumerator.EnumAudioEndpoints(flow, 1, out collection) != 0 || collection == null) continue;",
  "        uint count;",
  "        if (collection.GetCount(out count) != 0) continue;",
  "        for (uint i = 0; i < count; i++) {",
  "          IMMDevice device;",
  "          if (collection.Item(i, out device) != 0 || device == null) continue;",
  "          string id; if (device.GetId(out id) != 0 || id == null) continue;",
  "          Console.WriteLine(\"ENDPOINT\\t\" + DirName(flow) + \"\\t\" + id + \"\\t\" + FriendlyName(device));",
  "        }",
  "      }",
  "      PrintDefault(enumerator, 0, 0);",
  "      PrintDefault(enumerator, 0, 2);",
  "      PrintDefault(enumerator, 1, 0);",
  "      PrintDefault(enumerator, 1, 2);",
  "    }",
  "  }",
  "}",
  "\"@",
  "Add-Type -TypeDefinition $source -Language CSharp",
  "[GhosthandsAudioProbe.Probe]::Run()",
].join("\n");

/** Runs a command with an argument array and resolves stdout. Never uses a shell. */
export interface ExecText {
  (command: string, args: readonly string[], timeoutMs?: number): Promise<string>;
}

export const execText: ExecText = (command, args, timeoutMs = 8_000) =>
  new Promise((resolve, reject) => {
    execFile(
      command,
      [...args],
      { encoding: "utf8", timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve(stdout);
          return;
        }
        const detail = stderr.trim();
        const reason =
          error.code === "ENOENT"
            ? `${command} was not found.`
            : error.killed === true
              ? `${command} timed out after ${timeoutMs} ms.`
              : `${command} failed: ${detail === "" ? error.message : detail}`;
        reject(new Error(reason, { cause: error }));
      },
    );
  });

/** Lists Windows audio endpoints and the default console and communications devices. */
export function queryWindowsAudioSnapshot(): Promise<WindowsAudioSnapshot> {
  return execText(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      WINDOWS_AUDIO_PROBE_SCRIPT,
    ],
    12_000,
  ).then(parseWindowsAudioOutput);
}

export interface AudioSetupDetectDeps {
  readonly platform: string;
  readonly pathEnv: string | undefined;
  readonly exists: (path: string) => boolean;
  readonly run?: ExecText;
  readonly windowsAudioHelper: boolean;
  readonly phoneAudioDex: boolean;
}

/** Detects audio backends and returns the safe setup plan. Never changes a device or default. */
export async function detectAudioSetup(deps: AudioSetupDetectDeps): Promise<AudioSetupPlan> {
  const run = deps.run ?? execText;
  const tools = {
    pactl: false,
    pwDump: false,
    pwCat: false,
    pacat: false,
    parec: false,
  };
  if (deps.platform === "win32") {
    try {
      const output = await run(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", WINDOWS_AUDIO_PROBE_SCRIPT],
        12_000,
      );
      const windows = parseWindowsAudioOutput(output);
      return buildAudioSetupPlan({
        platform: "win32",
        scanOk: true,
        windows,
        options: {
          windowsAudioHelper: deps.windowsAudioHelper,
          phoneAudioDex: deps.phoneAudioDex,
          tools,
        },
      });
    } catch (error) {
      return buildAudioSetupPlan({
        platform: "win32",
        scanOk: false,
        scanError: error instanceof Error ? error.message : String(error),
        options: {
          windowsAudioHelper: deps.windowsAudioHelper,
          phoneAudioDex: deps.phoneAudioDex,
          tools,
        },
      });
    }
  }
  if (deps.platform === "linux") {
    const find = (name: string) =>
      findExecutableOnPath(name, deps.pathEnv, "linux", deps.exists);
    const pactl = find("pactl");
    const pwDump = find("pw-dump");
    const pwCat = find("pw-cat");
    const pacat = find("pacat");
    const parec = find("parec");
    tools.pactl = pactl !== undefined;
    tools.pwDump = pwDump !== undefined;
    tools.pwCat = pwCat !== undefined;
    tools.pacat = pacat !== undefined;
    tools.parec = parec !== undefined;
    if (pactl === undefined) {
      return buildAudioSetupPlan({
        platform: "linux",
        scanOk: false,
        scanError: "pactl was not found on PATH.",
        options: {
          windowsAudioHelper: deps.windowsAudioHelper,
          phoneAudioDex: deps.phoneAudioDex,
          tools,
        },
      });
    }
    try {
      const [sinks, sources] = await Promise.all([
        run(pactl, ["list", "short", "sinks"]),
        run(pactl, ["list", "short", "sources"]),
      ]);
      let defaultSink: string | undefined;
      let defaultSource: string | undefined;
      try {
        defaultSink = await run(pactl, ["get-default-sink"]);
      } catch {
        // Older pactl versions do not have get-default-sink; the plan still works.
      }
      try {
        defaultSource = await run(pactl, ["get-default-source"]);
      } catch {
        // Older pactl versions do not have get-default-source; the plan still works.
      }
      let pwDumpOutput: string | undefined;
      if (pwDump !== undefined) {
        try {
          pwDumpOutput = await run(pwDump, [], 5_000);
        } catch {
          // pw-dump is optional metadata; pactl results are enough.
        }
      }
      const linux = mergeLinuxAudioSnapshot({
        sinks,
        sources,
        ...(defaultSink === undefined ? {} : { defaultSink }),
        ...(defaultSource === undefined ? {} : { defaultSource }),
        ...(pwDumpOutput === undefined ? {} : { pwDump: pwDumpOutput }),
      });
      return buildAudioSetupPlan({
        platform: "linux",
        scanOk: true,
        linux,
        options: {
          windowsAudioHelper: deps.windowsAudioHelper,
          phoneAudioDex: deps.phoneAudioDex,
          tools,
        },
      });
    } catch (error) {
      return buildAudioSetupPlan({
        platform: "linux",
        scanOk: false,
        scanError: error instanceof Error ? error.message : String(error),
        options: {
          windowsAudioHelper: deps.windowsAudioHelper,
          phoneAudioDex: deps.phoneAudioDex,
          tools,
        },
      });
    }
  }
  return buildAudioSetupPlan({
    platform: "unsupported",
    scanOk: true,
    options: {
      windowsAudioHelper: deps.windowsAudioHelper,
      phoneAudioDex: deps.phoneAudioDex,
      tools,
    },
  });
}

/** Finds the CABLE Input playback endpoint id in a Windows plan. */
export function cableInputEndpointId(plan: AudioSetupPlan): string | undefined {
  return plan.endpoints.find((endpoint) => endpoint.isCableInput)?.id;
}

export function defaultAudioProbeDeps(options: {
  readonly platform: string | undefined;
  readonly pathEnv: string | undefined;
  readonly windowsAudioHelper: boolean;
  readonly phoneAudioDex: boolean;
}): AudioSetupDetectDeps {
  return {
    platform: options.platform ?? "unsupported",
    pathEnv: options.pathEnv,
    exists: (path) => existsSync(path),
    run: execText,
    windowsAudioHelper: options.windowsAudioHelper,
    phoneAudioDex: options.phoneAudioDex,
  };
}
