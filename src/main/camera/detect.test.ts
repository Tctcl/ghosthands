import { describe, expect, it } from "vitest";
import { CAMERA_GUIDE_URL } from "../../shared/camera.js";
import {
  detectVbCableFromNames,
  evaluateLinuxCamera,
  ffmpegV4l2Args,
  findExecutableOnPath,
  findGhosthandsVideoDevice,
  parsePactlModuleId,
  parseVbCableOutput,
  pipeWireAudioAvailability,
  pipeWireSinkArgs,
  pipeWireSinkId,
  pipeWireUnloadArgs,
  selectPipeWireTool,
  splitPathList,
} from "./detect.js";

describe("PATH lookup", () => {
  it("splits PATH with the right delimiter for each OS", () => {
    expect(splitPathList("/usr/bin:/usr/local/bin::", "linux")).toEqual(["/usr/bin", "/usr/local/bin"]);
    expect(splitPathList('C:\\Windows;"C:\\Program Files\\ffmpeg";', "win32")).toEqual([
      "C:\\Windows",
      "C:\\Program Files\\ffmpeg",
    ]);
  });

  it("finds ffmpeg on Linux PATH", () => {
    const found = findExecutableOnPath(
      "ffmpeg",
      "/usr/local/bin:/usr/bin",
      "linux",
      (candidate) => candidate === "/usr/bin/ffmpeg",
    );
    expect(found).toBe("/usr/bin/ffmpeg");
  });

  it("finds ffmpeg.exe on Windows PATH", () => {
    const found = findExecutableOnPath(
      "ffmpeg",
      "C:\\Tools;C:\\ffmpeg\\bin",
      "win32",
      (candidate) => candidate === "C:\\ffmpeg\\bin\\ffmpeg.exe",
    );
    expect(found).toBe("C:\\ffmpeg\\bin\\ffmpeg.exe");
    expect(findExecutableOnPath("ffmpeg", undefined, "linux", () => true)).toBeUndefined();
    expect(findExecutableOnPath("ffmpeg", "/usr/bin", "linux", () => false)).toBeUndefined();
  });
});

describe("VB-Cable detection", () => {
  const sample = `CABLE Input (VB-Audio Virtual Cable)
Realtek High Definition Audio
CABLE Output (VB-Audio Virtual Cable)
Microphone Array (Realtek)
`;
  it("finds CABLE Input and CABLE Output in Windows sound device names", () => {
    const found = parseVbCableOutput(sample);
    expect(found.cableInput).toBe(true);
    expect(found.cableOutput).toBe(true);
    expect(found.names).toHaveLength(4);
  });

  it("reports missing cable devices when only other sound devices exist", () => {
    const found = detectVbCableFromNames(["Realtek Audio", "Speakers", "  "]);
    expect(found.cableInput).toBe(false);
    expect(found.cableOutput).toBe(false);
  });

  it("matches casing and spacing variants", () => {
    expect(detectVbCableFromNames(["cable_input"]).cableInput).toBe(true);
    expect(detectVbCableFromNames(["CABLE  Input"]).cableInput).toBe(true);
  });
});

describe("Linux v4l2loopback detection", () => {
  const devices = [
    { index: 0, name: "Integrated Camera" },
    { index: 10, name: "Ghosthands" },
  ];

  it("finds the device labelled Ghosthands", () => {
    expect(findGhosthandsVideoDevice(devices)).toBe("/dev/video10");
    expect(findGhosthandsVideoDevice([{ index: 0, name: "Integrated Camera" }])).toBeUndefined();
  });

  it("reports missing ffmpeg with the guide link", () => {
    const result = evaluateLinuxCamera({ ffmpegPath: undefined, moduleLoaded: true, devices });
    expect(result.availability.available).toBe(false);
    expect(result.availability.reason).toMatch(/ffmpeg/);
    expect(result.availability.guideUrl).toBe(CAMERA_GUIDE_URL);
  });

  it("reports a module that is not loaded", () => {
    const result = evaluateLinuxCamera({ ffmpegPath: "/usr/bin/ffmpeg", moduleLoaded: false, devices });
    expect(result.availability.available).toBe(false);
    expect(result.availability.reason).toMatch(/v4l2loopback is not loaded/);
    expect(result.availability.guideUrl).toBe(CAMERA_GUIDE_URL);
  });

  it("reports a loaded module without a Ghosthands device", () => {
    const result = evaluateLinuxCamera({
      ffmpegPath: "/usr/bin/ffmpeg",
      moduleLoaded: true,
      devices: [{ index: 0, name: "Integrated Camera" }],
    });
    expect(result.availability.available).toBe(false);
    expect(result.availability.reason).toMatch(/card_label=Ghosthands/);
  });

  it("is available when ffmpeg and a Ghosthands device exist", () => {
    const result = evaluateLinuxCamera({ ffmpegPath: "/usr/bin/ffmpeg", moduleLoaded: true, devices });
    expect(result.availability).toEqual({ available: true, backend: "v4l2loopback" });
    expect(result.device).toBe("/dev/video10");
    expect(result.ffmpegPath).toBe("/usr/bin/ffmpeg");
  });

  it("prefers the device labelled with the selected phone's name", () => {
    const named = [
      { index: 10, name: "Ghosthands Camera (Pixel 7 Pro)" },
      { index: 11, name: "Ghosthands Camera (Pixel 8)" },
    ];
    expect(findGhosthandsVideoDevice(named, "Ghosthands Camera (Pixel 8)")).toBe("/dev/video11");
    expect(findGhosthandsVideoDevice(named, "Ghosthands Camera (Pixel 9)")).toBe("/dev/video10");
    const result = evaluateLinuxCamera({
      ffmpegPath: "/usr/bin/ffmpeg",
      moduleLoaded: true,
      devices: named,
      label: "Ghosthands Camera (Pixel 8)",
    });
    expect(result.device).toBe("/dev/video11");
  });

  it("shows the phone's card_label in the modprobe hint when it is missing", () => {
    const result = evaluateLinuxCamera({
      ffmpegPath: "/usr/bin/ffmpeg",
      moduleLoaded: true,
      devices: [{ index: 0, name: "Integrated Camera" }],
      label: "Ghosthands Camera (Pixel 7 Pro)",
    });
    expect(result.availability.available).toBe(false);
    expect(result.availability.reason).toContain('card_label="Ghosthands Camera (Pixel 7 Pro)"');
  });
});

