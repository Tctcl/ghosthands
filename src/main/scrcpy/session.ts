import type { Duplex } from "node:stream";
import type { AdbProcess, AdbRunner, AdbSpawner } from "../adb.js";
import type { ForwardTracker } from "../forwards.js";
import {
  CopyKey,
  encodeGetClipboard,
  encodeHidKey,
  encodeHidText,
  encodeKeyboardCreate,
  encodeKeycode,
  encodeResetVideo,
  encodeScroll,
  encodeSetClipboard,
  encodeSetScreenPowerMode,
  encodeStartApp,
  encodeText,
  encodeTouch,
  KEYCODE_WAKEUP,
  KeyAction,
  META_CTRL,
  MotionAction,
  POINTER_ID_GENERIC_FINGER,
  ScreenPowerMode,
} from "./control.js";
import { DeviceMessageParser } from "./device-messages.js";
import { VideoAssembler, type VideoEvent } from "./h264.js";
import {
  DEFAULT_VIDEO_OPTIONS,
  DEVICE_SERVER_PATH,
  parseForwardPort,
  randomScid,
  serverShellArgs,
  socketName,
  type NewDisplayOptions,
  type VideoOptions,
} from "./server.js";
import { CODEC_H264, VideoStreamParser } from "./stream.js";
import type { ScreenInput } from "../../shared/screen.js";

export type SessionStatus = "starting" | "running" | "stopped" | "error";

/** Options for one screen session: the main screen, or a room's virtual display. */
export interface SessionOptions {
  /** Display id in Ghosthands: "main" or a room id. */
  readonly display?: string;
  /** App package launched into the session's display after it starts (start_app). */
  readonly app?: string;
  /** Creates a scrcpy virtual display with `new_display=WIDTHxHEIGHT/DPI`. */
  readonly virtualDisplay?: NewDisplayOptions;
  /** Keeps the phone's own screen off while mirroring: no wake key, screen power off control message. */
  readonly keepScreenOff?: boolean;
  /** Physical Android display id to mirror (main is 0). */
  readonly androidDisplayId?: number;
  /** Overrides the session's video size, frame rate and bit rate (used by the grid). */
  readonly video?: VideoOptions;
}

export type SessionEvent =
  | { readonly type: "status"; readonly status: SessionStatus; readonly message?: string }
  | VideoEvent
  /** The device's clipboard text, sent after a copy or cut the user asked for. */
  | { readonly type: "clipboard"; readonly text: string };

export interface SessionDeps {
  readonly runAdb: AdbRunner;
  readonly spawnAdb: AdbSpawner;
  /** Opens a TCP connection to 127.0.0.1:port. */
  readonly connect: (port: number) => Duplex;
  /** Local path of the pinned scrcpy-server file. */
  readonly serverPath: string;
  /** Its version, sent to the server, which refuses any other. */
  readonly serverVersion: string;
  readonly video?: VideoOptions;
  /** Waits between attempts to reach the server while it starts. */
  readonly sleep?: (ms: number) => Promise<void>;
  readonly log?: (line: string) => void;
  /** Remembers port forwards so leftovers of a crash can be removed on the next start. */
  readonly forwards?: ForwardTracker;
}

const CONNECT_ATTEMPTS = 100;
const CONNECT_DELAY_MS = 100;
const PUSH_TIMEOUT_MS = 30_000;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface ClipboardWaiter {
  readonly resolve: (text: string) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout> | undefined;
}

/** Android drops keys sent right after a keyboard is plugged in. */
const KEYBOARD_READY_MS = 400;

/**
 * One scrcpy session showing a device's main screen, with control.
 * Started once, stopped once; make a new one to reconnect.
 */
export class ScrcpySession {
  private stopping = false;
  private port: number | undefined;
  private server: AdbProcess | undefined;
  private video: Duplex | undefined;
  private control: Duplex | undefined;
  private width = 0;
  private height = 0;
  private lastServerLine = "";
  private appStarted = false;
  private readonly clipboardWaiters: ClipboardWaiter[] = [];
  private uhidKeyboardCreated = false;
  private newDisplayId: number | undefined;
  /** Keys typed before Android has registered the keyboard; undefined once it has. */
  private waitingForKeyboard: ScreenInput[] | undefined;

  constructor(
    readonly serial: string,
    private readonly deps: SessionDeps,
    private readonly onEvent: (event: SessionEvent) => void,
    private readonly options: SessionOptions = {},
  ) {}

  async start(): Promise<void> {
    this.onEvent({ type: "status", status: "starting" });
    try {
      await this.startServer();
      await this.connectSockets();
    } catch (error) {
      this.fail(error instanceof Error ? error.message : String(error));
    }
  }

