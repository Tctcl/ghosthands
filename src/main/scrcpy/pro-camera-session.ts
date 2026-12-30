import { randomInt } from "node:crypto";
import type { Duplex } from "node:stream";
import type { AudioSource, CameraSource } from "../../shared/camera.js";
import {
  RESTART_SETTINGS,
  photoRequestSchema,
  proChangeSchema,
  proSettingsSchema,
  type Measured,
  type PhotoRequest,
  type PhotoTaken,
  type ProAnswer,
  type ProChange,
  type ProSettings,
} from "../../shared/pro-camera.js";
import type { AdbProcess, AdbRunner, AdbSpawner } from "../adb.js";
import type { ForwardTracker } from "../forwards.js";
import { CameraSession, type CameraSessionEvent, type CameraSessionOptions } from "./camera-session.js";
import { DEVICE_DUAL_CAMERA_DEX_PATH } from "./dual-camera-session.js";
import { DualCameraWireParser } from "./dual-camera-wire.js";
import { VideoAssembler } from "./h264.js";
import { encodeProCommand, ProControlParser } from "./pro-camera-control.js";
import { parseForwardPort } from "./server.js";

export const PRO_CAMERA_SERVER_CLASS = "com.ghosthands.dualcam.ProCameraServer";
export const DEVICE_PRO_CAMERA_DEX_PATH = DEVICE_DUAL_CAMERA_DEX_PATH;
export const PRO_CAMERA_PUSH_TIMEOUT_MS = 30_000;
export const PRO_FIRST_FRAME_TIMEOUT_MS = 15_000;
export const PRO_SET_TIMEOUT_MS = 5_000;
/** Another lens, size, frame rate or bit rate means a new camera session on the phone. */
export const PRO_RESTART_SET_TIMEOUT_MS = 12_000;
/** Without a picture for this long, plus the exposure and any photo, the camera counts as broken. */
export const PRO_STALL_MS = 15_000;
const STALL_CHECK_MS = 1_000;
export const PRO_PHOTO_TIMEOUT_MS = 60_000;
const PRO_PHOTO_EXTRA_SHOT_MS = 15_000;
const PRO_PHOTO_RAW_MS = 15_000;

/** How long a photo request may take: longer for bursts, brackets and RAW files over Wi-Fi. */
export function proPhotoTimeoutMs(request: PhotoRequest): number {
  const shots = request.bracket?.length ?? request.count;
  const raw = request.format === "raw" || request.format === "both";
  return PRO_PHOTO_TIMEOUT_MS + Math.max(0, shots - 1) * PRO_PHOTO_EXTRA_SHOT_MS + (raw ? PRO_PHOTO_RAW_MS : 0);
}

export type ProCameraSessionEvent =
  | CameraSessionEvent
  | { readonly type: "measured"; readonly measured: Measured };

export interface ProCameraSessionOptions {
  readonly settings: ProSettings;
  readonly camera: CameraSource;
  readonly facing: "front" | "back";
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly audioSource?: AudioSource | undefined;
}

export interface ManagedSoundSession {
  start(): void | Promise<void>;
  stop(): void;
}

export interface ProCameraSessionDeps {
  readonly runAdb: AdbRunner;
  readonly spawnAdb: AdbSpawner;
  readonly connect: (port: number) => Duplex;
  readonly serverPath: string;
  readonly serverVersion: string;
  readonly dexPath: string | undefined;
  readonly exists: (path: string) => boolean;
  readonly options: ProCameraSessionOptions;
  readonly forwards?: ForwardTracker;
  readonly log?: (line: string) => void;
  readonly sleep?: (ms: number) => Promise<void>;
  /** Tests replace the scrcpy sound session with a fake. */
  readonly soundSessionFactory?: (
    options: CameraSessionOptions,
    onEvent: (event: CameraSessionEvent) => void,
  ) => ManagedSoundSession;
}

export interface ProPhoto {
  readonly photo: PhotoTaken;
  readonly data: Uint8Array;
}

export interface ManagedProCameraSession {
  start(): Promise<void>;
  stop(): void;
  change(change: ProChange): Promise<ProSettings>;
  photo(request: PhotoRequest): Promise<readonly ProPhoto[]>;
  /** Raw SPS/PPS from the newest codec configuration packet, once seen. */
  latestConfig(): Uint8Array | undefined;
}

