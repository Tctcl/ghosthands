import { randomUUID } from "node:crypto";
import type { ActivityEntry, AgentsEvent, AgentsState, CaptureResult, TokenStorage } from "../../shared/agents.js";
import { displayName, isReady, type Device } from "../../shared/devices.js";
import { inside, mapPoint, shotSize, type Point, type Size } from "../../shared/geometry.js";
import { listDevices, type AdbRunner } from "../adb.js";
import { AndroidKey, type ScreenInput } from "../../shared/screen.js";
import { deviceSizeFrom } from "../device-size.js";
import { deviceSizeOf, extractDumpXml, formatUiTree, parseUiDump } from "../ui-tree.js";
import { AGENT_KEYS, linePath, type AgentKey } from "./gestures.js";
import { connectedAgents, nextSlot, slugNickname, uniqueNickname, type AgentSession } from "./identity.js";
import { PermissionBroker, type Answer, type Capability } from "./permissions.js";

/** An error whose message is meant for the agent. */
export class AgentError extends Error {
  override name = "AgentError";
}

/** The parts of ScreenManager the hub uses. */
export interface ScreenControl {
  isRunning(serial: string): boolean;
  size(serial: string): Size | undefined;
  waitRunning(serial: string, timeoutMs: number): Promise<void>;
  input(serial: string, input: ScreenInput): void;
  startApp(serial: string, name: string): void;
  /** Puts text on the device clipboard and pastes it where the cursor is. */
  pasteText(serial: string, text: string): void;
}

export interface HubDeps {
  readonly screens: ScreenControl;
  readonly runAdb: AdbRunner;
  readonly port: number;
  /** How the single MCP token is stored at rest. */
  readonly tokenStored?: () => TokenStorage;
  /** Sends an event to the window. */
  readonly send: (event: AgentsEvent) => void;
  /** Appends one line to the action log file. */
  readonly appendLog: (line: string) => void;
  readonly screenshotMaxSide: number;
  readonly screenStartTimeoutMs?: number;
  readonly captureTimeoutMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => Date;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Plain printable ASCII (0x20-0x7E), which scrcpy text injection handles reliably. */
function isPlainAscii(text: string): boolean {
  return /^[\x20-\x7E]*$/.test(text);
}

function pointText(x: unknown, y: unknown): string {
  return `(${String(x)}, ${String(y)})`;
}

/** Plain-words summary of a tool call for the activity list and log. Typed text is never included. */
export function summarize(tool: string, args: Readonly<Record<string, unknown>>): string {
  switch (tool) {
    case "screenshot":
      return "took a screenshot";
    case "ui_tree":
      return "read the screen's elements";
    case "list_packages":
      return "listed installed apps";
    case "tap":
      return `tapped at ${pointText(args["x"], args["y"])}`;
    case "long_press":
      return `long-pressed at ${pointText(args["x"], args["y"])}`;
    case "swipe":
      return `swiped from ${pointText(args["x1"], args["y1"])} to ${pointText(args["x2"], args["y2"])}`;
    case "type_text": {
      const text = args["text"];
      const length = typeof text === "string" ? [...text].length : 0;
      return `typed ${length} character${length === 1 ? "" : "s"}`;
    }
    case "clear_text":
      return "cleared the focused field";
    case "key":
      return `pressed ${String(args["key"])}`;
    case "launch_app":
      return `opened ${String(args["package"])}`;
    default:
      return tool;
  }
}

/** Runs async work one at a time, in call order. A failed run still releases the next. */
export class AsyncMutex {
  private locked = false;
  private readonly waiters: (() => void)[] = [];

  run<T>(work: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = (): void => {
        Promise.resolve()
          .then(work)
          .then(
            (value) => {
              resolve(value);
              this.release();
            },
            (error: unknown) => {
              reject(error);
              this.release();
            },
          );
      };
      if (this.locked) {
        this.waiters.push(start);
      } else {
        this.locked = true;
        start();
      }
    });
  }

  private release(): void {
    const next = this.waiters.shift();
    if (next === undefined) this.locked = false;
    else next();
  }
}

