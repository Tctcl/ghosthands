import { describe, expect, it } from "vitest";
import { buildCameraRegisterArgs, helperDllFor, registerWindowsCameraHelper } from "./register.js";

describe("camera helper registration", () => {
  it("builds PowerShell Start-Process arguments with the helper path escaped", () => {
    const args = buildCameraRegisterArgs("C:\\Program Files\\O'Neil\\ghosthands-camera-helper.exe");
    expect(args.slice(0, 3)).toEqual(["-NoProfile", "-NonInteractive", "-Command"]);
    const script = args[3] ?? "";
    expect(script).toContain("Start-Process -FilePath 'C:\\Program Files\\O''Neil\\ghosthands-camera-helper.exe'");
    expect(script).toContain("-ArgumentList 'register' -Verb RunAs -Wait");
  });

  it("points at the DLL next to the helper executable", () => {
    expect(helperDllFor("C:\\apps\\Ghosthands\\resources\\camera-helper\\ghosthands-camera-helper.exe")).toBe(
      "C:\\apps\\Ghosthands\\resources\\camera-helper\\ghosthands_camera_helper.dll",
    );
  });

  it("runs only on Windows when the helper and DLL exist", async () => {
    const calls: { file: string; args: readonly string[] }[] = [];
    const helperPath = "C:\\apps\\Ghosthands\\ghosthands-camera-helper.exe";
    const result = await registerWindowsCameraHelper({
      platform: "win32",
      helperPath,
      exists: (path) => path === helperPath || path.endsWith("ghosthands_camera_helper.dll"),
      run: async (file, args) => {
        calls.push({ file, args });
      },
    });
    expect(result).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.file).toBe("powershell.exe");

    expect(
      await registerWindowsCameraHelper({
        platform: "linux",
        helperPath: "/usr/bin/ghosthands",
        exists: () => true,
      }),
    ).toEqual({ ok: false, error: "The virtual camera registration is only needed on Windows." });

    expect(
      await registerWindowsCameraHelper({
        platform: "win32",
        helperPath,
        exists: () => false,
      }),
    ).toEqual({
      ok: false,
      error:
        "The Windows camera helper was not found. Reinstall Ghosthands, or build native/camera-helper with cargo build --release.",
    });
  });

  it("asks for administrator approval in plain words when elevation fails", async () => {
    const helperPath = "C:\\apps\\Ghosthands\\ghosthands-camera-helper.exe";
    const result = await registerWindowsCameraHelper({
      platform: "win32",
      helperPath,
      exists: () => true,
      run: async () => {
        throw new Error('The operation was canceled by the user. C:\\Users\\me');
      },
    });
    expect(result).toEqual({
      ok: false,
      error:
        'Registering the camera needs administrator approval. Click the button again and approve the Windows prompt. If it still fails, run "ghosthands-camera-helper register" from an administrator command prompt.',
    });
  });
});
