import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Point } from "../../shared/geometry.js";
import { gamePackageSchema } from "../../shared/games.js";
import { riskyFocus } from "../agents/risky.js";
import type { GameProfileFiles } from "../games/store.js";
import type { UiNode } from "../ui-tree.js";
import { fingerprint, isRiskyTarget, labelOf, ownNodes } from "./maps.js";

/**
 * Remembered ways: how a goal was reached once, kept as the few steps that were checked again on
 * each replay. They hold structure and fingerprints only. No goal text, screen text or typed text
 * is ever stored.
 */

export const MAX_WAYS = 200;
export const MAX_REPLAY_STEPS = 12;
export const HANDS_BACK_REASON = "The next step sends or changes something. Do it yourself.";

const print = z.string().regex(/^[0-9a-f]{12}$/);
const valueKey = /^[a-z][a-z0-9_]{0,30}$/;

export const wayTargetSchema = z
  .object({
    id: z.string().max(200),
    kind: z.string().max(200),
    text: print.optional(),
    /** The label of the row around a switch that has none of its own. */
    row: print.optional(),
  })
  .strict();

export const wayFieldSchema = z
  .object({
    id: z.string().max(200),
    kind: z.string().max(200),
  })
  .strict();

export const wayStepSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("tap"),
      target: wayTargetSchema,
      checked: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("type"),
      value: z.string().regex(valueKey),
      field: wayFieldSchema,
    })
    .strict(),
  z.object({ kind: z.literal("back") }).strict(),
  z.object({ kind: z.literal("enter") }).strict(),
]);

export const waySchema = z
  .object({
    goal: print,
    package: gamePackageSchema,
    steps: z.array(wayStepSchema).max(MAX_REPLAY_STEPS),
    handsBack: z.boolean(),
    seen: z.number(),
  })
  .strict();

const waysFileSchema = z
  .object({
    schemaVersion: z.literal(1),
    /** Mixed into every fingerprint, so files from two PCs can't be compared. */
    salt: z.string().regex(/^[0-9a-f]{32}$/),
    ways: z.array(waySchema).max(MAX_WAYS),
  })
  .strict();

export type WayTarget = z.infer<typeof wayTargetSchema>;
export type WayField = z.infer<typeof wayFieldSchema>;
export type WayStep = z.infer<typeof wayStepSchema>;
export type Way = z.infer<typeof waySchema>;
export type WaysFile = z.infer<typeof waysFileSchema>;

export interface DoneWhen {
  readonly text: string;
  readonly checked?: boolean | undefined;
}

export function emptyWays(salt: string = randomBytes(16).toString("hex")): WaysFile {
  return { schemaVersion: 1, salt, ways: [] };
}

/** The goal's key: a salted fingerprint of goal, package, done_when and the sorted value keys. */
export function goalKey(
  input: {
    readonly goal: string;
    readonly package?: string | undefined;
    readonly doneWhen: DoneWhen;
    readonly values?: Readonly<Record<string, string>> | undefined;
  },
  salt: string,
): string {
  const canonical = JSON.stringify({
    goal: input.goal.trim().toLowerCase().replace(/\s+/g, " "),
    package: input.package ?? null,
    done_when: {
      text: input.doneWhen.text.trim().toLowerCase().replace(/\s+/g, " "),
      checked: input.doneWhen.checked ?? null,
    },
    keys: Object.keys(input.values ?? {}).toSorted(),
  });
  return createHash("sha256").update(`${salt}\u0000${canonical}`).digest("hex").slice(0, 12);
}

function visible(node: UiNode): boolean {
  return (
    node.visibleToUser &&
    node.bounds.right > node.bounds.left &&
    node.bounds.bottom > node.bounds.top
  );
}

