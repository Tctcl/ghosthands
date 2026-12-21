import { posix, win32 } from "node:path";
import { CAMERA_GUIDE_URL, type Availability } from "../../shared/camera.js";
import type { AudioFormat, VideoFormat } from "./backend.js";

/** Splits PATH on the platform's delimiter, dropping empty entries and surrounding quotes. */
export function splitPathList(pathValue: string, platform: string): string[] {
  const delimiter = platform === "win32" ? ";" : ":";
  return pathValue
    .split(delimiter)
    .map((entry) => entry.trim().replace(/^"(.*)"$/, "$1"))
    .filter((entry) => entry !== "");
}

/** Finds a command on PATH without running a shell. Returns the full path or undefined. */
export function findExecutableOnPath(
  command: string,
  pathValue: string | undefined,
  platform: string,
  exists: (path: string) => boolean,
): string | undefined {
  if (pathValue === undefined) return undefined;
  const paths = platform === "win32" ? win32 : posix;
  const names =
    platform === "win32"
      ? command.toLowerCase().endsWith(".exe")
        ? [command]
        : [`${command}.exe`, command]
      : [command];
  for (const dir of splitPathList(pathValue, platform)) {
    for (const name of names) {
      const candidate = paths.join(dir, name);
      if (exists(candidate)) return candidate;
    }
  }
  return undefined;
}

// ---- Windows audio: VB-Cable ----

export interface VbCableDevices {
  readonly cableInput: boolean;
  readonly cableOutput: boolean;
  readonly names: readonly string[];
}

/** Turns one device per line from a Windows sound-device query into a clean name list. */
export function parseSoundDeviceNames(output: string): string[] {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/** VB-Cable exposes CABLE Input (playback) and CABLE Output (recording). */
export function detectVbCableFromNames(names: readonly string[]): VbCableDevices {
  const clean = names.map((name) => name.trim()).filter((name) => name !== "");
  return {
    cableInput: clean.some((name) => /cable[\s_-]*input/i.test(name)),
    cableOutput: clean.some((name) => /cable[\s_-]*output/i.test(name)),
    names: clean,
  };
}

export function parseVbCableOutput(output: string): VbCableDevices {
  return detectVbCableFromNames(parseSoundDeviceNames(output));
}

// ---- Linux audio: PipeWire ----

export interface PipeWireTools {
  readonly pwCat?: string | undefined;
  readonly pactl?: string | undefined;
}

export type PipeWireTool = "pw-cat" | "pactl";

/** Prefers pw-cat, which can stream PCM directly; falls back to pactl for a null sink. */
export function selectPipeWireTool(tools: PipeWireTools): PipeWireTool | undefined {
  if (tools.pwCat !== undefined) return "pw-cat";
  if (tools.pactl !== undefined) return "pactl";
  return undefined;
}

/** Node name and description for the PipeWire microphone sink, per phone when a name is given. */
export function pipeWireSinkId(name?: string): { readonly nodeName: string; readonly description: string } {
  const trimmed = name?.trim();
  if (trimmed === undefined || trimmed === "" || trimmed === "Ghosthands Microphone") {
    return { nodeName: "ghosthands_mic", description: "Ghosthands_Microphone" };
  }
  const phone = /\(([^)]+)\)\s*$/.exec(trimmed)?.[1] ?? trimmed;
  const slug = phone
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return {
    nodeName: slug === "" || slug === "ghosthands_microphone" ? "ghosthands_mic" : `ghosthands_mic_${slug}`,
    description: trimmed,
  };
}

export function pipeWireSinkArgs(tool: PipeWireTool, format?: Partial<AudioFormat>): string[] {
  const sampleRate = format?.sampleRate ?? 48_000;
  const channels = format?.channels ?? 2;
  const sink = pipeWireSinkId(format?.name);
  if (tool === "pw-cat") {
    const args = [
      "--playback",
      "--raw",
      "--format=s16",
      `--rate=${sampleRate}`,
      `--channels=${channels}`,
      `--target=${sink.nodeName}`,
    ];
    if (format?.bufferMs !== undefined) args.push(`--latency=${format.bufferMs}`);
    return args;
  }
  return [
    "load-module",
    "module-null-sink",
    `sink_name=${sink.nodeName}`,
    `sink_properties=device.description=${sink.description}`,
  ];
}

export function pipeWireUnloadArgs(moduleId: string): string[] {
  return ["unload-module", moduleId];
}

export function parsePactlModuleId(output: string): string | undefined {
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*(\d+)\s*$/.exec(line);
    if (match?.[1] !== undefined) return match[1];
  }
  return undefined;
}

