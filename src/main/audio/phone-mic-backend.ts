import { AUDIO_GUIDE_URL } from "../../shared/audio.js";
import type { Availability } from "../../shared/camera.js";
import type { AudioFormat, AudioFrame, AudioSinkBackend } from "../camera/backend.js";
import { findExecutableOnPath, parsePactlModuleId } from "../camera/detect.js";
import { spawnCommand, type SpawnCommand, type SpawnedProcess } from "../camera/process.js";

export const PHONE_MIC_SINK_NAME = "ghosthands_phone_mic_sink";
export const PHONE_MIC_SOURCE_NAME = "ghosthands_phone_mic";
export const PHONE_MIC_DESCRIPTION = "Ghosthands phone mic";

/** Module arguments for the PipeWire null sink used by Phone mic. */
export function pipeWirePhoneMicSinkArgs(): readonly string[] {
  return [
    "load-module",
    "module-null-sink",
    `sink_name=${PHONE_MIC_SINK_NAME}`,
    `sink_properties=device.description=${PHONE_MIC_DESCRIPTION}`,
  ];
}

/** Module arguments for the remap source that exposes the sink monitor as "Ghosthands phone mic". */
export function pipeWirePhoneMicRemapArgs(): readonly string[] {
  return [
    "load-module",
    "module-remap-source",
    `master=${PHONE_MIC_SINK_NAME}.monitor`,
    `source_name=${PHONE_MIC_SOURCE_NAME}`,
    `source_properties=device.description=${PHONE_MIC_DESCRIPTION}`,
  ];
}

/** Arguments for streaming PCM into the Ghosthands phone mic sink. */
export function pipeWirePhoneMicStreamArgs(
  tool: "pw-cat" | "pacat",
  format: { readonly sampleRate: number; readonly channels: number },
): readonly string[] {
  const rate = String(format.sampleRate);
  const channels = String(format.channels);
  if (tool === "pw-cat") {
    return [
      "--playback",
      "--raw",
      "--format=s16",
      `--rate=${rate}`,
      `--channels=${channels}`,
      `--target=${PHONE_MIC_SINK_NAME}`,
    ];
  }
  return [
    "--playback",
    "--raw",
    "--format=s16le",
    `--rate=${rate}`,
    `--channels=${channels}`,
    `--device=${PHONE_MIC_SINK_NAME}`,
  ];
}

function validatePhoneMicFormat(format: AudioFormat): void {
  if (format.encoding !== "s16le") {
    throw new Error(`Phone mic needs signed 16-bit PCM, not ${format.encoding}.`);
  }
  if (format.sampleRate < 8_000 || format.sampleRate > 192_000) {
    throw new Error("Phone mic needs a sample rate between 8 and 192 kHz.");
  }
  if (format.channels !== 1 && format.channels !== 2) {
    throw new Error("Phone mic needs mono or stereo PCM.");
  }
}

export interface WindowsCablePlaybackDeps {
  /** Finds the CABLE Input endpoint id from the Windows audio probe. */
  readonly resolveDeviceId: () => Promise<string | undefined>;
  readonly helperPath: string | undefined;
  readonly exists: (path: string) => boolean;
  readonly spawn: SpawnCommand;
  readonly log?: (line: string) => void;
  readonly guideUrl?: string | undefined;
}

/** Routes phone microphone PCM into VB-Cable's CABLE Input through the native Windows audio helper. */
export class WindowsCablePlaybackBackend implements AudioSinkBackend {
  readonly kind = "vb-cable";
  private child: SpawnedProcess | undefined;

  constructor(private readonly deps: WindowsCablePlaybackDeps) {}

  private guideUrl(): string {
    return this.deps.guideUrl ?? AUDIO_GUIDE_URL;
  }

  private unavailable(reason: string): Availability {
    return { available: false, backend: "vb-cable", reason, guideUrl: this.guideUrl() };
  }