const sameWord = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** True when an element of the front app matches done_when: same text and, when asked, checked state. */
export function doneHolds(nodes: readonly UiNode[], expectedPackage: string | undefined, done: DoneWhen): boolean {
  const own = ownNodes(nodes).filter(visible);
  const front = own[0]?.packageName;
  if (front === undefined) return false;
  if (expectedPackage !== undefined && front !== expectedPackage) return false;
  const wanted = done.text.trim().toLowerCase();
  const matches = own.filter((node) => sameWord(node.text, wanted) || sameWord(node.description, wanted));
  if (matches.length === 0) return false;
  if (done.checked === undefined) return true;
  return matches.some((match) => rowChecked(own, match) === done.checked);
}

function contains(outer: UiNode, inner: UiNode): boolean {
  return (
    inner.bounds.left >= outer.bounds.left &&
    inner.bounds.right <= outer.bounds.right &&
    inner.bounds.top >= outer.bounds.top &&
    inner.bounds.bottom <= outer.bounds.bottom
  );
}

/** A node's own checked state, or that of the one checkable element inside its row. */
export function checkedStateOf(nodes: readonly UiNode[], node: UiNode): boolean | undefined {
  if (node.checked !== undefined) return node.checked;
  const own = ownNodes(nodes);
  const inside = own.filter((other) => other !== node && other.checked !== undefined && contains(node, other));
  return inside.length === 1 ? inside[0]?.checked : undefined;
}

function sameRow(a: UiNode, b: UiNode): boolean {
  return a.bounds.top < b.bounds.bottom && a.bounds.bottom > b.bounds.top;
}

function rowChecked(nodes: readonly UiNode[], match: UiNode): boolean | undefined {
  if (match.checked !== undefined) return match.checked;
  const near = nodes.filter((node) => node !== match && node.checked !== undefined && sameRow(match, node));
  return near.length === 1 ? near[0]?.checked : undefined;
}

const nodeArea = (node: UiNode): number =>
  (node.bounds.right - node.bounds.left) * (node.bounds.bottom - node.bounds.top);

const isInteractive = (node: UiNode): boolean =>
  node.clickable || node.checked !== undefined || /EditText/.test(node.className);

const holdsPoint = (node: UiNode, at: Point): boolean =>
  node.bounds.left <= at.x && node.bounds.right >= at.x && node.bounds.top <= at.y && node.bounds.bottom >= at.y;

/** The smallest tappable element with a label around this one. */
function rowAround(own: readonly UiNode[], node: UiNode): UiNode | undefined {
  return own
    .filter((other) => other !== node && other.clickable && contains(other, node) && labelOf(own, other) !== "")
    .toSorted((a, b) => nodeArea(a) - nodeArea(b))[0];
}

export type WayTapResult =
  | { readonly kind: "step"; readonly step: Extract<WayStep, { kind: "tap" }> }
  | { readonly kind: "handsBack" }
  | { readonly kind: "unknown" };

/**
 * The tap element under a device point, described so it can be found again. Switches and
 * checkboxes are allowed and keep their state. A row with a checkbox becomes the target when
 * the box has no label of its own.
 */
export function tapAtPoint(nodes: readonly UiNode[], at: Point, salt: string): WayTapResult {
  const own = ownNodes(nodes).filter(visible);
  const under = own
    .filter((node) => isInteractive(node) && holdsPoint(node, at))
    .toSorted((a, b) => nodeArea(a) - nodeArea(b));
  const picked = under[0];
  if (picked === undefined) return { kind: "unknown" };
  let node = picked;
  const ownLabel = labelOf(own, node);
  if (isRiskyTarget(ownLabel, node.resourceId)) return { kind: "handsBack" };
  let row = "";
  if (node.checked !== undefined && ownLabel === "") {
    const ancestor = rowAround(own, node);
    if (ancestor !== undefined) {
      row = labelOf(own, ancestor);
      if (isRiskyTarget(row, ancestor.resourceId)) return { kind: "handsBack" };
      // A switch that takes its own taps can do something else than its row, which may open a page.
      if (!node.clickable) {
        node = ancestor;
        row = "";
      }
    }
  }
  const text = labelOf(own, node);
  if (isRiskyTarget(text, node.resourceId)) return { kind: "handsBack" };
  if (text === "" && row === "" && node.resourceId === "") return { kind: "unknown" };
  const checked = checkedStateOf(own, node);
  const target: WayTarget = {
    id: node.resourceId.slice(0, 200),
    kind: node.className.slice(0, 200),
    ...(text === "" ? {} : { text: fingerprint(text, salt) }),
    ...(row === "" ? {} : { row: fingerprint(row, salt) }),
  };
  return { kind: "step", step: { kind: "tap", target, ...(checked === undefined ? {} : { checked }) } };
}

