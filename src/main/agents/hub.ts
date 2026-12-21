import { randomUUID } from "node:crypto";
import type { ActivityEntry, AgentsEvent, AgentsState, CaptureResult, TokenStorage } from "../../shared/agents.js";
import { displayName, isReady, type Device } from "../../shared/devices.js";
import { inside, mapPoint, shotSize, type Point, type Size } from "../../shared/geometry.js";
import { listDevices, type AdbRunner } from "../adb.js";
import { AndroidKey, type ScreenInput } from "../../shared/screen.js";
import { deviceSizeFrom } from "../device-size.js";
import {
  MACRO_KEY_CODES,
  macroSchema,
  normalizedToPoint,
  type Macro,
  type MacroKey,
  type MacroParams,
  type MacroRunResult,
  type MacroStep,
  type MacroTarget,
  type NormalizedPoint,
} from "../../shared/macros.js";
import {
  parseFocusedWindowSecure,
  parseForegroundApp,
  parseKeyguardShowing,
  parseKeyboardShown,
  parseOrientation,
  parseWakefulness as parseScreenWakefulness,
  type ScreenState,
} from "../screen-state.js";
import { targetAt } from "../macros/match.js";
import { MacroRunner, type MacroHost, type MacroUiSnapshot } from "../macros/runner.js";
import type { MacroStore } from "../macros/store.js";
import { deviceSizeOf, extractDumpXml, formatUiTreeListing, isInteresting, parseUiDump, type UiNode } from "../ui-tree.js";
import { uriSchema, type SettingsPage } from "../validate.js";
import {
  AGENT_KEYS,
  linePath,
  scrollGesture,
  SCROLL_DURATION_MS,
  type AgentKey,
  type ScrollAmount,
  type ScrollDirection,
} from "./gestures.js";
import { connectedAgents, nextSlot, slugNickname, uniqueNickname, type AgentSession } from "./identity.js";
import { PermissionBroker, type Answer, type Capability } from "./permissions.js";

/** An error whose message is meant for the agent. */
export class AgentError extends Error {
  override name = "AgentError";
}

/** One useful element of the latest ui_tree, with its centre in screenshot coordinates. */
export interface UiTreeElement {
  readonly index: number;
  readonly text: string;
  readonly desc: string;
  readonly id: string;
  readonly class: string;
  readonly center: Point;
  readonly flags: readonly string[];
}

function uiTreeElementFlags(node: UiNode): string[] {
  return [
    node.clickable ? "clickable" : "",
    node.scrollable ? "scrollable" : "",
    node.focused ? "focused" : "",
    node.checked === true ? "checked" : node.checked === false ? "unchecked" : "",
    node.enabled ? "" : "disabled",
  ].filter((flag) => flag !== "");
}

/** Builds the JSON elements matching the numbered ui_tree listing, in the same order and limits. */
function uiTreeElementsFrom(nodes: readonly UiNode[], deviceSize: Size, centres: readonly Point[]): UiTreeElement[] {
  const elements: UiTreeElement[] = [];
  for (const [i, node] of nodes.filter((candidate) => isInteresting(candidate, deviceSize)).entries()) {
    const center = centres[i];
    if (center === undefined) break;
    elements.push({
      index: i + 1,
      text: node.text,
      desc: node.description,
      id: node.resourceId,
      class: node.className,
      center,
      flags: uiTreeElementFlags(node),
    });
  }
  return elements;
}

/** The parts of ScreenManager the hub uses. */
export interface ScreenControl {
  isRunning(serial: string): boolean;
  size(serial: string): Size | undefined;
  waitRunning(serial: string, timeoutMs: number): Promise<void>;
  input(serial: string, input: ScreenInput): void;
  startApp(serial: string, name: string): void;
  /** Turns a sleeping device's screen on before an agent acts on it. */
  wake?(serial: string): void;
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
  /** Saved macros, stored as one JSON file per macro. */
  readonly macros?: MacroStore;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const WAKE_CACHE_MS = 2_000;

/** Reads mWakefulness from `adb shell dumpsys power` output. */
export function parseWakefulness(output: string): string | undefined {
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*mWakefulness\s*=\s*([A-Za-z]+)\s*$/.exec(line);
    if (match?.[1] !== undefined) return match[1];
  }
  return undefined;
}

/** True when `dumpsys power` reports a state other than Awake. */
export function isAsleepFromPowerDump(output: string): boolean {
  const wakefulness = parseWakefulness(output);
  return wakefulness !== undefined && wakefulness !== "Awake";
}

const SETTLE_MS = 400;