interface PendingCommand {
  readonly resolve: (value: { readonly settings?: ProSettings | undefined; readonly pictures: readonly ProPhoto[] }) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
  readonly pictures: ProPhoto[];
}

interface AwaitingPicture {
  readonly id: number;
  readonly photo: PhotoTaken;
}

/** Builds argv for app_process to list the phone's lenses. */
export function proCameraListShellArgs(dexPath: string): readonly string[] {
  return ["shell", `CLASSPATH=${dexPath}`, "app_process", "/", PRO_CAMERA_SERVER_CLASS, "list"];
}

/** Builds argv for app_process to run the pro camera with one JSON settings object. */
export function proCameraRunShellArgs(
  dexPath: string,
  videoSocket: string,
  controlSocket: string,
  settings: ProSettings,
): readonly string[] {
  const encoded = Buffer.from(JSON.stringify(settings), "utf8").toString("base64");
  return [
    "shell",
    // Without this the phone kills the program when adb ends, before it has closed the camera.
    "trap '' HUP;",
    `CLASSPATH=${dexPath}`,
    "app_process",
    "/",
    PRO_CAMERA_SERVER_CLASS,
    "run",
    videoSocket,
    controlSocket,
    encoded,
  ];
}

const LISTENING_LINE = "Ghosthands pro camera listening";
const LISTEN_ATTEMPTS = 300;
const LISTEN_DELAY_MS = 50;
const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * One ProCameraServer session: the phone's video wire plus the command and photo control wire.
 * An optional sound source is a second scrcpy session without video, started and stopped with this one.
 */