export type WayTargetLookup =
  | { readonly kind: "found"; readonly node: UiNode; readonly point: Point }
  | { readonly kind: "missing" }
  | { readonly kind: "ambiguous" };

/** Finds the one stored target on this screen, with the point to tap in device pixels. */
export function findWayTarget(
  nodes: readonly UiNode[],
  target: WayTarget,
  salt: string,
): WayTargetLookup {
  const own = ownNodes(nodes).filter(visible);
  const matches = own.filter((node) => {
    if (!isInteractive(node) || node.resourceId !== target.id || node.className !== target.kind) return false;
    if (target.row !== undefined) {
      const row = rowAround(own, node);
      if (row === undefined || fingerprint(labelOf(own, row), salt) !== target.row) return false;
    }
    const label = labelOf(own, node);
    return target.text === undefined ? label === "" : label !== "" && fingerprint(label, salt) === target.text;
  });
  if (matches.length === 0) return { kind: "missing" };
  if (matches.length > 1) return { kind: "ambiguous" };
  const node = matches[0];
  if (node === undefined) return { kind: "missing" };
  const point = {
    x: Math.round((node.bounds.left + node.bounds.right) / 2),
    y: Math.round((node.bounds.top + node.bounds.bottom) / 2),
  };
  return { kind: "found", node, point };
}

export function isRiskyNode(nodes: readonly UiNode[], node: UiNode): boolean {
  const own = ownNodes(nodes).filter(visible);
  const row = node.checked !== undefined && labelOf(own, node) === "" ? rowAround(own, node) : undefined;
  if (row !== undefined && isRiskyTarget(labelOf(own, row), row.resourceId)) return true;
  return isRiskyTarget(labelOf(own, node), node.resourceId);
}

export function isPasswordNode(node: UiNode): boolean {
  return node.password === true || /password|passwd|passcode/i.test(node.resourceId);
}

/** A resource id and class only. The field's text is never stored. */
export function fieldOf(node: UiNode): WayField {
  return { id: node.resourceId.slice(0, 200), kind: node.className.slice(0, 200) };
}

export interface FocusedField {
  readonly node: UiNode;
  readonly field: WayField;
  readonly password: boolean;
}

/** The focused text field in the app in front, if there is one. */
export function focusedEditField(nodes: readonly UiNode[]): FocusedField | undefined {
  const own = ownNodes(nodes).filter(visible);
  const node = own.find((candidate) => candidate.focused && /EditText/.test(candidate.className));
  if (node === undefined) return undefined;
  return { node, field: fieldOf(node), password: isPasswordNode(node) };
}

/** True when focused typing would go into a password field. */
export function typingPassword(nodes: readonly UiNode[]): boolean {
  return focusedEditField(nodes)?.password === true;
}

/** True when a text field holds something, which leaving the page could lose. */
export function holdsDraft(nodes: readonly UiNode[]): boolean {
  return ownNodes(nodes).some((node) => visible(node) && /EditText/.test(node.className) && node.text.trim() !== "");
}

export function hasLineBreak(text: string): boolean {
  return /[\r\n]/.test(text);
}

