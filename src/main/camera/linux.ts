import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CAMERA_GUIDE_URL, type Availability } from "../../shared/camera.js";
import type { AudioFormat, AudioFrame, AudioSinkBackend, CameraFrame, VideoFormat, VirtualCameraBackend } from "./backend.js";
import {
  evaluateLinuxCamera,
  ffmpegV4l2Args,
  findExecutableOnPath,
  findFfmpeg,
  parsePactlModuleId,
  pipeWireAudioAvailability,
  pipeWireSinkArgs,
  pipeWireUnloadArgs,
  selectPipeWireTool,
  type PipeWireTool,
  type PipeWireTools,
  type Video4LinuxDevice,
} from "./detect.js";
import { spawnCommand, type SpawnCommand, type SpawnedProcess } from "./process.js";

export interface LinuxCameraEnvironment {
  readonly pathEnv: string | undefined;
  readonly platform: string;
  readonly exists: (path: string) => boolean;
  readonly isV4l2LoopbackLoaded: () => boolean;
  readonly listVideoDevices: () => readonly Video4LinuxDevice[];
  readonly spawn: SpawnCommand;
  readonly guideUrl?: string | undefined;
}

/** Reads /sys/class/video4linux/videoN/name to find loopback devices and their labels. */
export function listSysfsVideoDevices(): Video4LinuxDevice[] {
  const devices: Video4LinuxDevice[] = [];
  let entries: string[];
  try {
    entries = readdirSync("/sys/class/video4linux");
  } catch {
    return devices;
  }
  for (const entry of entries) {
    const match = /^video(\d+)$/.exec(entry);
    if (match?.[1] === undefined) continue;
    const index = Number.parseInt(match[1], 10);
    if (!Number.isInteger(index)) continue;
    try {
      const name = readFileSync(join("/sys/class/video4linux", entry, "name"), "utf8").trim();
      devices.push({ index, name });
    } catch {
      // A device can disappear while we scan; skip it.
    }
  }
  return devices;
}

export function nodeLinuxCameraEnvironment(
  pathEnv: string | undefined,
  spawner: SpawnCommand = spawnCommand,
): LinuxCameraEnvironment {
  return {
    pathEnv,
    platform: "linux",
    exists: existsSync,
    isV4l2LoopbackLoaded: () => existsSync("/sys/module/v4l2loopback"),
    listVideoDevices: listSysfsVideoDevices,
    spawn: spawner,
  };
}

/** Linux virtual camera: feeds ffmpeg from stdin into a v4l2loopback device labelled Ghosthands. */
export class LinuxVirtualCameraBackend implements VirtualCameraBackend {
  readonly kind = "v4l2loopback";
  private child: SpawnedProcess | undefined;
  private format: VideoFormat | undefined;

  constructor(private readonly env: LinuxCameraEnvironment) {}

  private probe(label?: string) {
    return evaluateLinuxCamera({
      ffmpegPath: findFfmpeg(this.env.pathEnv, this.env.platform, this.env.exists),
      moduleLoaded: this.env.isV4l2LoopbackLoaded(),
      devices: this.env.listVideoDevices(),
      ...(label === undefined ? {} : { label }),
      guideUrl: this.env.guideUrl ?? CAMERA_GUIDE_URL,
    });
  }

  async available(): Promise<Availability> {
    return this.probe().availability;
  }

  async start(format: VideoFormat): Promise<void> {
    const result = this.probe(format.name);
    if (!result.availability.available || result.ffmpegPath === undefined || result.device === undefined) {
      throw new Error(result.availability.reason ?? "The v4l2loopback virtual camera is not available.");
    }
    const normalized: VideoFormat = { ...format, pixelFormat: format.pixelFormat ?? "nv12" };
    const child = this.env.spawn(result.ffmpegPath, ffmpegV4l2Args(normalized, result.device));
    child.stdin?.on("error", () => undefined);
    child.stderr?.on("data", () => undefined);
    child.once("error", () => {
      if (this.child === child) this.child = undefined;
    });
    child.once("exit", () => {
      if (this.child === child) this.child = undefined;
    });
    this.child = child;
    this.format = normalized;
  }

