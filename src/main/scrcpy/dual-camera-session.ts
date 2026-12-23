import { randomInt } from "node:crypto";
import type { Duplex } from "node:stream";
import type { DualCameraEvent, DualCameraFacing } from "../../shared/dual-camera.js";
import type { AdbProcess, AdbRunner, AdbSpawner } from "../adb.js";
import type { ForwardTracker } from "../forwards.js";
import { DualCameraWireParser } from "./dual-camera-wire.js";
import { parseForwardPort } from "./server.js";

export const DEVICE_DUAL_CAMERA_DEX_PATH = "/data/local/tmp/ghosthands-dual-camera.dex";
export const DUAL_CAMERA_SERVER_CLASS = "com.ghosthands.dualcam.DualCameraServer";
export const DUAL_CAMERA_HELPER_NOT_BUILT = "Both cameras need the helper built: run pnpm build:dual-camera";
const PUSH_TIMEOUT_MS = 30_000;

export interface DualCameraSessionDeps {
  readonly runAdb: AdbRunner;
  readonly spawnAdb: AdbSpawner;
  readonly connect: (port: number) => Duplex;
  readonly dexPath: string | undefined;
  readonly exists: (path: string) => boolean;
  readonly forwards?: ForwardTracker;
  readonly log?: (line: string) => void;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly width: number;
  readonly height: number;
  readonly bitRate: number;
  readonly fps: number;
}

export interface ManagedDualCameraSession {
  start(): Promise<void>;
  stop(): void;
}

export type DualCameraSessionFactory = (
  serial: string,
  onEvent: (event: DualCameraEvent) => void,
) => ManagedDualCameraSession;

/** Builds argv for app_process. adb receives an argument array, never a shell string. */
export function dualCameraShellArgs(
  dexPath: string,
  backSocket: string,
  frontSocket: string,
  width: number,
  height: number,
  bitRate: number,
  fps: number,
): readonly string[] {
  return [
    "shell",
    `CLASSPATH=${dexPath}`,
    "app_process",
    "/",
    DUAL_CAMERA_SERVER_CLASS,
    backSocket,
    frontSocket,
    String(width),
    String(height),
    String(bitRate),
    String(fps),
  ];
}

interface SocketWithFirstData {
  readonly socket: Duplex;
  readonly first: Buffer;
}

/** One on-phone concurrent capture and its two forwarded H.264 streams. */
export class DualCameraSession implements ManagedDualCameraSession {
  private stopping = false;
  private failing = false;
  private server: AdbProcess | undefined;
  private readonly sockets: Partial<Record<DualCameraFacing, Duplex>> = {};
  private readonly ports: Partial<Record<DualCameraFacing, number>> = {};
  private readonly configured = new Set<DualCameraFacing>();
  private lastServerLine = "";

  constructor(
    readonly serial: string,
    private readonly deps: DualCameraSessionDeps,
    private readonly onEvent: (event: DualCameraEvent) => void,
  ) {}

  async start(): Promise<void> {
    this.onEvent({ type: "status", serial: this.serial, status: "starting" });
    try {
      await this.startServer();
      if (this.stopping) return;
      const sockets = await this.connectStreams();
      if (this.stopping) return;
      this.attachStream("back", sockets.back);
      this.attachStream("front", sockets.front);
    } catch (error) {
      const message = this.userMessage(error);
      this.fail(message);
      throw new Error(message, { cause: error });
    }
  }

  stop(): void {
    if (this.stopping) return;
    this.stopping = true;
    for (const socket of Object.values(this.sockets)) socket?.destroy();
    this.server?.kill();
    this.removeForwards();
    this.onEvent({ type: "status", serial: this.serial, status: "stopped" });
  }