/** Enter in a chat or form field, a dialog, or on a button that sends or changes something. */
export function enterIsRisky(nodes: readonly UiNode[]): boolean {
  if (focusedEditField(nodes) !== undefined) return true;
  const own = ownNodes(nodes);
  const focused = own.find((node) => node.focused);
  if (focused !== undefined && isRiskyTarget(labelOf(own, focused), focused.resourceId)) return true;
  return riskyFocus(nodes) !== undefined;
}

/** What changed on screen, including switch state, for the replay's no-change check. */
export function screenSignature(nodes: readonly UiNode[]): string {
  return nodes
    .filter(visible)
    .map(
      (node) =>
        `${node.text}\u0001${node.description}\u0001${node.resourceId}\u0001${node.className}\u0001${String(node.checked)}\u0001` +
        `${node.bounds.left},${node.bounds.top},${node.bounds.right},${node.bounds.bottom}`,
    )
    .join("\n");
}

/** One JSON file in the ways folder, validated when loaded, with limits. */
export class WaysStore {
  private cache: WaysFile | undefined;

  constructor(private readonly files: GameProfileFiles) {}

  private load(): WaysFile {
    if (this.cache !== undefined) return this.cache;
    const text = this.files.read("ways.json");
    if (text !== undefined) {
      try {
        const parsed = waysFileSchema.parse(JSON.parse(text));
        this.cache = parsed;
        return parsed;
      } catch {
        // Broken files are ignored, like broken maps.
      }
    }
    const fresh = emptyWays();
    this.cache = fresh;
    return fresh;
  }

  get salt(): string {
    return this.load().salt;
  }

  get(goal: string): Way | undefined {
    return this.load().ways.find((way) => way.goal === goal);
  }

  save(way: Way): Way {
    const parsed = waySchema.parse(way);
    const current = this.load();
    const others = current.ways.filter((item) => item.goal !== parsed.goal);
    const ways = [...others, parsed].toSorted((a, b) => b.seen - a.seen).slice(0, MAX_WAYS);
    const next: WaysFile = { ...current, ways };
    this.cache = next;
    this.files.write("ways.json", `${JSON.stringify(next)}\n`);
    return parsed;
  }

  delete(goal: string): boolean {
    const current = this.load();
    if (!current.ways.some((way) => way.goal === goal)) return false;
    const next: WaysFile = { ...current, ways: current.ways.filter((way) => way.goal !== goal) };
    this.cache = next;
    this.files.write("ways.json", `${JSON.stringify(next)}\n`);
    return true;
  }

  /** Removes every way of one app, for example when its map is deleted. */
  deletePackage(packageName: string): boolean {
    const current = this.load();
    const ways = current.ways.filter((way) => way.package !== packageName);
    if (ways.length === current.ways.length) return false;
    const next: WaysFile = { ...current, ways };
    this.cache = next;
    this.files.write("ways.json", `${JSON.stringify(next)}\n`);
    return true;
  }

  list(): readonly Way[] {
    return this.load().ways;
  }
}

interface ActiveRecording {
  readonly agentId: string;
  readonly serial: string;
  readonly key: string;
  packageName: string;
  values: Readonly<Record<string, string>>;
  readonly steps: WayStep[];
  handsBack: boolean;
  reason: string | undefined;
  ended: boolean;
}

export interface WaysFinishResult {
  readonly learned: boolean;
  readonly steps: number;
  readonly reason?: string;
}

export interface BeginRecording {
  readonly goalKey: string;
  readonly packageName: string;
  readonly values: Readonly<Record<string, string>>;
  readonly steps?: readonly WayStep[] | undefined;
}

const LEARNABLE_TOOLS: ReadonlySet<string> = new Set([
  "tap",
  "tap_element",
  "key",
  "type_text",
  "scroll",
  "launch_app",
  "phone_act",
]);

const OTHER_ACTOR_REASON = "Another agent or the user acted on the device while the way was being learned.";

