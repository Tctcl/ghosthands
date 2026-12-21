import type { Duplex } from "node:stream";
import type { CameraSource, CameraStreamStatus } from "../../shared/camera.js";
import type { AdbProcess, AdbRunner, AdbSpawner } from "../adb.js";
import type { ForwardTracker } from "../forwards.js";
import { AudioStreamParser, CODEC_RAW, isRawAudioCodec } from "./audio.js";
import { VideoAssembler, type VideoEvent } from "./h264.js";
import {
  DEVICE_SERVER_PATH,
  cameraShellArgs,
  parseForwardPort,
  randomScid,
  socketName,
  type CameraServerOptions,
} from "./server.js";
import { CODEC_H264, VideoStreamParser } from "./stream.js";

export type CameraSessionEvent =
  | { readonly type: "status"; readonly status: CameraStreamStatus; readonly message?: string }
  | VideoEvent
  /** Raw PCM from the phone: 48 kHz, signed 16-bit little-endian, stereo. */
  | { readonly type: "audio"; readonly pts: number; readonly pcm: Uint8Array }
  | { readonly type: "audioError"; readonly message: string };

export interface CameraSessionOptions {
  readonly camera: CameraSource;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  /** False for audio-only mode: no video socket and no camera. Defaults to true. */
  readonly video?: boolean | undefined;
  /** Use camera_ar instead of camera_size when set. */
  readonly aspectRatio?: string | undefined;
  readonly audioSource?: "mic" | "output" | undefined;
  /** Audio buffer in milliseconds, passed to scrcpy as audio_buffer. */
  readonly audioBufferMs?: number | undefined;
  readonly bitRate?: number | undefined;
}

export interface CameraSessionDeps {
  readonly runAdb: AdbRunner;
  readonly spawnAdb: AdbSpawner;
  /** Opens a TCP connection to 127.0.0.1:port. */
  readonly connect: (port: number) => Duplex;
  readonly serverPath: string;
  readonly serverVersion: string;
  readonly options: CameraSessionOptions;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly log?: (line: string) => void;
  readonly forwards?: ForwardTracker;
}

const CONNECT_ATTEMPTS = 100;
const CONNECT_DELAY_MS = 100;
const PUSH_TIMEOUT_MS = 30_000;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * One scrcpy session for a phone camera, optionally with raw PCM audio and never with
 * control. The video socket drives the live preview and the virtual camera; the audio
 * socket feeds the virtual microphone when an audio source is selected.
 */
export class CameraSession {
  private stopping = false;
  private port: number | undefined;
  private server: AdbProcess | undefined;
  private video: Duplex | undefined;
  private audio: Duplex | undefined;
  private width = 0;
  private height = 0;
  private lastServerLine = "";

  constructor(
    readonly serial: string,
    private readonly deps: CameraSessionDeps,
    private readonly onEvent: (event: CameraSessionEvent) => void,
  ) {}

  async start(): Promise<void> {
    this.onEvent({ type: "status", status: "starting" });
    try {
      await this.startServer();
      if (this.stopping) return;
      const video = this.deps.options.video !== false;
      if (video) {
        await this.connectVideo();
        if (this.stopping) return;
      }
      if (this.deps.options.audioSource !== undefined) await this.connectAudio(!video);
    } catch (error) {
      this.fail(error instanceof Error ? error.message : String(error));
    }
  }

  /** Video size reported by the device, once known. */
  size(): { width: number; height: number } | undefined {
    return this.width > 0 && this.height > 0 ? { width: this.width, height: this.height } : undefined;
  }

  stop(): void {
    this.shutdown();
    this.onEvent({ type: "status", status: "stopped" });
  }

  private async startServer(): Promise<void> {
    const { runAdb, spawnAdb, serverPath, serverVersion, options } = this.deps;
    await runAdb(["-s", this.serial, "push", serverPath, DEVICE_SERVER_PATH], { timeoutMs: PUSH_TIMEOUT_MS });
    const scid = randomScid();
    const forward = await runAdb(["-s", this.serial, "forward", "tcp:0", `localabstract:${socketName(scid)}`]);
    this.port = parseForwardPort(forward.toString("utf8"));
    this.deps.forwards?.add(this.serial, this.port);
    if (this.stopping) {
      this.removeForward();
      return;
    }

    const serverOptions: CameraServerOptions = {
      ...(options.camera.kind === "id" ? { cameraId: options.camera.id } : { cameraFacing: options.camera.facing }),
      cameraFps: options.fps,
      video: options.video !== false,
      audio: options.audioSource !== undefined,
      ...(options.aspectRatio === undefined
        ? { cameraSize: `${options.width}x${options.height}` }
        : { cameraAspectRatio: options.aspectRatio }),
      ...(options.audioSource === undefined ? {} : { audioSource: options.audioSource }),
      ...(options.audioBufferMs === undefined ? {} : { audioBufferMs: options.audioBufferMs }),
      ...(options.bitRate === undefined ? {} : { bitRate: options.bitRate }),
    };
    const server = spawnAdb([
      "-s",
      this.serial,
      "shell",
      ...cameraShellArgs(serverVersion, scid, serverOptions),
    ]);
    this.server = server;
    const onLine = (chunk: Buffer) => {
      for (const line of chunk.toString("utf8").split(/\r?\n/)) {
        if (line.trim() === "") continue;
        this.lastServerLine = line.trim();
        this.deps.log?.(`[scrcpy camera ${this.serial}] ${line.trim()}`);
      }
    };
    server.stdout?.on("data", onLine);
    server.stderr?.on("data", onLine);
    server.once("error", (error) => this.fail(`Could not start adb: ${error.message}`));
    server.once("exit", (code) => {
      if (!this.stopping) {
        const detail = this.lastServerLine === "" ? "" : ` ${this.lastServerLine}`;
        this.fail(`scrcpy-server stopped (exit code ${code ?? "none"}).${detail}`);
      }
    });
  }