  /** Current video size, which touch positions are relative to. */
  size(): { width: number; height: number } | undefined {
    return this.width > 0 && this.height > 0 ? { width: this.width, height: this.height } : undefined;
  }

  /** The number Android gave the display this session created, once the server has said it. */
  androidDisplayId(): number | undefined {
    return this.newDisplayId;
  }

  input(input: ScreenInput): void {
    const control = this.control;
    const size = this.size();
    if (control === undefined || size === undefined) return;
    if (input.kind === "hidKey" || input.kind === "hidText") {
      if (!this.uhidKeyboardCreated) {
        this.uhidKeyboardCreated = true;
        this.waitingForKeyboard = [];
        control.write(encodeKeyboardCreate());
        setTimeout(() => this.typeWaiting(), KEYBOARD_READY_MS);
      }
      if (this.waitingForKeyboard !== undefined) {
        this.waitingForKeyboard.push(input);
        return;
      }
    }
    for (const message of encodeInput(input, size)) control.write(message);
  }

  /** Types what came in while Android was still registering the new keyboard. */
  private typeWaiting(): void {
    const waiting = this.waitingForKeyboard ?? [];
    this.waitingForKeyboard = undefined;
    if (this.stopping) return;
    for (const input of waiting) this.input(input);
  }

  /** Puts text on the device clipboard; with `paste`, also pastes it where the cursor is. */
  setClipboard(text: string, paste: boolean): void {
    this.control?.write(encodeSetClipboard(text, paste));
  }

  /** Asks the device for its clipboard text and waits a bounded time for the answer. */
  getClipboard(timeoutMs = 3000): Promise<string> {
    const control = this.control;
    if (this.stopping || control === undefined) {
      return Promise.reject(new Error("The screen is not ready. Open the device screen and try again."));
    }
    return new Promise<string>((resolve, reject) => {
      const entry: ClipboardWaiter = { resolve, reject, timer: undefined };
      const timer = setTimeout(() => {
        const index = this.clipboardWaiters.indexOf(entry);
        if (index !== -1) this.clipboardWaiters.splice(index, 1);
        reject(new Error("The device did not answer the clipboard request. Check that the phone is unlocked, then try again."));
      }, timeoutMs);
      this.clipboardWaiters.push({ resolve, reject, timer });
      control.write(encodeGetClipboard(CopyKey.none));
    });
  }

  /** Starts an app by package name. The device gives no answer if it can't. */
  startApp(name: string): void {
    this.control?.write(encodeStartApp(name));
  }

  /** Turns the screen on without unlocking the device. */
  wake(): void {
    if (this.stopping) return;
    this.control?.write(encodeKeycode(KeyAction.down, KEYCODE_WAKEUP));
    this.control?.write(encodeKeycode(KeyAction.up, KEYCODE_WAKEUP));
  }

  /** Sends the video from the beginning again, for a window that joined late or reloaded. */
  resendVideo(): void {
    if (this.stopping) return;
    this.control?.write(encodeResetVideo());
  }

  stop(): void {
    this.shutdown();
    this.onEvent({ type: "status", status: "stopped" });
  }