  private async startServer(): Promise<void> {
    const dexPath = this.deps.dexPath;
    if (dexPath === undefined || dexPath.trim() === "" || !this.deps.exists(dexPath)) {
      throw new Error(DUAL_CAMERA_HELPER_NOT_BUILT);
    }
    await this.deps.runAdb(["-s", this.serial, "push", dexPath, DEVICE_DUAL_CAMERA_DEX_PATH], {
      timeoutMs: PUSH_TIMEOUT_MS,
    });
    const suffix = randomInt(0, 0x7fffffff).toString(16).padStart(8, "0");
    const backName = `ghosthands_dual_back_${suffix}`;
    const frontName = `ghosthands_dual_front_${suffix}`;
    await this.addForward("back", backName);
    await this.addForward("front", frontName);
    const server = this.deps.spawnAdb([
      "-s",
      this.serial,
      ...dualCameraShellArgs(
        DEVICE_DUAL_CAMERA_DEX_PATH,
        backName,
        frontName,
        this.deps.width,
        this.deps.height,
        this.deps.bitRate,
        this.deps.fps,
      ),
    ]);
    this.server = server;
    const onLine = (chunk: Buffer): void => {
      for (const line of chunk.toString("utf8").split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed === "") continue;
        this.lastServerLine = trimmed;
        this.deps.log?.(`[dual camera ${this.serial}] ${trimmed}`);
      }
    };
    server.stdout?.on("data", onLine);
    server.stderr?.on("data", onLine);
    server.once("error", (error) => {
      if (!this.stopping) this.fail(`The dual-camera helper could not start: ${error.message}`);
    });
    server.once("exit", (code) => {
      if (!this.stopping) {
        const detail = this.lastServerLine === "" ? "" : ` ${this.lastServerLine}`;
        this.fail(`The dual-camera helper stopped${code === null ? "" : ` with code ${code}`}.${detail}`);
      }
    });
  }

  private async addForward(facing: DualCameraFacing, name: string): Promise<void> {
    const result = await this.deps.runAdb(["-s", this.serial, "forward", "tcp:0", `localabstract:${name}`]);
    const port = parseForwardPort(result.toString("utf8"));
    this.ports[facing] = port;
    this.deps.forwards?.add(this.serial, port);
  }

  private async connectStreams(): Promise<Record<DualCameraFacing, SocketWithFirstData>> {
    const backPort = this.ports.back;
    const frontPort = this.ports.front;
    if (backPort === undefined || frontPort === undefined) throw new Error("The dual-camera forward ports are missing.");
    const sleep = this.deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    let lastFailure: string | undefined;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (this.stopping) throw new Error("The dual-camera preview was stopped while starting.");
      const backSocket = this.deps.connect(backPort);
      const frontSocket = this.deps.connect(frontPort);
      const [back, front] = await Promise.all([
        this.firstData(backSocket, 20_000),
        this.firstData(frontSocket, 20_000),
      ]);
      if (back !== undefined && front !== undefined) return { back, front };
      back?.socket.destroy();
      front?.socket.destroy();
      backSocket.destroy();
      frontSocket.destroy();
      if (this.stopping) throw new Error("The dual-camera preview was stopped while starting.");
      lastFailure = this.lastServerLine;
      await sleep(100);
    }
    throw new Error(lastFailure || "Could not reach both camera streams on the device.");
  }

  private firstData(socket: Duplex, timeoutMs: number): Promise<SocketWithFirstData | undefined> {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result: SocketWithFirstData | undefined): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.off("data", onData);
        socket.off("close", onClose);
        socket.off("error", onClose);
        resolve(result);
      };
      const onData = (chunk: Buffer): void => {
        socket.pause();
        finish({ socket, first: chunk });
      };
      const onClose = (): void => finish(undefined);
      const timer = setTimeout(onClose, timeoutMs);
      socket.once("data", onData);
      socket.once("close", onClose);
      socket.once("error", onClose);
    });
  }

  private attachStream(facing: DualCameraFacing, stream: SocketWithFirstData): void {
    this.sockets[facing] = stream.socket;
    const parser = new DualCameraWireParser(facing, this.deps.width, this.deps.height);
    const handle = (chunk: Buffer): void => {
      try {
        for (const packet of parser.feed(chunk)) {
          if (packet.type === "config") {
            this.configured.add(facing);
            this.onEvent({
              type: "config",
              serial: this.serial,
              facing,
              key: packet.key,
              pts: packet.pts,
              data: packet.data,
              width: packet.width,
              height: packet.height,
            });
            if (this.configured.size === 2) {
              this.onEvent({ type: "status", serial: this.serial, status: "running" });
            }
          } else {
            this.onEvent({
              type: "frame",
              serial: this.serial,
              facing,
              key: packet.key,
              pts: packet.pts,
              data: packet.data,
              width: packet.width,
              height: packet.height,
            });
          }
        }
      } catch (error) {
        this.fail(error instanceof Error ? error.message : String(error));
      }
    };
    handle(stream.first);
    stream.socket.on("data", handle);
    stream.socket.once("close", () => {
      if (!this.stopping) this.fail(`The ${facing} camera stream closed.`);
    });
    stream.socket.on("error", () => undefined);
    stream.socket.resume();
  }

  private userMessage(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    if (/unsupported|does not allow|won't open/i.test(message)) {
      return "This device won't open two cameras at once. Stop the other camera app and try again.";
    }
    return message;
  }

  private fail(message: string): void {
    if (this.stopping || this.failing) return;
    this.failing = true;
    this.stopping = true;
    for (const socket of Object.values(this.sockets)) socket?.destroy();
    this.server?.kill();
    this.removeForwards();
    this.onEvent({ type: "status", serial: this.serial, status: "error", message });
  }

  private removeForwards(): void {
    for (const [facing, port] of Object.entries(this.ports) as [DualCameraFacing, number][]) {
      delete this.ports[facing];
      this.deps.forwards?.remove(this.serial, port);
      void this.deps.runAdb(["-s", this.serial, "forward", "--remove", `tcp:${port}`]).catch(() => undefined);
    }
  }
}