  async available(): Promise<Availability> {
    let deviceId: string | undefined;
    try {
      deviceId = await this.deps.resolveDeviceId();
    } catch (error) {
      return this.unavailable(
        `Could not read the Windows sound devices to find CABLE Input: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (deviceId === undefined) {
      return this.unavailable(
        "VB-Cable was not found (CABLE Input is missing). Install VB-Cable from VB-Audio, then try again.",
      );
    }
    const helperPath = this.deps.helperPath;
    if (helperPath === undefined || helperPath.trim() === "") {
      return this.unavailable(
        "The Windows audio helper path is not configured. Reinstall Ghosthands, or build native/camera-helper with cargo build --release.",
      );
    }
    if (!this.deps.exists(helperPath)) {
      return this.unavailable(
        `The Windows audio helper was not found at ${helperPath}. Build native/camera-helper with cargo build --release, or reinstall Ghosthands.`,
      );
    }
    return { available: true, backend: "vb-cable" };
  }

  async start(format: AudioFormat): Promise<void> {
    validatePhoneMicFormat(format);
    const state = await this.available();
    if (!state.available) throw new Error(state.reason ?? "VB-Cable is not available.");
    const deviceId = await this.deps.resolveDeviceId();
    const helperPath = this.deps.helperPath;
    if (deviceId === undefined || helperPath === undefined || !this.deps.exists(helperPath)) {
      throw new Error("The Windows audio helper or CABLE Input is not available.");
    }
    const child = this.deps.spawn(helperPath, [
      "play",
      "--device-id",
      deviceId,
      ...(format.sampleRate === 48_000 ? [] : ["--rate", String(format.sampleRate)]),
      ...(format.channels === 2 ? [] : ["--channels", String(format.channels)]),
    ]);
    child.stderr?.on("data", (chunk: Buffer | string) => {
      const line = chunk.toString().trimEnd();
      if (line !== "") this.deps.log?.(`[audio helper] ${line}`);
    });
    child.stdin?.on("error", () => undefined);
    child.once("error", (error: Error) => {
      if (this.child === child) this.child = undefined;
      this.deps.log?.(`The Windows audio helper stopped: ${error.message}`);
    });
    child.once("exit", (code: number | null) => {
      if (this.child === child) this.child = undefined;
      this.deps.log?.(`The Windows audio helper stopped${code === null ? "" : ` with code ${code}`}.`);
    });
    this.child = child;
  }

  pushFrame(frame: AudioFrame): void {
    const child = this.child;
    if (child === undefined || child.stdin === null) {
      throw new Error("Start the Windows audio helper first.");
    }
    child.stdin.write(frame.data);
  }

  stop(): void {
    const child = this.child;
    this.child = undefined;
    if (child === undefined) return;
    child.stdin?.end();
    child.kill();
  }
}

export interface LinuxPhoneMicDeps {
  readonly pathEnv: string | undefined;
  readonly exists: (path: string) => boolean;
  readonly spawn: SpawnCommand;
  readonly log?: (line: string) => void;
  readonly guideUrl?: string | undefined;
}

interface LinuxPhoneMicTools {
  readonly pactl?: string | undefined;
  readonly pwCat?: string | undefined;
  readonly pacat?: string | undefined;
}

/** Linux Phone mic: a PipeWire null sink and remap source named "Ghosthands phone mic". */
export class LinuxPhoneMicBackend implements AudioSinkBackend {
  readonly kind = "pipewire";
  private child: SpawnedProcess | undefined;
  private moduleIds: string[] = [];
  private pactlPath: string | undefined;

  constructor(private readonly deps: LinuxPhoneMicDeps) {}

  private tools(): LinuxPhoneMicTools {
    const find = (command: string) => findExecutableOnPath(command, this.deps.pathEnv, "linux", this.deps.exists);
    return { pactl: find("pactl"), pwCat: find("pw-cat"), pacat: find("pacat") };
  }

  private guideUrl(): string {
    return this.deps.guideUrl ?? AUDIO_GUIDE_URL;
  }

  private unavailable(reason: string): Availability {
    return { available: false, backend: "pipewire", reason, guideUrl: this.guideUrl() };
  }

  async available(): Promise<Availability> {
    const tools = this.tools();
    if (tools.pactl === undefined) {
      return this.unavailable(
        "pactl was not found on PATH. Install PipeWire's pulseaudio-utils package to create the phone mic source.",
      );
    }
    if (tools.pwCat === undefined && tools.pacat === undefined) {
      return this.unavailable(
        "pw-cat or pacat was not found on PATH. Install PipeWire's tools to stream the phone microphone.",
      );
    }
    return { available: true, backend: "pipewire" };
  }

  async start(format: AudioFormat): Promise<void> {
    validatePhoneMicFormat(format);
    const state = await this.available();
    if (!state.available) throw new Error(state.reason ?? "PipeWire phone mic is not available.");
    const tools = this.tools();
    const pactl = tools.pactl;
    if (pactl === undefined) throw new Error("pactl is not available.");
    this.pactlPath = pactl;
    try {
      const sinkId = await loadModule(pactl, pipeWirePhoneMicSinkArgs(), this.deps.spawn);
      this.moduleIds.push(sinkId);
      const remapId = await loadModule(pactl, pipeWirePhoneMicRemapArgs(), this.deps.spawn);
      this.moduleIds.push(remapId);
    } catch (error) {
      this.unloadModules();
      throw error;
    }
    const streamer = tools.pwCat !== undefined ? { path: tools.pwCat, tool: "pw-cat" as const } : tools.pacat !== undefined ? { path: tools.pacat, tool: "pacat" as const } : undefined;
    if (streamer === undefined) {
      this.unloadModules();
      throw new Error("pw-cat or pacat is not available.");
    }
    const child = this.deps.spawn(
      streamer.path,
      pipeWirePhoneMicStreamArgs(streamer.tool, { sampleRate: format.sampleRate, channels: format.channels }),
    );
    child.stdin?.on("error", () => undefined);
    child.stderr?.on("data", () => undefined);
    child.once("error", (error: Error) => {
      if (this.child === child) this.child = undefined;
      this.deps.log?.(`The phone mic audio stream stopped: ${error.message}`);
    });
    child.once("exit", () => {
      if (this.child === child) this.child = undefined;
    });
    this.child = child;
  }

  pushFrame(frame: AudioFrame): void {
    const child = this.child;
    if (child === undefined || child.stdin === null) {
      throw new Error("Start the Linux phone mic backend first.");
    }
    child.stdin.write(frame.data);
  }

  stop(): void {
    const child = this.child;
    this.child = undefined;
    if (child !== undefined) {
      child.stdin?.end();
      child.kill();
    }
    this.unloadModules();
  }

  private unloadModules(): void {
    const pactl = this.pactlPath;
    const ids = this.moduleIds;
    this.moduleIds = [];
    if (pactl === undefined) return;
    for (const id of ids.toReversed()) {
      const unload = this.deps.spawn(pactl, ["unload-module", id]);
      unload.once("error", () => undefined);
    }
  }
}

function loadModule(
  pactl: string,
  args: readonly string[],
  spawn: SpawnCommand,
  timeoutMs = 5_000,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(pactl, args);
    let output = "";
    let settled = false;
    const finish = (error: Error | undefined, id?: string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error !== undefined) reject(error);
      else if (id !== undefined) resolve(id);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(new Error(`pactl ${args[0] ?? "load-module"} timed out after ${timeoutMs} ms.`));
    }, timeoutMs);
    child.stdout?.on("data", (chunk: Buffer | string) => {
      output += chunk.toString();
    });
    child.stderr?.on("data", (chunk: Buffer | string) => {
      output += chunk.toString();
    });
    child.once("error", (error: Error) => {
      finish(new Error(`pactl could not start: ${error.message}`, { cause: error }));
    });
    child.once("exit", () => {
      const id = parsePactlModuleId(output);
      if (id === undefined) {
        finish(new Error("pactl did not create the PipeWire module."));
      } else {
        finish(undefined, id);
      }
    });
  });
}

/** Default runtime spawner, exported so the factory and tests share it. */
export const spawnAudioHelper = spawnCommand;
export const defaultGuideUrl = AUDIO_GUIDE_URL;