function elementKey(nickname: string, serial: string): string {
  return `${nickname}\u0000${serial}`;
}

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
    case "screen_state":
      return "read the screen state";
    case "ui_tree":
      return "read the screen's elements";
    case "list_packages":
      return "listed installed apps";
    case "tap":
      return `tapped at ${pointText(args["x"], args["y"])}`;
    case "tap_element":
      return `tapped element ${String(args["index"])}`;
    case "long_press":
      return `long-pressed at ${pointText(args["x"], args["y"])}`;
    case "swipe":
      return `swiped from ${pointText(args["x1"], args["y1"])} to ${pointText(args["x2"], args["y2"])}`;
    case "scroll": {
      const amount = args["amount"] === "page" ? "a page" : "a little";
      return `scrolled ${String(args["direction"])} ${amount}`;
    }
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
    case "open_uri":
      return `opened ${String(args["uri"])}`;
    case "open_settings":
      return `opened settings page ${String(args["page"])}`;
    case "run_macro":
      return `ran macro ${String(args["macro"])}`;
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
  /** Last wakefulness check by serial, kept briefly so control actions stay cheap. */
  private readonly wakeCache = new Map<string, { readonly asleep: boolean; readonly at: number }>();
  /** Elements from each agent's latest ui_tree call, keyed by nickname and serial. */
  private readonly uiElements = new Map<string, readonly Point[]>();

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
    const oldName = current.nickname;
    const prefix = `${oldName}\u0000`;
    this.permissions.forgetAgent(oldName);
    const moved = Array.from(this.uiElements.entries()).filter(([key]) => key.startsWith(prefix));
    for (const [key, elements] of moved) {
      this.uiElements.delete(key);
      this.uiElements.set(elementKey(next, key.slice(prefix.length)), elements);
    }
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
    for (const key of Array.from(this.uiElements.keys())) {
      if (key.startsWith(`${current.nickname}\u0000`)) this.uiElements.delete(key);
    }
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

  async screenshot(
    agent: AgentSession,
    serial: string | undefined,
  ): Promise<{ device: Device; jpeg: Uint8Array; size: Size; warning?: string }> {
    return this.act(agent, serial, "view", "screenshot", {}, async (device) => {
      const size = await this.ensureShotSize(device.serial);
      const result = await this.capture(device.serial, size);
      const windowOutput = await this.readWindowDump(device.serial);
      const warning =
        windowOutput !== undefined && parseFocusedWindowSecure(windowOutput) === true
          ? "The app blocks screenshots, so the image is black. Use ui_tree to read the screen instead."
          : undefined;
      return { device, jpeg: result, size, ...(warning === undefined ? {} : { warning }) };
    });
  }

  async screenState(agent: AgentSession, serial: string | undefined): Promise<ScreenState> {
    return this.act(agent, serial, "view", "screen_state", {}, async (device) => {
      const [windowResult, inputMethodResult, powerResult, inputResult] = await Promise.allSettled([
        this.dumpSystem(device.serial, "window"),
        this.dumpSystem(device.serial, "input_method"),
        this.dumpSystem(device.serial, "power"),
        this.dumpSystem(device.serial, "input"),
      ]);
      const windowOutput = windowResult.status === "fulfilled" ? windowResult.value : "";
      const inputMethodOutput = inputMethodResult.status === "fulfilled" ? inputMethodResult.value : "";
      const powerOutput = powerResult.status === "fulfilled" ? powerResult.value : "";
      const inputOutput = inputResult.status === "fulfilled" ? inputResult.value : "";
      const foreground = parseForegroundApp(windowOutput);
      return {
        app: foreground?.app,
        activity: foreground?.activity,
        keyboardShown: parseKeyboardShown(inputMethodOutput),
        wakefulness: parseScreenWakefulness(powerOutput),
        locked: parseKeyguardShowing(windowOutput),
        orientation: parseOrientation(inputOutput),
        secure: parseFocusedWindowSecure(windowOutput),
      };
    });
  }

  async uiTree(agent: AgentSession, serial: string | undefined): Promise<{ device: Device; text: string; size: Size }> {
    return this.act(agent, serial, "view", "ui_tree", {}, async (device) => {
      const { text, size } = await this.readUiTree(agent, device);
      return { device, text, size };
    });
  }

  /** The latest ui_tree as structured elements, for the script API. Same numbers as the tool's listing. */
  async uiTreeElements(
    agent: AgentSession,
    serial: string | undefined,
  ): Promise<{ device: Device; size: Size; elements: readonly UiTreeElement[] }> {
    return this.act(agent, serial, "view", "ui_tree", {}, async (device) => {
      const { size, elements } = await this.readUiTree(agent, device);
      return { device, size, elements };
    });
  }

  /** Waits for the screen to settle after an action, then reads a fresh ui_tree without a second log entry. */
  async settleUiTree(agent: AgentSession, device: Device): Promise<string> {
    return this.lockFor(device.serial).run(async () => {
      await this.sleep(SETTLE_MS);
      return (await this.readUiTree(agent, device)).text;
    });
  }

  /** Cuts the current UI tree, remembers its numbered elements and returns the text for the agent. */
  private async readUiTree(
    agent: AgentSession,
    device: Device,
  ): Promise<{ text: string; size: Size; elements: readonly UiTreeElement[] }> {
    const size = await this.ensureShotSize(device.serial);
    const xml = await this.dumpUi(device.serial);
    if (xml === undefined) {
      throw new AgentError("uiautomator couldn't read the screen (it fails while animations run). Try again, or use a screenshot.");
    }
    const nodes = parseUiDump(xml);
    const deviceSize = (await this.readDeviceSize(device.serial)) ?? deviceSizeOf(nodes);
    if (deviceSize === undefined) throw new AgentError("The UI tree was empty. Use a screenshot instead.");
    const listing = formatUiTreeListing(nodes, deviceSize, size);
    this.uiElements.set(elementKey(agent.nickname, device.serial), listing.centres);
    return { text: listing.text, size, elements: uiTreeElementsFrom(nodes, deviceSize, listing.centres) };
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
      await this.tapPoint(agent, device, at);
      return device;
    });
  }

  async tapElement(agent: AgentSession, serial: string | undefined, index: number): Promise<Device> {
    return this.act(agent, serial, "control", "tap_element", { index }, async (device) => {
      const elements = this.uiElements.get(elementKey(agent.nickname, device.serial));
      if (elements === undefined) {
        throw new AgentError("There is no ui_tree for this device yet. Call ui_tree first, then pass an element number to tap_element.");
      }
      const at = elements[index - 1];
      if (at === undefined) {
        throw new AgentError(
          elements.length === 0
            ? "The latest ui_tree found no elements on this device. Call ui_tree again, or use a screenshot."
            : `Element ${index} is not in the latest ui_tree for ${displayName(device)}, which has ${elements.length} element${elements.length === 1 ? "" : "s"}. Call ui_tree again and use a number from the new list.`,
        );
      }
      await this.tapPoint(agent, device, at);
      return device;
    });
  }

  private async tapPoint(agent: AgentSession, device: Device, at: Point): Promise<void> {
    const p = this.toVideo(device.serial, at);
    this.cursor(agent, device, "tap", [p], 0);
    this.deps.screens.input(device.serial, { kind: "touch", action: "down", ...p, pointerId: agent.slot });
    await this.sleep(50);
    this.deps.screens.input(device.serial, { kind: "touch", action: "up", ...p, pointerId: agent.slot });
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
      await this.swipePoints(agent, device, from, to, durationMs);
      return device;
    });
  }

  async scroll(
    agent: AgentSession,
    serial: string | undefined,
    direction: ScrollDirection,
    amount: ScrollAmount,
    at?: Point,
  ): Promise<Device> {
    const args: Record<string, unknown> = at === undefined ? { direction, amount } : { direction, amount, x: at.x, y: at.y };
    return this.act(agent, serial, "control", "scroll", args, async (device) => {
      const video = this.deps.screens.size(device.serial);
      if (video === undefined) throw new AgentError("Take a screenshot first, so the screen is open.");
      const shot = shotSize(video, this.deps.screenshotMaxSide);
      const { from, to } = scrollGesture(direction, amount, shot, at);
      await this.swipePoints(agent, device, from, to, SCROLL_DURATION_MS);
      return device;
    });
  }

  private async swipePoints(agent: AgentSession, device: Device, from: Point, to: Point, durationMs: number): Promise<void> {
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

  async openUri(agent: AgentSession, serial: string | undefined, uri: string): Promise<Device> {
    if (!uriSchema.safeParse(uri).success) {
      throw new AgentError("That is not a valid URI. Use a lowercase scheme such as https://example.com, with no spaces or quotes.");
    }
    return this.act(agent, serial, "control", "open_uri", { uri }, async (device) => {
      this.cursor(agent, device, "launch", [], 0, uri);
      await this.deps.runAdb(["-s", device.serial, "shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", uri]);
      return device;
    });
  }

  async openSettings(agent: AgentSession, serial: string | undefined, page: SettingsPage): Promise<Device> {
    return this.act(agent, serial, "control", "open_settings", { page }, async (device) => {
      this.cursor(agent, device, "launch", [], 0, `settings: ${page}`);
      await this.deps.runAdb(["-s", device.serial, "shell", "am", "start", "-a", `android.settings.${page}`]);
      return device;
    });
  }

  // ---- Macros ----

  private macroStore(): MacroStore {
    if (this.deps.macros === undefined) throw new AgentError("Macros are not available in this Ghosthands build.");
    return this.deps.macros;
  }

  listMacros(): Macro[] {
    return this.macroStore().list();
  }

  private requireMacro(reference: string): Macro {
    const macro = this.macroStore().find(reference);
    if (macro === undefined) {
      throw new AgentError(`No macro named ${reference}. Call list_macros to see what is saved.`);
    }
    return macro;
  }

  private invalidMacroError(error: { readonly issues: readonly { readonly message: string }[] }): AgentError {
    const first = error.issues[0];
    return new AgentError(first === undefined ? "That macro is not valid." : `That macro is not valid: ${first.message}`);
  }

  /** Saves a new macro made by the user or an agent. It is available to run right away. */
  saveMacro(createdBy: string, name: string, steps: readonly MacroStep[]): Macro {
    const parsed = macroSchema.safeParse({
      schemaVersion: 1,
      id: randomUUID(),
      name,
      createdBy,
      steps,
    });
    if (!parsed.success) throw this.invalidMacroError(parsed.error);
    return this.macroStore().save(parsed.data);
  }

  /** Renames a macro or replaces its steps. */
  updateMacro(id: string, patch: { readonly name?: string; readonly steps?: readonly MacroStep[] }): Macro {
    const existing = this.macroStore().get(id);
    if (existing === undefined) throw new AgentError(`No macro with id ${id}. Refresh the list and try again.`);
    const parsed = macroSchema.safeParse({
      ...existing,
      ...(patch.name === undefined ? {} : { name: patch.name }),
      ...(patch.steps === undefined ? {} : { steps: patch.steps }),
    });
    if (!parsed.success) throw this.invalidMacroError(parsed.error);
    return this.macroStore().save(parsed.data);
  }

  deleteMacro(id: string): boolean {
    return this.macroStore().delete(id);
  }

  /** Runs a macro as an agent: pause, control permission, device lock, cursor and log all apply. */
  async runMacro(
    agent: AgentSession,
    serial: string | undefined,
    reference: string,
    params: MacroParams = {},
  ): Promise<MacroRunResult> {
    const macro = this.requireMacro(reference);
    return this.act(
      agent,
      serial,
      "control",
      "run_macro",
      { macro: macro.name, steps: macro.steps.length },
      async (device) => this.runMacroOn(agent, device, macro, params),
      { ok: (result) => result.completed },
    );
  }

  /** Runs a macro from the app's window, on the user's own behalf, with a cursor and log entry. */
  async runMacroAsUser(serial: string | undefined, reference: string, params: MacroParams = {}): Promise<MacroRunResult> {
    const macro = this.requireMacro(reference);
    const user: AgentSession = { id: "user", nickname: "you", slot: 1 };
    return this.act(
      user,
      serial,
      "control",
      "run_macro",
      { macro: macro.name, steps: macro.steps.length },
      async (device) => this.runMacroOn(user, device, macro, params),
      { permission: false, ok: (result) => result.completed },
    );
  }

  private async runMacroOn(
    agent: AgentSession,
    device: Device,
    macro: Macro,
    params: MacroParams,
  ): Promise<MacroRunResult> {
    await this.ensureShotSize(device.serial);
    const host: MacroHost = {
      readUi: async (): Promise<MacroUiSnapshot | undefined> => {
        const xml = await this.dumpUi(device.serial);
        if (xml === undefined) return undefined;
        const nodes = parseUiDump(xml);
        const deviceSize = (await this.readDeviceSize(device.serial)) ?? deviceSizeOf(nodes);
        if (deviceSize === undefined) return undefined;
        return { nodes, device: deviceSize };
      },
      tap: async (point) => {
        const p = this.normalizedToVideo(device.serial, point);
        this.cursor(agent, device, "tap", [p], 0, macro.name);
        this.deps.screens.input(device.serial, { kind: "touch", action: "down", ...p, pointerId: agent.slot });
        await this.sleep(50);
        this.deps.screens.input(device.serial, { kind: "touch", action: "up", ...p, pointerId: agent.slot });
      },
      swipe: async (from, to, durationMs) => {
        const a = this.normalizedToVideo(device.serial, from);
        const b = this.normalizedToVideo(device.serial, to);
        this.cursor(agent, device, "swipe", [a, b], durationMs, macro.name);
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
      },
      typeText: async (text) => {
        this.cursor(agent, device, "text", [], 0, `${macro.name}: typing ${[...text].length} characters`);
        if (isPlainAscii(text)) {
          this.deps.screens.input(device.serial, { kind: "text", text });
        } else {
          this.deps.screens.pasteText(device.serial, text);
        }
      },
      pressKey: async (key: MacroKey) => {
        this.cursor(agent, device, "key", [], 0, `${macro.name}: ${key}`);
        this.deps.screens.input(device.serial, { kind: "key", keycode: MACRO_KEY_CODES[key], ctrl: false });
      },
      launchApp: async (packageName) => {
        this.cursor(agent, device, "launch", [], 0, `${macro.name}: ${packageName}`);
        this.deps.screens.startApp(device.serial, packageName);
      },
      sleep: (ms) => this.sleep(ms),
      assertRunning: () => {
        if (this.paused) throw new AgentError("The user paused all agents in Ghosthands. Wait until they resume.");
      },
    };
    const result = await new MacroRunner(host).run(macro, params);
    return { ...result, serial: device.serial };
  }

  private normalizedToVideo(serial: string, point: NormalizedPoint): Point {
    const video = this.deps.screens.size(serial);
    if (video === undefined) throw new AgentError("The screen is not running. Try again once it is open.");
    return normalizedToPoint(point, video);
  }

  /** The selector of the UI element under a recorded point, for the user's recorder. */
  async macroTargetAt(serial: string, point: NormalizedPoint): Promise<MacroTarget | undefined> {
    try {
      const xml = await this.dumpUi(serial);
      if (xml === undefined) return undefined;
      const nodes = parseUiDump(xml);
      const device = (await this.readDeviceSize(serial)) ?? deviceSizeOf(nodes);
      if (device === undefined) return undefined;
      return targetAt(nodes, device, point);
    } catch {
      return undefined;
    }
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
    options?: { readonly permission?: boolean; readonly ok?: (result: T) => boolean },
  ): Promise<T> {
    if (this.paused) throw new AgentError("The user paused all agents in Ghosthands. Wait until they resume.");
    const device = await this.resolveDevice(serial);
    let ok = false;
    try {
      if (options?.permission !== false) {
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
      }
      if (this.paused) throw new AgentError("The user paused all agents in Ghosthands. Wait until they resume.");
      const result =
        capability === "control"
          ? await this.lockFor(device.serial).run(async () => {
              await this.wakeIfAsleep(device.serial);
              return work(device);
            })
          : await work(device);
      ok = options?.ok === undefined ? true : options.ok(result);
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

  /** Runs `adb shell dumpsys` for one service with a short timeout. */
  private async dumpSystem(serial: string, service: string): Promise<string> {
    const output = await this.deps.runAdb(["-s", serial, "shell", "dumpsys", service], { timeoutMs: 4000 });
    return output.toString("utf8");
  }

  /** Reads `dumpsys window`, returning undefined if it fails so callers can skip optional hints. */
  private async readWindowDump(serial: string): Promise<string | undefined> {
    try {
      return await this.dumpSystem(serial, "window");
    } catch {
      return undefined;
    }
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
    const opened = !this.deps.screens.isRunning(serial);
    if (opened) {
      this.deps.send({ kind: "openScreen", serial });
      await this.deps.screens.waitRunning(serial, this.deps.screenStartTimeoutMs ?? 45_000);
    }
    const video = this.deps.screens.size(serial);
    if (video === undefined) throw new AgentError("The screen isn't running. Try again.");
    if (opened) await this.wakeIfAsleep(serial);
    return shotSize(video, this.deps.screenshotMaxSide);
  }

  /** Wakes a sleeping device before an agent acts on it; skips the check for a moment after the last one. */
  private async wakeIfAsleep(serial: string): Promise<void> {
    const at = this.now().getTime();
    const cached = this.wakeCache.get(serial);
    let asleep: boolean;
    if (cached !== undefined && at - cached.at < WAKE_CACHE_MS) {
      asleep = cached.asleep;
    } else {
      try {
        const output = await this.deps.runAdb(["-s", serial, "shell", "dumpsys", "power"]);
        asleep = isAsleepFromPowerDump(output.toString("utf8"));
      } catch {
        asleep = false;
      }
      this.wakeCache.set(serial, { asleep, at });
    }
    if (asleep) this.deps.screens.wake?.(serial);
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