export class AgentHub {
  private paused = false;
  private listening = false;
  private error: string | undefined;
  private readonly prompts = new Map<string, (answer: Answer) => void>();
  private readonly captures = new Map<string, (result: CaptureResult) => void>();
  private readonly permissions: PermissionBroker;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => Date;
  /** Live MCP sessions by session id. */
  private readonly sessions = new Map<string, AgentSession>();
  /** Device names by serial, for prompts and the activity list. */
  private readonly names = new Map<string, string>();
  /** One action lock per device serial, so touches never interleave. */
  private readonly deviceLocks = new Map<string, AsyncMutex>();

  constructor(private readonly deps: HubDeps) {
    this.sleep = deps.sleep ?? defaultSleep;
    this.now = deps.now ?? (() => new Date());
    this.permissions = new PermissionBroker((request) => {
      const session = this.findByNickname(request.agentId);
      return new Promise<Answer>((resolve) => {
        const id = randomUUID();
        this.prompts.set(id, resolve);
        this.deps.send({
          kind: "permission",
          prompt: {
            id,
            agentName: request.agentId,
            slot: session?.slot ?? 1,
            serial: request.serial,
            deviceName: this.names.get(request.serial) ?? request.serial,
            capability: request.capability,
          },
        });
      });
    });
  }

  // ---- State shown in the window ----

  state(): AgentsState {
    return {
      port: this.deps.port,
      listening: this.listening,
      error: this.error,
      paused: this.paused,
      connected: connectedAgents(this.sessions.values()),
      tokenStored: this.deps.tokenStored?.() ?? "plain",
    };
  }

  setListening(listening: boolean, error?: string): void {
    this.listening = listening;
    this.error = error;
    this.pushState();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.pushState();
  }

  isPaused(): boolean {
    return this.paused;
  }

  /** Registers a new MCP session under its default nickname and colour slot. */
  openSession(session: AgentSession, clientName?: string): AgentSession {
    if (this.sessions.has(session.id)) return session;
    const others = [...this.sessions.values()];
    session.nickname = uniqueNickname(
      slugNickname(clientName),
      others.map((s) => s.nickname),
    );
    session.slot = nextSlot(others.map((s) => s.slot));
    this.sessions.set(session.id, session);
    this.pushState();
    return session;
  }

  /** Renames a session, suffixing the name when another live session already uses it. */
  setNickname(session: AgentSession, nickname: string): AgentSession {
    const current = this.sessions.get(session.id);
    if (current === undefined) throw new AgentError("This session is no longer connected. Reconnect to Ghosthands.");
    const others = [...this.sessions.values()].filter((s) => s.id !== current.id);
    const next = uniqueNickname(
      slugNickname(nickname),
      others.map((s) => s.nickname),
    );
    if (next === current.nickname) return current;
    this.permissions.forgetAgent(current.nickname);
    current.nickname = next;
    current.slot = nextSlot(others.map((s) => s.slot));
    this.pushState();
    return current;
  }

  closeSession(session: AgentSession): void {
    const current = this.sessions.get(session.id);
    if (current === undefined) return;
    this.sessions.delete(session.id);
    this.permissions.forgetAgent(current.nickname);
    this.pushState();
  }

  private findByNickname(nickname: string): AgentSession | undefined {
    for (const session of this.sessions.values()) if (session.nickname === nickname) return session;
    return undefined;
  }

  answerPermission(id: string, allow: boolean): void {
    const resolve = this.prompts.get(id);
    this.prompts.delete(id);
    resolve?.(allow ? "allow" : "deny");
  }

  captureResult(result: CaptureResult): void {
    const resolve = this.captures.get(result.id);
    this.captures.delete(result.id);
    resolve?.(result);
  }

  // ---- Tools ----