  private async connectVideo(): Promise<void> {
    const first = await this.connectFirstData("Could not reach the camera on the device. Check that the phone is unlocked and no other app is using the camera.");
    if (first === undefined) return;
    this.video = first.socket;
    const parser = new VideoStreamParser({ dummyByte: true, deviceMeta: true });
    const assembler = new VideoAssembler();
    let running = false;
    const handle = (chunk: Buffer) => {
      try {
        for (const event of parser.feed(chunk)) {
          switch (event.type) {
            case "codec":
              if (event.codecId !== CODEC_H264) this.fail("The device sent a video codec other than H.264.");
              break;
            case "disabled":
              this.fail(event.error ? "scrcpy-server reported a camera configuration error." : "The device disabled the camera.");
              break;
            case "session":
              this.width = event.width;
              this.height = event.height;
              assembler.session(event.width, event.height);
              break;
            case "packet":
              for (const video of assembler.packet(event)) {
                if (!running && video.type === "config") {
                  running = true;
                  this.onEvent({ type: "status", status: "running" });
                }
                this.onEvent(video);
              }
              break;
            case "deviceName":
              break;
          }
        }
      } catch (error) {
        this.fail(error instanceof Error ? error.message : String(error));
      }
    };
    handle(first.data);
    this.video.on("data", handle);
    this.video.on("close", () => {
      if (!this.stopping) this.fail("The connection to the camera closed.");
    });
    this.video.on("error", () => undefined);
    this.video.resume();
  }

  private async connectAudio(firstSocket: boolean): Promise<void> {
    const first = await this.connectFirstData("Could not reach the camera's audio stream on the device.");
    if (first === undefined) return;
    this.audio = first.socket;
    const audioOnly = this.deps.options.video === false;
    const parser = firstSocket ? new AudioStreamParser({ dummyByte: true, deviceMeta: true }) : new AudioStreamParser();
    let rawCodec = false;
    const handle = (chunk: Buffer) => {
      try {
        for (const event of parser.feed(chunk)) {
          switch (event.type) {
            case "codec":
              rawCodec = isRawAudioCodec(event.codecId);
              if (rawCodec && audioOnly) this.onEvent({ type: "status", status: "running" });
              if (!rawCodec) {
                this.onEvent({
                  type: "audioError",
                  message: `The device sent audio codec 0x${event.codecId.toString(16)} instead of raw PCM. The preview still works; audio is off.`,
                });
              }
              break;
            case "disabled":
              rawCodec = false;
              this.onEvent({
                type: "audioError",
                message: event.error ? "The device reported an audio configuration error." : "The device disabled audio.",
              });
              if (audioOnly) this.fail("The device disabled audio.");
              break;
            case "packet":
              if (!rawCodec || event.config) break;
              if (event.data.length > 0) this.onEvent({ type: "audio", pts: event.pts, pcm: event.data });
              break;
            case "deviceName":
              break;
          }
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (audioOnly) this.fail(message);
        else this.onEvent({ type: "audioError", message });
      }
    };
    handle(first.data);
    this.audio.on("data", handle);
    this.audio.on("close", () => {
      if (this.stopping) return;
      if (audioOnly) this.fail("The phone's audio stream stopped.");
      else this.onEvent({ type: "audioError", message: "The audio stream stopped." });
    });
    this.audio.on("error", () => undefined);
    this.audio.resume();
  }

  private async connectFirstData(failureMessage: string): Promise<{ socket: Duplex; data: Buffer } | undefined> {
    const port = this.port;
    if (port === undefined || this.stopping) return undefined;
    const sleep = this.deps.sleep ?? defaultSleep;
    // Through `adb forward`, a connection opens even before the server listens and then
    // closes at once. Its first bytes tell a real connection apart.
    for (let attempt = 0; attempt < CONNECT_ATTEMPTS; attempt++) {
      if (this.stopping) return undefined;
      const first = await this.tryConnect(port);
      if (first !== undefined) return first;
      await sleep(CONNECT_DELAY_MS);
    }
    throw new Error(failureMessage);
  }

  private tryConnect(port: number): Promise<{ socket: Duplex; data: Buffer } | undefined> {
    return new Promise((resolve) => {
      const socket = this.deps.connect(port);
      const onData = (data: Buffer) => {
        socket.pause();
        socket.off("close", onClose);
        socket.off("error", onClose);
        resolve({ socket, data });
      };
      const onClose = () => {
        socket.off("data", onData);
        socket.destroy();
        resolve(undefined);
      };
      socket.once("data", onData);
      socket.once("close", onClose);
      socket.once("error", onClose);
    });
  }

  private fail(message: string): void {
    if (this.stopping) return;
    this.shutdown();
    this.onEvent({ type: "status", status: "error", message });
  }

  private shutdown(): void {
    if (this.stopping) return;
    this.stopping = true;
    this.video?.destroy();
    this.audio?.destroy();
    this.server?.kill();
    this.removeForward();
  }

  private removeForward(): void {
    const port = this.port;
    if (port === undefined) return;
    this.port = undefined;
    this.deps.forwards?.remove(this.serial, port);
    this.deps.runAdb(["-s", this.serial, "forward", "--remove", `tcp:${port}`]).catch(() => undefined);
  }
}

/** Exposed for tests and callers that want to check the requested raw audio codec. */
export const CAMERA_AUDIO_CODEC = CODEC_RAW;