  private async startServer(): Promise<void> {
    const { runAdb, spawnAdb, serverPath, serverVersion } = this.deps;
    await runAdb(["-s", this.serial, "push", serverPath, DEVICE_SERVER_PATH], { timeoutMs: PUSH_TIMEOUT_MS });
    const scid = randomScid();
    const forward = await runAdb(["-s", this.serial, "forward", "tcp:0", `localabstract:${socketName(scid)}`]);
    this.port = parseForwardPort(forward.toString("utf8"));
    this.deps.forwards?.add(this.serial, this.port);
    if (this.stopping) {
      this.removeForward();
      return;
    }

    const video = this.options.video ?? this.deps.video ?? DEFAULT_VIDEO_OPTIONS;
    const server = spawnAdb([
      "-s",
      this.serial,
      "shell",
      ...serverShellArgs(
        serverVersion,
        scid,
        video,
        {
          ...(this.options.virtualDisplay === undefined ? {} : { newDisplay: this.options.virtualDisplay }),
          ...(this.options.app === undefined ? {} : { opensApp: true }),
          ...(this.options.keepScreenOff === true ? { keepScreenOff: true } : {}),
          ...(this.options.androidDisplayId === undefined ? {} : { displayId: this.options.androidDisplayId }),
        },
      ),
    ]);
    this.server = server;
    const onLine = (chunk: Buffer) => {
      for (const line of chunk.toString("utf8").split(/\r?\n/)) {
        if (line.trim() === "") continue;
        this.lastServerLine = line.trim();
        const display = /New display: .*\(id=(\d+)\)/.exec(line);
        if (display !== null) this.newDisplayId = Number(display[1]);
        this.deps.log?.(`[scrcpy ${this.serial}] ${line.trim()}`);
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

  private async connectSockets(): Promise<void> {
    const port = this.port;
    if (port === undefined || this.stopping) return;
    const sleep = this.deps.sleep ?? defaultSleep;

    // Through `adb forward`, a connection opens even before the server listens and then
    // closes at once. The server's dummy byte tells a real connection apart.
    let first: { socket: Duplex; data: Buffer } | undefined;
    for (let attempt = 0; attempt < CONNECT_ATTEMPTS && first === undefined; attempt++) {
      if (this.stopping) return;
      first = await this.tryConnect(port);
      if (first === undefined) await sleep(CONNECT_DELAY_MS);
    }
    if (first === undefined) {
      throw new Error("Could not reach scrcpy-server on the device. Check that the phone is unlocked and try again.");
    }
    this.video = first.socket;
    this.control = this.deps.connect(port);
    // The device answers clipboard requests on the control socket. Other messages are dropped.
    const deviceMessages = new DeviceMessageParser();
    this.control.on("data", (chunk: Buffer) => {
      try {
        for (const message of deviceMessages.feed(chunk)) {
          if (message.type === "clipboard") {
            const waiter = this.clipboardWaiters.shift();
            if (waiter !== undefined) {
              clearTimeout(waiter.timer);
              waiter.resolve(message.text);
            } else {
              this.onEvent({ type: "clipboard", text: message.text });
            }
          }
        }
      } catch (error) {
        this.fail(error instanceof Error ? error.message : String(error));
      }
    });
    this.control.on("error", () => undefined);
    // Connect without waking: keep the phone's own panel off with scrcpy's screen power
    // control message (never KEYCODE_WAKEUP). power_off_on_close also covers a crash exit.
    if (this.options.keepScreenOff === true) {
      this.control.write(encodeSetScreenPowerMode(ScreenPowerMode.off));
    }
    // scrcpy-server waits up to a second for the new virtual display id, so ask for the room's app
    // as soon as the control socket is open. Waiting for the first video frame could deadlock an
    // empty virtual display that only starts drawing once the app launches.
    const app = this.options.app;
    if (app !== undefined && !this.appStarted) {
      this.appStarted = true;
      this.startApp(app);
    }

    const parser = new VideoStreamParser({ dummyByte: true, deviceMeta: true });
    const assembler = new VideoAssembler();
    let running = false;
    const handle = (chunk: Buffer) => {
      for (const event of parser.feed(chunk)) {
        switch (event.type) {
          case "codec":
            if (event.codecId !== CODEC_H264) this.fail("The device sent a video codec other than H.264.");
            break;
          case "disabled":
            this.fail(event.error ? "scrcpy-server reported a configuration error." : "The device disabled video.");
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
    };
    handle(first.data);
    this.video.on("data", handle);
    this.video.on("close", () => {
      if (!this.stopping) this.fail("The connection to the device closed.");
    });
    this.video.on("error", () => undefined);
    this.video.resume();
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
    for (const waiter of this.clipboardWaiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error("The screen stopped before the clipboard request was answered."));
    }
    this.video?.destroy();
    this.control?.destroy();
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

/** Turns one validated input from the UI into control messages for the current video size. */
export function encodeInput(input: ScreenInput, size: { width: number; height: number }): Uint8Array[] {
  switch (input.kind) {
    case "touch": {
      const action = MotionAction[input.action];
      const pointerId = input.pointerId === undefined ? POINTER_ID_GENERIC_FINGER : BigInt(input.pointerId);
      return [
        encodeTouch(action, { x: input.x, y: input.y, ...size }, input.action === "up" ? 0 : 1, pointerId),
      ];
    }
    case "scroll":
      return [encodeScroll({ x: input.x, y: input.y, ...size }, input.dx, input.dy)];
    case "key": {
      const meta = input.ctrl ? META_CTRL : 0;
      return [encodeKeycode(KeyAction.down, input.keycode, 0, meta), encodeKeycode(KeyAction.up, input.keycode, 0, meta)];
    }
    case "text":
      return encodeText(input.text);
    case "hidKey":
      return encodeHidKey(input.key, input.modifiers);
    case "hidText":
      return encodeHidText(input.text);
    case "clipboard":
      // Paste needs the PC clipboard, which only the main process reads: see ScreenManager.paste.
      return input.action === "paste" ? [] : [encodeGetClipboard(input.action === "copy" ? CopyKey.copy : CopyKey.cut)];
  }
}