  async listDevices(): Promise<Device[]> {
    const devices = await listDevices(this.deps.runAdb);
    for (const d of devices) this.names.set(d.serial, displayName(d));
    return devices;
  }

  async screenshot(agent: AgentSession, serial: string | undefined): Promise<{ device: Device; jpeg: Uint8Array; size: Size }> {
    return this.act(agent, serial, "view", "screenshot", {}, async (device) => {
      const size = await this.ensureShotSize(device.serial);
      const result = await this.capture(device.serial, size);
      return { device, jpeg: result, size };
    });
  }

  async uiTree(agent: AgentSession, serial: string | undefined): Promise<{ device: Device; text: string; size: Size }> {
    return this.act(agent, serial, "view", "ui_tree", {}, async (device) => {
      const size = await this.ensureShotSize(device.serial);
      const xml = await this.dumpUi(device.serial);
      if (xml === undefined) {
        throw new AgentError("uiautomator couldn't read the screen (it fails while animations run). Try again, or use a screenshot.");
      }
      const nodes = parseUiDump(xml);
      const deviceSize = (await this.readDeviceSize(device.serial)) ?? deviceSizeOf(nodes);
      if (deviceSize === undefined) throw new AgentError("The UI tree was empty. Use a screenshot instead.");
      return { device, text: formatUiTree(nodes, deviceSize, size), size };
    });
  }

  async listPackages(agent: AgentSession, serial: string | undefined, thirdPartyOnly: boolean): Promise<{ device: Device; packages: string[] }> {
    return this.act(agent, serial, "view", "list_packages", {}, async (device) => {
      const output = await this.deps.runAdb(["-s", device.serial, "shell", "pm", "list", "packages", ...(thirdPartyOnly ? ["-3"] : [])]);
      const packages = output
        .toString("utf8")
        .split(/\r?\n/)
        .map((line) => line.trim().replace(/^package:/, ""))
        .filter((line) => /^[\w.]+$/.test(line))
        .toSorted();
      return { device, packages };
    });
  }

  async tap(agent: AgentSession, serial: string | undefined, at: Point): Promise<Device> {
    return this.act(agent, serial, "control", "tap", { ...at }, async (device) => {
      const p = this.toVideo(device.serial, at);
      this.cursor(agent, device, "tap", [p], 0);
      this.deps.screens.input(device.serial, { kind: "touch", action: "down", ...p, pointerId: agent.slot });
      await this.sleep(50);
      this.deps.screens.input(device.serial, { kind: "touch", action: "up", ...p, pointerId: agent.slot });
      return device;
    });
  }

  async longPress(agent: AgentSession, serial: string | undefined, at: Point, durationMs: number): Promise<Device> {
    return this.act(agent, serial, "control", "long_press", { ...at }, async (device) => {
      const p = this.toVideo(device.serial, at);
      this.cursor(agent, device, "long_press", [p], durationMs);
      this.deps.screens.input(device.serial, { kind: "touch", action: "down", ...p, pointerId: agent.slot });
      await this.sleep(durationMs);
      this.deps.screens.input(device.serial, { kind: "touch", action: "up", ...p, pointerId: agent.slot });
      return device;
    });
  }