/** Records one agent's own steps for one goal on one device, in memory only. */
export class WaysRecorder {
  private readonly active = new Map<string, ActiveRecording>();

  constructor(
    private readonly store: WaysStore,
    private readonly now: () => number,
  ) {}

  private slot(agentId: string, serial: string): string {
    return `${serial}\u0000${agentId}`;
  }

  private recordingsOn(serial: string): ActiveRecording[] {
    return [...this.active.values()].filter((recording) => recording.serial === serial);
  }

  begin(agentId: string, serial: string, input: BeginRecording): void {
    const slot = this.slot(agentId, serial);
    const existing = this.active.get(slot);
    if (existing !== undefined && existing.key === input.goalKey && input.steps === undefined) {
      if (existing.packageName === "" && input.packageName !== "") existing.packageName = input.packageName;
      existing.values = input.values;
      return;
    }
    this.active.set(slot, {
      agentId,
      serial,
      key: input.goalKey,
      packageName: input.packageName,
      values: input.values,
      steps: input.steps === undefined ? [] : input.steps.slice(0, MAX_REPLAY_STEPS),
      handsBack: false,
      reason: undefined,
      ended: false,
    });
  }

  /** The agent opened an app while learning. Steps before it belong to the old screen. */
  launchedApp(agentId: string, serial: string, packageName: string): void {
    const recording = this.active.get(this.slot(agentId, serial));
    if (recording === undefined || recording.ended || recording.reason !== undefined) return;
    recording.packageName = packageName;
    recording.steps.length = 0;
  }

  has(agentId: string, serial: string, key?: string): boolean {
    const recording = this.active.get(this.slot(agentId, serial));
    return recording !== undefined && (key === undefined || recording.key === key);
  }

  /** True while this agent's recording is still taking steps. */
  isLearning(agentId: string, serial: string): boolean {
    const recording = this.active.get(this.slot(agentId, serial));
    return recording !== undefined && !recording.ended && recording.reason === undefined;
  }

  cancel(agentId: string, serial: string): void {
    this.active.delete(this.slot(agentId, serial));
  }

  private fail(recording: ActiveRecording, reason: string): void {
    if (recording.reason !== undefined || recording.ended) return;
    recording.reason = reason;
    recording.ended = true;
  }

  private push(recording: ActiveRecording, step: WayStep): void {
    if (recording.ended || recording.reason !== undefined) return;
    if (recording.steps.length >= MAX_REPLAY_STEPS) {
      this.fail(recording, `The way has more than ${MAX_REPLAY_STEPS} steps, so it wasn't saved.`);
      return;
    }
    recording.steps.push(step);
  }

  markUnlearnable(agentId: string, serial: string, reason: string): void {
    const recording = this.active.get(this.slot(agentId, serial));
    if (recording !== undefined) this.fail(recording, reason);
  }

  markAllUnlearnable(serial: string, reason: string): void {
    for (const recording of this.recordingsOn(serial)) this.fail(recording, reason);
  }

  /** A control action went to this device. Other agents end their recordings, and so does an unsupported tool. */
  onControlInput(serial: string, agentId: string, tool: string): void {
    for (const recording of this.recordingsOn(serial)) {
      if (agentId === "user" || recording.agentId !== agentId) {
        this.fail(recording, OTHER_ACTOR_REASON);
      } else if (!LEARNABLE_TOOLS.has(tool)) {
        this.fail(recording, `It used ${tool}, which a remembered way can't replay.`);
      }
    }
  }

  /** Another agent is acting on this device, so recordings of other agents stop. */
  otherActed(serial: string, agentId: string): void {
    for (const recording of this.recordingsOn(serial)) {
      if (recording.agentId !== agentId) this.fail(recording, OTHER_ACTOR_REASON);
    }
  }