export class ProCameraSession implements ManagedProCameraSession {
  private stopping = false;
  private failing = false;
  private server: AdbProcess | undefined;
  private video: Duplex | undefined;
  private control: Duplex | undefined;
  private sound: ManagedSoundSession | undefined;
  private readonly ports: Partial<Record<"video" | "control", number>> = {};
  private readonly controlParser = new ProControlParser();
  private readonly pending = new Map<number, PendingCommand>();
  private awaitingPicture: AwaitingPicture | undefined;
  private nextId = 1;
  private currentSettings: ProSettings;
  private lastConfigData: Uint8Array | undefined;
  private parser: DualCameraWireParser | undefined;
  private assembler: VideoAssembler | undefined;
  private width: number;
  private height: number;
  private running = false;
  private listening = false;
  private suffix = "";
  private lastFrameAt = 0;
  private stallTimer: ReturnType<typeof setInterval> | undefined;
  /** Time allowed for the photos the phone still has to finish. */
  private photosTakeMs = 0;
  private lastServerLine = "";
  private firstFrameTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    readonly serial: string,
    private readonly deps: ProCameraSessionDeps,
    private readonly onEvent: (event: ProCameraSessionEvent) => void,
  ) {
    this.currentSettings = deps.options.settings;
    this.width = deps.options.width;
    this.height = deps.options.height;
  }

  async start(): Promise<void> {
    this.onEvent({ type: "status", status: "starting" });
    try {
      await this.startServer();
      if (this.stopping) return;
      await this.waitUntilListening();
      if (this.stopping) return;
      this.firstFrameTimer = setTimeout(() => {
        this.firstFrameTimer = undefined;
        if (!this.stopping) this.endStuck("The camera program sent no picture in time.");
      }, PRO_FIRST_FRAME_TIMEOUT_MS);
      // The phone sends nothing before both sockets are open, so open both without waiting for video.
      this.attachVideo();
      this.attachControl();
      if (this.deps.options.audioSource !== undefined) await this.startSound();
    } catch (error) {
      this.fail(error instanceof Error ? error.message : String(error));
    }
  }

  stop(): void {
    if (this.stopping) return;
    this.rejectPending("The camera stopped.");
    this.shutdown();
    this.onEvent({ type: "status", status: "stopped" });
  }

  async change(change: ProChange): Promise<ProSettings> {
    const parsed = proChangeSchema.parse(change);
    const result = await this.send(
      (id) => ({ id, do: "set", change: parsed }),
      // The phone works through its commands one by one, so a change waits for a photo that is still coming.
      (RESTART_SETTINGS.some((key) => parsed[key] !== undefined) ? PRO_RESTART_SET_TIMEOUT_MS : PRO_SET_TIMEOUT_MS) + this.photosTakeMs,
      "set",
      "The camera did not answer the setting in time.",
    );
    const settings =
      result.settings ??
      proSettingsSchema.parse({
        ...this.currentSettings,
        ...Object.fromEntries(Object.entries(parsed).filter(([, value]) => value !== undefined)),
      });
    this.currentSettings = settings;
    this.updateSize(settings.width, settings.height);
    return settings;
  }

  async photo(request: PhotoRequest): Promise<readonly ProPhoto[]> {
    const parsed = photoRequestSchema.parse(request);
    const takesMs = proPhotoTimeoutMs(parsed) + this.photosTakeMs;
    this.photosTakeMs += proPhotoTimeoutMs(parsed);
    const result = await this.send(
      (id) => ({ id, do: "photo", photo: parsed }),
      takesMs,
      "photo",
      "The camera did not take the picture in time.",
    ).finally(() => {
      this.photosTakeMs -= proPhotoTimeoutMs(parsed);
    });
    if (result.settings !== undefined) this.currentSettings = result.settings;
    if (result.pictures.length === 0) throw new Error("The camera took no picture.");
    return result.pictures;
  }

  latestConfig(): Uint8Array | undefined {
    return this.lastConfigData;
  }

  private async startServer(): Promise<void> {
    const dexPath = this.deps.dexPath;
    if (dexPath === undefined || dexPath.trim() === "" || !this.deps.exists(dexPath)) {
      throw new Error("The pro camera helper is missing. Build it with pnpm build:dual-camera.");
    }
    await this.deps.runAdb(["-s", this.serial, "push", dexPath, DEVICE_PRO_CAMERA_DEX_PATH], {
      timeoutMs: PRO_CAMERA_PUSH_TIMEOUT_MS,
    });
    if (this.stopping) return;
    const suffix = randomInt(0, 0x7fffffff).toString(16).padStart(8, "0");
    this.suffix = suffix;
    const videoName = `ghosthands_pro_video_${suffix}`;
    const controlName = `ghosthands_pro_control_${suffix}`;
    await this.addForward("video", videoName);
    await this.addForward("control", controlName);
    if (this.stopping) return;

    const server = this.deps.spawnAdb([
      "-s",
      this.serial,
      ...proCameraRunShellArgs(DEVICE_PRO_CAMERA_DEX_PATH, videoName, controlName, this.currentSettings),
    ]);
    this.server = server;
    let output = "";
    const onLine = (chunk: Buffer) => {
      if (!this.listening) {
        output += chunk.toString("utf8");
        this.listening = output.includes(LISTENING_LINE);
      }
      for (const line of chunk.toString("utf8").split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed === "") continue;
        this.lastServerLine = trimmed;
        this.deps.log?.(`[pro camera ${this.serial}] ${trimmed}`);
      }
    };
    server.stdout?.on("data", onLine);
    server.stderr?.on("data", onLine);
    server.once("error", (error) => {
      if (!this.stopping) this.fail(`Could not start adb: ${error.message}`);
    });
    server.once("exit", (code) => {
      if (!this.stopping) {
        const detail = this.lastServerLine === "" ? "" : ` ${this.lastServerLine}`;
        this.fail(`The camera program stopped (exit code ${code ?? "none"}).${detail}`);
      }
    });
  }

  private async addForward(kind: "video" | "control", name: string): Promise<void> {
    const result = await this.deps.runAdb(["-s", this.serial, "forward", "tcp:0", `localabstract:${name}`]);
    const port = parseForwardPort(result.toString("utf8"));
    this.ports[kind] = port;
    this.deps.forwards?.add(this.serial, port);
  }

  /** adb accepts a connection even when nobody listens on the phone, so wait for the program to say it's ready. */
  private async waitUntilListening(): Promise<void> {
    const sleep = this.deps.sleep ?? defaultSleep;
    for (let attempt = 0; attempt < LISTEN_ATTEMPTS && !this.listening; attempt++) {
      if (this.stopping) return;
      await sleep(LISTEN_DELAY_MS);
    }
    if (!this.listening && !this.stopping) {
      throw new Error("Could not reach the pro camera on the device. Check that the phone is unlocked and no other app is using the camera.");
    }
  }

  private attachVideo(): void {
    const port = this.ports.video;
    if (port === undefined || this.stopping) return;
    const video = this.deps.connect(port);
    this.video = video;
    const parser = new DualCameraWireParser(this.deps.options.facing, this.width, this.height);
    const assembler = new VideoAssembler();
    assembler.session(this.width, this.height);
    this.parser = parser;
    this.assembler = assembler;
    const handle = (chunk: Buffer) => {
      try {
        for (const packet of parser.feed(chunk)) {
          if (packet.type === "config") {
            this.lastConfigData = packet.data;
            for (const event of assembler.packet({ config: true, keyFrame: true, pts: packet.pts, data: packet.data })) {
              if (!this.running && event.type === "config") {
                this.running = true;
                this.onEvent({ type: "status", status: "running" });
              }
              this.onEvent(event);
            }
            continue;
          }
          for (const event of assembler.packet({
            config: false,
            keyFrame: packet.key,
            pts: packet.pts,
            data: packet.data,
          })) {
            if (!this.running && event.type === "frame") {
              this.running = true;
              this.onEvent({ type: "status", status: "running" });
            }
            if (event.type === "frame") {
              this.clearFirstFrameTimer();
              this.watchForStall();
            }
            this.onEvent(event);
          }
        }
      } catch (error) {
        this.fail(error instanceof Error ? error.message : String(error));
      }
    };
    video.on("data", handle);
    video.once("close", () => {
      if (!this.stopping) this.fail("The connection to the camera closed.");
    });
    video.on("error", () => undefined);
    video.resume();
  }

  private attachControl(): void {
    const port = this.ports.control;
    if (port === undefined || this.stopping) return;
    const control = this.deps.connect(port);
    this.control = control;
    const handle = (chunk: Buffer) => {
      try {
        for (const message of this.controlParser.feed(chunk)) {
          if (message.type === "picture") {
            this.handlePicture(message.data);
          } else {
            this.handleAnswer(message.answer);
          }
        }
      } catch (error) {
        this.fail(error instanceof Error ? error.message : String(error));
      }
    };
    control.on("data", handle);
    control.once("close", () => {
      if (!this.stopping) this.fail("The connection to the camera closed.");
    });
    control.on("error", () => undefined);
    control.resume();
  }

  private handleAnswer(answer: ProAnswer): void {
    if ("event" in answer) {
      if (answer.event === "measured") {
        this.onEvent({ type: "measured", measured: answer.measured });
        return;
      }
      if (this.awaitingPicture !== undefined) {
        this.fail("The camera program sent a picture description while another picture was still coming.");
        return;
      }
      this.awaitingPicture = { id: answer.id, photo: answer.photo };
      return;
    }
    const pending = this.pending.get(answer.id);
    if (pending === undefined) return;
    this.pending.delete(answer.id);
    clearTimeout(pending.timer);
    if (!answer.ok) {
      pending.reject(new Error(answer.error.trim() === "" ? "The camera refused the command." : answer.error.trim()));
      return;
    }
    if (answer.settings !== undefined) this.currentSettings = answer.settings;
    pending.resolve({ ...(answer.settings === undefined ? {} : { settings: answer.settings }), pictures: pending.pictures });
  }

  private handlePicture(data: Uint8Array): void {
    const awaiting = this.awaitingPicture;
    if (awaiting === undefined) {
      this.fail("The camera program sent a picture nobody asked for.");
      return;
    }
    this.awaitingPicture = undefined;
    if (data.length !== awaiting.photo.bytes) {
      this.fail("The camera program sent a picture with the wrong size.");
      return;
    }
    const pending = this.pending.get(awaiting.id);
    if (pending === undefined) return;
    pending.pictures.push({ photo: awaiting.photo, data });
  }

  private send(
    make: (id: number) => Parameters<typeof encodeProCommand>[0],
    timeoutMs: number,
    _kind: "set" | "photo",
    timeoutMessage: string,
  ): Promise<{ readonly settings?: ProSettings | undefined; readonly pictures: readonly ProPhoto[] }> {
    const control = this.control;
    if (this.stopping || control === undefined) {
      return Promise.reject(new Error("The camera is not running."));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error(timeoutMessage));
      }, timeoutMs);
      const entry: PendingCommand = { resolve, reject, timer, pictures: [] };
      this.pending.set(id, entry);
      try {
        control.write(encodeProCommand(make(id)));
      } catch (error) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private updateSize(width: number, height: number): void {
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.parser?.setSize(width, height);
    this.assembler?.session(width, height);
  }

  private async startSound(): Promise<void> {
    const audioSource = this.deps.options.audioSource;
    if (audioSource === undefined) return;
    const options: CameraSessionOptions = {
      video: false,
      camera: this.deps.options.camera,
      width: this.deps.options.width,
      height: this.deps.options.height,
      fps: this.deps.options.fps,
      audioSource,
    };
    const onEvent = (event: CameraSessionEvent) => this.onSoundEvent(event);
    const sound =
      this.deps.soundSessionFactory?.(options, onEvent) ??
      new CameraSession(
        this.serial,
        {
          runAdb: this.deps.runAdb,
          spawnAdb: this.deps.spawnAdb,
          connect: this.deps.connect,
          serverPath: this.deps.serverPath,
          serverVersion: this.deps.serverVersion,
          options,
          ...(this.deps.forwards === undefined ? {} : { forwards: this.deps.forwards }),
          ...(this.deps.log === undefined ? {} : { log: this.deps.log }),
          ...(this.deps.sleep === undefined ? {} : { sleep: this.deps.sleep }),
        },
        onEvent,
      );
    this.sound = sound;
    try {
      await sound.start();
    } catch (error) {
      this.onEvent({
        type: "audioError",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private onSoundEvent(event: CameraSessionEvent): void {
    if (this.stopping) return;
    switch (event.type) {
      case "audio":
      case "audioError":
        this.onEvent(event);
        break;
      case "status":
        if (event.status === "error") {
          this.onEvent({ type: "audioError", message: event.message ?? "The phone's sound stream stopped." });
        }
        break;
      default:
        break;
    }
  }

  private rejectPending(message: string): void {
    for (const [id, pending] of this.pending) {
      this.pending.delete(id);
      clearTimeout(pending.timer);
      pending.reject(new Error(message));
    }
    this.awaitingPicture = undefined;
  }

  private fail(message: string): void {
    if (this.stopping || this.failing) return;
    this.failing = true;
    this.clearFirstFrameTimer();
    this.rejectPending(message);
    this.shutdown();
    this.onEvent({ type: "status", status: "error", message });
  }

  /** A stuck program would keep the camera, so nothing else could open it. Its socket name picks out only this one. */
  private endStuck(message: string): void {
    const suffix = this.suffix;
    this.fail(message);
    if (suffix === "") return;
    // The brackets keep the pattern from matching the shell that runs it.
    void this.deps.runAdb(["-s", this.serial, "shell", "pkill", "-9", "-f", `'[g]hosthands_pro_video_${suffix}'`]).catch(() => undefined);
  }

  private watchForStall(): void {
    this.lastFrameAt = Date.now();
    this.stallTimer ??= setInterval(() => {
      const exposureMs = typeof this.currentSettings.shutterNs === "number" ? this.currentSettings.shutterNs / 1e6 : 0;
      if (Date.now() - this.lastFrameAt > PRO_STALL_MS + 2 * exposureMs + this.photosTakeMs) {
        this.endStuck("The camera stopped sending pictures.");
      }
    }, STALL_CHECK_MS);
  }

  private clearFirstFrameTimer(): void {
    if (this.firstFrameTimer === undefined) return;
    clearTimeout(this.firstFrameTimer);
    this.firstFrameTimer = undefined;
  }

  private shutdown(): void {
    if (this.stopping) return;
    this.stopping = true;
    clearInterval(this.stallTimer);
    this.clearFirstFrameTimer();
    this.video?.destroy();
    this.control?.destroy();
    this.sound?.stop();
    this.server?.kill();
    this.removeForwards();
  }

  private removeForwards(): void {
    for (const kind of ["video", "control"] as const) {
      const port = this.ports[kind];
      if (port === undefined) continue;
      delete this.ports[kind];
      this.deps.forwards?.remove(this.serial, port);
      void this.deps.runAdb(["-s", this.serial, "forward", "--remove", `tcp:${port}`]).catch(() => undefined);
    }
  }
}