  async swipe(agent: AgentSession, serial: string | undefined, from: Point, to: Point, durationMs: number): Promise<Device> {
    const args = { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
    return this.act(agent, serial, "control", "swipe", args, async (device) => {
      const a = this.toVideo(device.serial, from);
      const b = this.toVideo(device.serial, to);
      this.cursor(agent, device, "swipe", [a, b], durationMs);
      const path = linePath(a, b, durationMs);
      let elapsed = 0;
      for (const [i, point] of path.entries()) {
        await this.sleep(point.at - elapsed);
        elapsed = point.at;
        const action = i === 0 ? "down" : i === path.length - 1 ? "up" : "move";
        this.deps.screens.input(device.serial, {
          kind: "touch",
          action,
          x: point.x,
          y: point.y,
          pointerId: agent.slot,
        });
      }
      return device;
    });
  }

  async typeText(agent: AgentSession, serial: string | undefined, text: string): Promise<Device> {
    return this.act(agent, serial, "control", "type_text", { text }, async (device) => {
      this.cursor(agent, device, "text", [], 0, `typing ${[...text].length} characters`);
      if (isPlainAscii(text)) {
        this.deps.screens.input(device.serial, { kind: "text", text });
      } else {
        this.deps.screens.pasteText(device.serial, text);
      }
      return device;
    });
  }

  async clearText(agent: AgentSession, serial: string | undefined): Promise<Device> {
    return this.act(agent, serial, "control", "clear_text", {}, async (device) => {
      this.cursor(agent, device, "key", [], 0, "clear text");
      this.deps.screens.input(device.serial, { kind: "key", keycode: AndroidKey.a, ctrl: true });
      this.deps.screens.input(device.serial, { kind: "key", keycode: AndroidKey.del, ctrl: false });
      return device;
    });
  }

  async key(agent: AgentSession, serial: string | undefined, key: AgentKey): Promise<Device> {
    return this.act(agent, serial, "control", "key", { key }, async (device) => {
      this.cursor(agent, device, "key", [], 0, key);
      this.deps.screens.input(device.serial, { kind: "key", keycode: AGENT_KEYS[key], ctrl: false });
      return device;
    });
  }

  async launchApp(agent: AgentSession, serial: string | undefined, packageName: string): Promise<Device> {
    return this.act(agent, serial, "control", "launch_app", { package: packageName }, async (device) => {
      this.cursor(agent, device, "launch", [], 0, packageName);
      this.deps.screens.startApp(device.serial, packageName);
      return device;
    });
  }

  // ---- Internals ----

  /** Runs one tool call: pause check, device choice, permission, the work, and the activity record. */
  private async act<T>(
    agent: AgentSession,
    serial: string | undefined,
    capability: Capability,
    tool: string,
    args: Readonly<Record<string, unknown>>,
    work: (device: Device) => Promise<T>,
  ): Promise<T> {
    if (this.paused) throw new AgentError("The user paused all agents in Ghosthands. Wait until they resume.");
    const device = await this.resolveDevice(serial);
    let ok = false;
    try {
      const answer = await this.permissions.check({ agentId: agent.nickname, serial: device.serial, capability });
      if (answer === "pending") {
        throw new AgentError(
          `The user hasn't answered the permission prompt in Ghosthands yet. Wait a moment, then call ${tool} again.`,
        );
      }
      if (answer === "deny") {
        throw new AgentError(
          `The user did not allow ${agent.nickname} to ${capability === "view" ? "see" : "control"} ${displayName(device)}.`,
        );
      }
      if (this.paused) throw new AgentError("The user paused all agents in Ghosthands. Wait until they resume.");
      const result =
        capability === "control"
          ? await this.lockFor(device.serial).run(() => work(device))
          : await work(device);
      ok = true;
      return result;
    } finally {
      this.record(agent, device, tool, summarize(tool, args), ok);
    }
  }

  private lockFor(serial: string): AsyncMutex {
    let lock = this.deviceLocks.get(serial);
    if (lock === undefined) {
      lock = new AsyncMutex();
      this.deviceLocks.set(serial, lock);
    }
    return lock;
  }

  private async resolveDevice(serial: string | undefined): Promise<Device> {
    const devices = await this.listDevices();
    const ready = devices.filter(isReady);
    if (serial !== undefined) {
      const device = devices.find((d) => d.serial === serial);
      if (device === undefined) throw new AgentError(`No device ${serial}. Call list_devices to see what is connected.`);
      if (!isReady(device)) throw new AgentError(`${displayName(device)} is ${device.state}, not ready.`);
      return device;
    }
    const [only, ...others] = ready;
    if (only === undefined) throw new AgentError("No ready Android device is connected.");
    if (others.length > 0) {
      throw new AgentError(`Several devices are connected (${ready.map((d) => d.serial).join(", ")}). Pass a serial.`);
    }
    return only;
  }

  /** Runs uiautomator's dump, retrying once because it often fails while animations run. */
  private async dumpUi(serial: string): Promise<string | undefined> {
    let xml: string | undefined;
    for (let attempt = 0; attempt < 2 && xml === undefined; attempt++) {
      try {
        const output = await this.deps.runAdb(["-s", serial, "exec-out", "uiautomator", "dump", "/dev/tty"], {
          timeoutMs: 2500,
        });
        xml = extractDumpXml(output.toString("utf8"));
      } catch {
        xml = undefined;
      }
    }
    return xml;
  }

  /** Reads the current screen size and rotation from the device, if adb can tell us. */
  private async readDeviceSize(serial: string): Promise<Size | undefined> {
    const [sizeOutput, inputOutput] = await Promise.allSettled([
      this.deps.runAdb(["-s", serial, "shell", "wm", "size"]),
      this.deps.runAdb(["-s", serial, "shell", "dumpsys", "input"]),
    ]);
    const sizeText = sizeOutput.status === "fulfilled" ? sizeOutput.value.toString("utf8") : "";
    const inputText = inputOutput.status === "fulfilled" ? inputOutput.value.toString("utf8") : "";
    return deviceSizeFrom(sizeText, inputText);
  }

  /** Opens the device's screen in the window if needed (an agent never acts unseen), then returns the screenshot size. */
  private async ensureShotSize(serial: string): Promise<Size> {
    if (!this.deps.screens.isRunning(serial)) {
      this.deps.send({ kind: "openScreen", serial });
      await this.deps.screens.waitRunning(serial, this.deps.screenStartTimeoutMs ?? 45_000);
    }
    const video = this.deps.screens.size(serial);
    if (video === undefined) throw new AgentError("The screen isn't running. Try again.");
    return shotSize(video, this.deps.screenshotMaxSide);
  }

  /** Maps a screenshot point to video pixels, refusing points outside the screenshot. */
  private toVideo(serial: string, at: Point): Point {
    const video = this.deps.screens.size(serial);
    if (video === undefined) throw new AgentError("Take a screenshot first, so the screen is open.");
    const shot = shotSize(video, this.deps.screenshotMaxSide);
    if (!inside(at, shot)) {
      throw new AgentError(`(${at.x}, ${at.y}) is outside the screen, which is ${shot.width}x${shot.height} in screenshot pixels.`);
    }
    return mapPoint(at, shot, video);
  }

  private capture(serial: string, size: Size): Promise<Uint8Array> {
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.captures.delete(id);
        reject(new AgentError("The window didn't return a screenshot in time. Is Ghosthands still open?"));
      }, this.deps.captureTimeoutMs ?? 20_000);
      this.captures.set(id, (result) => {
        clearTimeout(timer);
        if (result.ok) resolve(result.data);
        else reject(new AgentError(result.error));
      });
      this.deps.send({ kind: "capture", id, serial, width: size.width, height: size.height });
    });
  }

  private cursor(agent: AgentSession, device: Device, kind: "tap" | "long_press" | "swipe" | "key" | "text" | "launch", points: Point[], durationMs: number, label?: string): void {
    this.deps.send({
      kind: "action",
      action: {
        serial: device.serial,
        agentName: agent.nickname,
        slot: agent.slot,
        kind,
        points,
        durationMs,
        ...(label === undefined ? {} : { label }),
      },
    });
  }

  private record(agent: AgentSession, device: Device, tool: string, summary: string, ok: boolean): void {
    const entry: ActivityEntry = {
      time: this.now().toISOString(),
      agentName: agent.nickname,
      slot: agent.slot,
      serial: device.serial,
      deviceName: displayName(device),
      tool,
      summary,
      ok,
    };
    this.deps.send({ kind: "activity", entry });
    this.deps.appendLog(JSON.stringify(entry));
  }

  private pushState(): void {
    this.deps.send({ kind: "state", state: this.state() });
  }
}