  /** The user touched the device, or used one of its controls. */
  userActed(serial: string): void {
    for (const recording of this.recordingsOn(serial)) {
      this.fail(recording, "The user used the device while the way was being learned.");
    }
  }

  /**
   * A row with a switch can also just open a page. When the last tap led away from its row, the
   * switch's state says nothing about the way, so a replay must not insist on it.
   */
  private forgetStateOfEntry(recording: ActiveRecording, now: readonly UiNode[]): void {
    const last = recording.steps.at(-1);
    if (last?.kind !== "tap" || last.checked === undefined) return;
    if (findWayTarget(now, last.target, this.store.salt).kind !== "missing") return;
    recording.steps[recording.steps.length - 1] = { kind: "tap", target: last.target };
  }

  recordTap(agentId: string, serial: string, nodes: readonly UiNode[], at: Point): void {
    const recording = this.active.get(this.slot(agentId, serial));
    if (recording === undefined || recording.ended || recording.reason !== undefined) return;
    this.forgetStateOfEntry(recording, nodes);
    const result = tapAtPoint(nodes, at, this.store.salt);
    if (result.kind === "step") this.push(recording, result.step);
    else if (result.kind === "handsBack") {
      recording.handsBack = true;
      recording.ended = true;
    } else {
      this.fail(recording, "A tap wasn't on an element that can be found again.");
    }
  }

  recordType(
    agentId: string,
    serial: string,
    text: string,
    options: { readonly password: boolean; readonly field: WayField | undefined },
  ): void {
    const recording = this.active.get(this.slot(agentId, serial));
    if (recording === undefined || recording.ended || recording.reason !== undefined) return;
    if (hasLineBreak(text) || options.password) {
      recording.handsBack = true;
      recording.ended = true;
      return;
    }
    if (options.field === undefined) {
      this.fail(recording, "No focused text field was seen, so the way wasn't saved.");
      return;
    }
    const match = Object.entries(recording.values)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .find(([, value]) => value === text);
    if (match === undefined) {
      this.fail(recording, "The typed text isn't one of the values given, so the way wasn't saved.");
      return;
    }
    this.push(recording, { kind: "type", value: match[0], field: options.field });
  }

  recordBack(agentId: string, serial: string): void {
    const recording = this.active.get(this.slot(agentId, serial));
    if (recording === undefined) return;
    this.push(recording, { kind: "back" });
  }

  recordEnter(agentId: string, serial: string, risky: boolean): void {
    const recording = this.active.get(this.slot(agentId, serial));
    if (recording === undefined || recording.ended || recording.reason !== undefined) return;
    if (risky) {
      recording.handsBack = true;
      recording.ended = true;
      return;
    }
    this.push(recording, { kind: "enter" });
  }

  /** Saves the recording when it is learnable and the goal is now done. */
  finish(agentId: string, serial: string, key: string, nodes: readonly UiNode[] = []): WaysFinishResult {
    const slot = this.slot(agentId, serial);
    const recording = this.active.get(slot);
    if (recording === undefined || recording.key !== key) {
      return { learned: false, steps: 0, reason: "There was no recording for this goal." };
    }
    this.active.delete(slot);
    if (nodes.length > 0) this.forgetStateOfEntry(recording, nodes);
    const steps = recording.steps.length;
    if (recording.reason !== undefined) return { learned: false, steps, reason: recording.reason };
    if (steps === 0 && !recording.handsBack) {
      return { learned: false, steps: 0, reason: "No steps were recorded, so nothing was saved." };
    }
    if (!gamePackageSchema.safeParse(recording.packageName).success) {
      return { learned: false, steps, reason: "The app in front wasn't known, so the way wasn't saved." };
    }
    const way: Way = {
      goal: key,
      package: recording.packageName,
      steps: recording.steps.slice(),
      handsBack: recording.handsBack,
      seen: this.now(),
    };
    this.store.save(way);
    return { learned: true, steps };
  }
}