  pushFrame(frame: CameraFrame): void {
    const child = this.child;
    if (child === undefined || child.stdin === null) throw new Error("Start the virtual camera backend first.");
    const expectedFormat = this.format;
    if (expectedFormat === undefined) throw new Error("Start the virtual camera backend first.");
    const pixelFormat = expectedFormat.pixelFormat ?? "nv12";
    const format = frame.format ?? pixelFormat;
    if (format !== pixelFormat) {
      throw new Error(`The virtual camera expects ${pixelFormat} frames, not ${format}.`);
    }
    child.stdin.write(frame.data);
  }

  stop(): void {
    const child = this.child;
    this.child = undefined;
    this.format = undefined;
    if (child === undefined) return;
    child.stdin?.end();
    child.kill();
  }
}

export interface LinuxAudioEnvironment {
  readonly pathEnv: string | undefined;
  readonly platform: string;
  readonly exists: (path: string) => boolean;
  readonly spawn: SpawnCommand;
  readonly guideUrl?: string | undefined;
}

export function nodeLinuxAudioEnvironment(
  pathEnv: string | undefined,
  spawner: SpawnCommand = spawnCommand,
): LinuxAudioEnvironment {
  return {
    pathEnv,
    platform: "linux",
    exists: existsSync,
    spawn: spawner,
  };
}

/** Linux virtual microphone: streams PCM with pw-cat, or creates a PipeWire null sink with pactl. */
export class LinuxPipeWireAudioBackend implements AudioSinkBackend {
  readonly kind = "pipewire";
  private child: SpawnedProcess | undefined;
  private tool: PipeWireTool | undefined;
  private moduleId: string | undefined;

  constructor(private readonly env: LinuxAudioEnvironment) {}

  private tools(): PipeWireTools {
    const find = (command: string) => findExecutableOnPath(command, this.env.pathEnv, this.env.platform, this.env.exists);
    return { pwCat: find("pw-cat"), pactl: find("pactl") };
  }

  async available(): Promise<Availability> {
    return pipeWireAudioAvailability(this.tools(), this.env.guideUrl ?? CAMERA_GUIDE_URL);
  }

  async start(format: AudioFormat): Promise<void> {
    const tools = this.tools();
    const availability = pipeWireAudioAvailability(tools, this.env.guideUrl ?? CAMERA_GUIDE_URL);
    if (!availability.available) throw new Error(availability.reason ?? "PipeWire audio tools are not available.");
    const tool = selectPipeWireTool(tools);
    if (tool === undefined) throw new Error("PipeWire audio tools are not available.");
    if (format.encoding !== "s16le") throw new Error(`PipeWire audio needs signed 16-bit PCM, not ${format.encoding}.`);

    if (tool === "pw-cat" && tools.pwCat !== undefined) {
      const child = this.env.spawn(tools.pwCat, pipeWireSinkArgs("pw-cat", format));
      child.stdin?.on("error", () => undefined);
      child.once("error", () => {
        if (this.child === child) this.child = undefined;
      });
      child.once("exit", () => {
        if (this.child === child) this.child = undefined;
      });
      this.child = child;
      this.tool = "pw-cat";
      return;
    }

    if (tools.pactl === undefined) throw new Error("PipeWire audio tools are not available.");
    const child = this.env.spawn(tools.pactl, pipeWireSinkArgs("pactl", format));
    this.child = child;
    this.tool = "pactl";
    let output = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      output += chunk.toString("utf8");
    });
    await new Promise<void>((resolve, reject) => {
      child.once("error", (error) => reject(error));
      child.once("exit", () => {
        this.moduleId = parsePactlModuleId(output);
        resolve();
      });
    });
  }

  pushFrame(frame: AudioFrame): void {
    if (this.tool === undefined) throw new Error("Start the virtual microphone backend first.");
    if (this.tool === "pactl") return;
    const child = this.child;
    if (child === undefined || child.stdin === null) throw new Error("The PipeWire audio stream stopped.");
    child.stdin.write(frame.data);
  }

  stop(): void {
    const child = this.child;
    const tool = this.tool;
    const moduleId = this.moduleId;
    this.child = undefined;
    this.tool = undefined;
    this.moduleId = undefined;
    if (child !== undefined) {
      child.stdin?.end();
      child.kill();
    }
    if (tool === "pactl" && moduleId !== undefined) {
      const pactl = this.tools().pactl;
      if (pactl !== undefined) {
        const unload = this.env.spawn(pactl, pipeWireUnloadArgs(moduleId));
        unload.once("error", () => undefined);
      }
    }
  }
}
