import { describe, expect, it } from "vitest";
import {
  DEFAULT_VIDEO_OPTIONS,
  cameraShellArgs,
  parseForwardPort,
  randomScid,
  serverShellArgs,
  socketName,
} from "./server.js";

describe("server helpers", () => {
  it("names the socket with the scid as 8 hex digits", () => {
    expect(socketName(0x1a2b)).toBe("scrcpy_00001a2b");
  });

  it("keeps random scids within 31 bits", () => {
    for (let i = 0; i < 100; i++) {
      const scid = randomScid();
      expect(scid).toBeGreaterThanOrEqual(0);
      expect(scid).toBeLessThan(0x80000000);
    }
  });

  it("builds the server command with the pinned version first", () => {
    const args = serverShellArgs("5.1", 0xabc, DEFAULT_VIDEO_OPTIONS);
    expect(args.slice(0, 6)).toEqual([
      "CLASSPATH=/data/local/tmp/ghosthands-scrcpy-server.jar",
      "app_process",
      "/",
      "com.genymobile.scrcpy.Server",
      "5.1",
      "scid=00000abc",
    ]);
    expect(args).toContain("tunnel_forward=true");
    expect(args).toContain("audio=false");
    expect(args).toContain("max_size=1920");
  });

  it("adds new_display=WIDTHxHEIGHT/DPI for a room virtual display", () => {
    const args = serverShellArgs("5.1", 0xabc, DEFAULT_VIDEO_OPTIONS, {
      newDisplay: { width: 1080, height: 1920, dpi: 320 },
    });
    expect(args).toContain("new_display=1080x1920/320");
    expect(args).not.toContain("power_off_on_close=true");
    expect(args).not.toContain("vd_system_decorations=false");
    const room = serverShellArgs("5.1", 0xabc, DEFAULT_VIDEO_OPTIONS, {
      newDisplay: { width: 1080, height: 1920, dpi: 320 },
      opensApp: true,
    });
    expect(room).toContain("vd_system_decorations=false");
    const direct = serverShellArgs("5.1", 0xabc, DEFAULT_VIDEO_OPTIONS, { width: 720, height: 1280, dpi: 240 });
    expect(direct).toContain("new_display=720x1280/240");
  });

  it("keeps the phone screen off and mirrors a physical display id when asked", () => {
    const off = serverShellArgs("5.1", 0xabc, DEFAULT_VIDEO_OPTIONS, { keepScreenOff: true });
    expect(off).toContain("power_off_on_close=true");
    expect(off.join(" ")).not.toContain("display_id=");
    const external = serverShellArgs("5.1", 0xabc, DEFAULT_VIDEO_OPTIONS, { displayId: 2 });
    expect(external).toContain("display_id=2");
    expect(external).not.toContain("power_off_on_close=true");
    const main = serverShellArgs("5.1", 0xabc, DEFAULT_VIDEO_OPTIONS, { displayId: 0 });
    expect(main.join(" ")).not.toContain("display_id=");
    const virtual = serverShellArgs("5.1", 0xabc, DEFAULT_VIDEO_OPTIONS, {
      newDisplay: { width: 720, height: 1280, dpi: 240 },
      displayId: 2,
    });
    expect(virtual).toContain("new_display=720x1280/240");
    expect(virtual.join(" ")).not.toContain("display_id=");
  });

  it("reads the port adb forward picked", () => {
    expect(parseForwardPort("27183\n")).toBe(27183);
    expect(() => parseForwardPort("")).toThrow(/no port/);
    expect(() => parseForwardPort("error: device offline")).toThrow(/no port/);
  });

  it("builds a camera-only, audio-only or combined session command", () => {
    const video = cameraShellArgs("5.1", 0xabc, {
      cameraFacing: "front",
      cameraSize: "1280x720",
      cameraFps: 30,
      audio: false,
    });
    expect(video).toContain("video_source=camera");
    expect(video).toContain("camera_fps=30");
    expect(video).toContain("control=false");
    expect(video).toContain("audio=false");

    const audioOnly = cameraShellArgs("5.1", 0xabc, {
      cameraFacing: "back",
      cameraFps: 30,
      video: false,
      audio: true,
      audioSource: "output",
    });
    expect(audioOnly).toContain("video=false");
    expect(audioOnly).toContain("audio=true");
    expect(audioOnly).toContain("audio_source=output");
    expect(audioOnly).not.toContain("audio_dup=true");
    expect(audioOnly).toContain("audio_codec=raw");
    expect(audioOnly).not.toContain("video_source=camera");
    expect(audioOnly).not.toContain("camera_facing=back");
    expect(audioOnly.some((arg) => arg.startsWith("video_bit_rate="))).toBe(false);
  });
});
