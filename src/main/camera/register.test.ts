import { describe, expect, it } from "vitest";
import { registerWindowsCameraHelper } from "./register.js";

describe("camera helper registration", () => {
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
    expect(calls).toEqual([{ file: helperPath, args: ["register"] }]);

    expect(
      await registerWindowsCameraHelper({
        platform: "linux",
        helperPath: "/usr/bin/ghosthands",
        exists: () => true,
      }),
    ).toEqual({ ok: false, error: "Only Windows needs the virtual camera to be added." });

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

  it("says what to do when Windows refuses", async () => {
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
        "Windows did not accept the virtual camera. Restart Ghosthands, then try again.",
    });
  });
});