describe("ffmpeg arguments", () => {
  it("builds an argument array for raw NV12 frames", () => {
    const args = ffmpegV4l2Args({ width: 1280, height: 720, fps: 30, pixelFormat: "nv12" }, "/dev/video10");
    expect(args).toContain("rawvideo");
    expect(args).toContain("nv12");
    expect(args).toContain("1280x720");
    expect(args).toContain("v4l2");
    expect(args).toContain("/dev/video10");
    expect(args.at(-1)).toBe("/dev/video10");
  });

  it("builds an argument array for an H.264 stream", () => {
    const args = ffmpegV4l2Args({ width: 1920, height: 1080, fps: 60, pixelFormat: "h264" }, "/dev/video10");
    expect(args).toContain("h264");
    expect(args).toContain("pipe:0");
    expect(args).toContain("/dev/video10");
    expect(args).not.toContain("rawvideo");
  });
});

describe("PipeWire detection", () => {
  it("prefers pw-cat and falls back to pactl", () => {
    expect(selectPipeWireTool({ pwCat: "/usr/bin/pw-cat", pactl: "/usr/bin/pactl" })).toBe("pw-cat");
    expect(selectPipeWireTool({ pactl: "/usr/bin/pactl" })).toBe("pactl");
    expect(selectPipeWireTool({})).toBeUndefined();
  });

  it("builds spawn arguments for pw-cat streaming", () => {
    expect(pipeWireSinkArgs("pw-cat")).toEqual([
      "--playback",
      "--raw",
      "--format=s16",
      "--rate=48000",
      "--channels=2",
      "--target=ghosthands_mic",
    ]);
  });

  it("builds spawn arguments for a pactl null sink and unloads it later", () => {
    expect(pipeWireSinkArgs("pactl")).toEqual([
      "load-module",
      "module-null-sink",
      "sink_name=ghosthands_mic",
      "sink_properties=device.description=Ghosthands_Microphone",
    ]);
    expect(parsePactlModuleId("42\n")).toBe("42");
    expect(parsePactlModuleId("Failure: no such thing\n")).toBeUndefined();
    expect(pipeWireUnloadArgs("42")).toEqual(["unload-module", "42"]);
  });

  it("names the PipeWire sink after the phone and passes the format options", () => {
    expect(pipeWireSinkId("Ghosthands Microphone (Pixel 7 Pro)")).toEqual({
      nodeName: "ghosthands_mic_pixel_7_pro",
      description: "Ghosthands Microphone (Pixel 7 Pro)",
    });
    expect(
      pipeWireSinkArgs("pw-cat", {
        sampleRate: 44_100,
        channels: 1,
        bufferMs: 40,
        name: "Ghosthands Microphone (Pixel 7 Pro)",
      }),
    ).toEqual([
      "--playback",
      "--raw",
      "--format=s16",
      "--rate=44100",
      "--channels=1",
      "--target=ghosthands_mic_pixel_7_pro",
      "--latency=40",
    ]);
    expect(
      pipeWireSinkArgs("pactl", { name: "Ghosthands Microphone (Pixel 7 Pro)" }),
    ).toEqual([
      "load-module",
      "module-null-sink",
      "sink_name=ghosthands_mic_pixel_7_pro",
      "sink_properties=device.description=Ghosthands Microphone (Pixel 7 Pro)",
    ]);
  });

  it("reports missing PipeWire tools with the guide link", () => {
    const missing = pipeWireAudioAvailability({});
    expect(missing.available).toBe(false);
    expect(missing.reason).toMatch(/pw-cat and pactl/);
    expect(missing.guideUrl).toBe(CAMERA_GUIDE_URL);
    expect(pipeWireAudioAvailability({ pwCat: "/usr/bin/pw-cat" })).toEqual({
      available: true,
      backend: "pipewire",
    });
  });
});