export function pipeWireAudioAvailability(tools: PipeWireTools, guideUrl = CAMERA_GUIDE_URL): Availability {
  if (selectPipeWireTool(tools) === undefined) {
    return {
      available: false,
      backend: "pipewire",
      reason:
        "PipeWire's pw-cat and pactl were not found on PATH. Install PipeWire's tools (for example pipewire-bin or pulseaudio-utils), then try again.",
      guideUrl,
    };
  }
  return { available: true, backend: "pipewire" };
}

// ---- Linux camera: v4l2loopback + ffmpeg ----

export interface Video4LinuxDevice {
  readonly index: number;
  readonly name: string;
}

export interface LinuxCameraProbe {
  readonly ffmpegPath: string | undefined;
  readonly moduleLoaded: boolean;
  readonly devices: readonly Video4LinuxDevice[];
  /** Preferred card_label, such as "Ghosthands Camera (Pixel 7 Pro)". */
  readonly label?: string | undefined;
  readonly guideUrl?: string | undefined;
}

export interface LinuxCameraResult {
  readonly availability: Availability;
  readonly ffmpegPath?: string;
  readonly device?: string;
}

/** Finds /dev/videoN whose sysfs name (card_label) matches the phone's label, else any Ghosthands device. */
export function findGhosthandsVideoDevice(
  devices: readonly Video4LinuxDevice[],
  label?: string,
): string | undefined {
  const wanted = label?.trim().toLowerCase();
  if (wanted !== undefined && wanted !== "") {
    const exact = devices.find((device) => device.name.trim().toLowerCase() === wanted);
    if (exact !== undefined && Number.isInteger(exact.index) && exact.index >= 0) {
      return `/dev/video${exact.index}`;
    }
  }
  const found = devices.find((device) => /ghosthands/i.test(device.name));
  if (found === undefined || !Number.isInteger(found.index) || found.index < 0) return undefined;
  return `/dev/video${found.index}`;
}

/** Decides whether the Linux virtual camera backend can run and explains what is missing. */
export function evaluateLinuxCamera(probe: LinuxCameraProbe): LinuxCameraResult {
  const guideUrl = probe.guideUrl ?? CAMERA_GUIDE_URL;
  const wanted = probe.label?.trim();
  const cardLabel = wanted !== undefined && wanted !== "" ? wanted : "Ghosthands";
  const labelArg =
    wanted !== undefined && wanted !== "" ? `card_label="${cardLabel}"` : `card_label=${cardLabel}`;
  const modprobe = `sudo modprobe v4l2loopback video_nr=10 ${labelArg} exclusive_caps=1`;
  if (probe.ffmpegPath === undefined) {
    return {
      availability: {
        available: false,
        backend: "v4l2loopback",
        reason: "ffmpeg was not found on PATH. Install ffmpeg from your package manager, then try again.",
        guideUrl,
      },
    };
  }
  if (!probe.moduleLoaded) {
    return {
      availability: {
        available: false,
        backend: "v4l2loopback",
        reason: `v4l2loopback is not loaded. Install v4l2loopback (for example v4l2loopback-dkms), then run: ${modprobe}`,
        guideUrl,
      },
    };
  }
  const device = findGhosthandsVideoDevice(probe.devices, wanted);
  if (device === undefined) {
    return {
      availability: {
        available: false,
        backend: "v4l2loopback",
        reason: `v4l2loopback is loaded, but no /dev/videoN device is labelled ${cardLabel}. Run: ${modprobe}`,
        guideUrl,
      },
    };
  }
  return {
    availability: { available: true, backend: "v4l2loopback" },
    ffmpegPath: probe.ffmpegPath,
    device,
  };
}

/** ffmpeg arguments that write frames from stdin to a v4l2loopback device. */
export function ffmpegV4l2Args(format: VideoFormat, device: string): string[] {
  const args = ["-hide_banner", "-loglevel", "error"];
  if ((format.pixelFormat ?? "nv12") === "h264") {
    args.push("-f", "h264", "-framerate", String(format.fps), "-i", "pipe:0");
  } else {
    args.push(
      "-f",
      "rawvideo",
      "-pix_fmt",
      "nv12",
      "-s",
      `${format.width}x${format.height}`,
      "-framerate",
      String(format.fps),
      "-i",
      "pipe:0",
    );
  }
  args.push("-f", "v4l2", "-pix_fmt", "yuyv422", device);
  return args;
}

/** Matches the Linux virtual camera helper's ffmpeg lookup, exposed for tests and factories. */
export function findFfmpeg(
  pathEnv: string | undefined,
  platform: string,
  exists: (path: string) => boolean,
): string | undefined {
  return findExecutableOnPath("ffmpeg", pathEnv, platform, exists);
}
