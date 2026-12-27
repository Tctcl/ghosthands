import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { MapSummary } from "../../shared/adapters/state.js";
import { gamePackageSchema } from "../../shared/games.js";
import type { Point, Size } from "../../shared/geometry.js";
import type { GameProfileFiles } from "../games/store.js";
import type { UiNode } from "../ui-tree.js";

/**
 * Maps of normal apps, drawn while agents work: which screens there are and which tap leads
 * where. They hold structure and fingerprints only. No text from the screen is ever stored,
 * because headings and list entries can be names, chats or files.
 */

const MAX_SCREENS = 80;
const MAX_WAYS = 400;
const MAX_PARTS = 150;
/** Two screens are the same when they share this much of their structure, and their heading. */
const SAME_SCREEN = 0.5;
/** With fewer elements than this, a screen is still loading or draws everything itself. */
const MIN_NODES = 3;

const print = z.string().regex(/^[0-9a-f]{12}$/);
const targetSchema = z.object({ id: z.string().max(200), kind: z.string().max(200), text: print.optional() }).strict();
const screenSchema = z
  .object({
    id: z.number().int().min(0),
    heading: print.optional(),
    parts: z.array(z.string().max(300)).max(MAX_PARTS),
    seen: z.number(),
  })
  .strict();
const waySchema = z
  .object({ from: z.number().int(), to: z.number().int(), by: z.union([targetSchema, z.literal("back")]), seen: z.number() })
  .strict();
const mapSchema = z
  .object({
    schemaVersion: z.literal(1),
    package: gamePackageSchema,
    /** Mixed into every fingerprint, so files from two PCs can't be compared. */
    salt: z.string().regex(/^[0-9a-f]{32}$/),
    screens: z.array(screenSchema).max(MAX_SCREENS),
    ways: z.array(waySchema).max(MAX_WAYS),
  })
  .strict();

export type AppMap = z.infer<typeof mapSchema>;
export type MapScreen = z.infer<typeof screenSchema>;
export type MapTarget = z.infer<typeof targetSchema>;
export type MapWay = z.infer<typeof waySchema>;

/** What identifies a screen: its app, its heading and the kinds of elements on it. */
export interface ScreenPrint {
  readonly package: string;
  readonly heading: string | undefined;
  /** True when the heading is a real title. The topmost text of a list changes as it scrolls. */
  readonly titled: boolean;
  readonly parts: readonly string[];
}

export function emptyMap(packageName: string, salt: string = randomBytes(16).toString("hex")): AppMap {
  return { schemaVersion: 1, package: packageName, salt, screens: [], ways: [] };
}

/** The same words give the same fingerprint, whatever their case and spacing. */
export function fingerprint(text: string, salt: string): string {
  return createHash("sha256").update(`${salt}\u0000${text.trim().toLowerCase().replace(/\s+/g, " ")}`).digest("hex").slice(0, 12);
}

const textOf = (node: UiNode): string => (node.text.trim() === "" ? node.description : node.text).trim();
const shortIdOf = (resourceId: string): string => resourceId.split("/").at(-1) ?? "";
const shortId = (node: UiNode): string => shortIdOf(node.resourceId);
const area = (node: UiNode): number => (node.bounds.right - node.bounds.left) * (node.bounds.bottom - node.bounds.top);
const contains = (outer: UiNode, inner: UiNode): boolean =>
  inner.bounds.left >= outer.bounds.left &&
  inner.bounds.right <= outer.bounds.right &&
  inner.bounds.top >= outer.bounds.top &&
  inner.bounds.bottom <= outer.bounds.bottom;

export function ownNodes(nodes: readonly UiNode[]): readonly UiNode[] {
  const counts = new Map<string, number>();
  for (const node of nodes) {
    if (node.packageName === "com.android.systemui" || node.packageName === "" || !node.visibleToUser) continue;
    counts.set(node.packageName, (counts.get(node.packageName) ?? 0) + 1);
  }
  const [front] = [...counts].toSorted((a, b) => b[1] - a[1]);
  return front === undefined ? [] : nodes.filter((node) => node.visibleToUser && node.packageName === front[0]);
}

export function frontPackage(nodes: readonly UiNode[]): string | undefined {
  return ownNodes(nodes)[0]?.packageName;
}

/** The screen's heading: a title element near the top, or else the topmost text there. */
function headingOf(nodes: readonly UiNode[]): { readonly text: string; readonly titled: boolean } | undefined {
  const bottom = Math.max(1, ...nodes.map((node) => node.bounds.bottom));
  const high = nodes.filter((node) => textOf(node) !== "" && node.bounds.top < bottom * 0.3);
  const titled = high.find((node) => /toolbar|action_bar_title|homepage_title|alertTitle|header_title/i.test(node.resourceId));
  const top = titled ?? high.filter((node) => !node.clickable).toSorted((a, b) => a.bounds.top - b.bounds.top)[0];
  return top === undefined ? undefined : { text: textOf(top), titled: titled !== undefined };
}

export function printOf(nodes: readonly UiNode[], salt: string): ScreenPrint | undefined {
  const own = ownNodes(nodes);
  const [first] = own;
  if (first === undefined || own.length < MIN_NODES) return undefined;
  const heading = headingOf(own);
  const parts = new Set(own.map((node) => `${node.className.split(".").at(-1) ?? ""}|${shortId(node)}`));
  return {
    package: first.packageName,
    heading: heading === undefined ? undefined : fingerprint(heading.text, salt),
    titled: heading?.titled === true,
    parts: [...parts].toSorted().slice(0, MAX_PARTS),
  };
}

function likeness(a: readonly string[], b: readonly string[]): number {
  const other = new Set(b);
  const shared = a.filter((part) => other.has(part)).length;
  const all = a.length + b.length - shared;
  return all === 0 ? 0 : shared / all;
}

/** Still the same screen after scrolling it: alike, and without a title that says otherwise. */
export function isSameScrolled(screen: MapScreen, seen: ScreenPrint): boolean {
  return !seen.titled && likeness(screen.parts, seen.parts) >= SAME_SCREEN;
}

export function recognise(map: AppMap, seen: ScreenPrint): MapScreen | undefined {
  if (seen.package !== map.package) return undefined;
  let best: MapScreen | undefined;
  let score = SAME_SCREEN;
  for (const screen of map.screens) {
    if (screen.heading !== seen.heading) continue;
    const like = likeness(screen.parts, seen.parts);
    if (like >= score) {
      best = screen;
      score = like;
    }
  }
  return best;
}

/** Words that change or send something. A walk must never press them again. */
export const NOT_A_WAY =
  /\b(send|delete|remove|erase|reset|wipe|clear|buy|pay|purchase|order|subscribe|checkout|confirm|submit|post|publish|share|call|dial|install|uninstall|format|log ?out|sign ?out|sign ?in|log ?in|accept|agree|allow|block|report|transfer|donate|follow|join|save|ok|yes)\b|senden|l(ö|oe)schen|entfernen|zur(ü|ue)cksetzen|kaufen|zahlen|bezahlen|bestellen|abonnieren|best(ä|ae)tigen|absenden|ver(ö|oe)ffentlichen|teilen|anrufen|installieren|abmelden|anmelden|akzeptieren|zustimmen|zulassen|blockieren|melden|(ü|ue)berweisen|spenden|folgen|beitreten|speichern/i;

/** True when a label or element id says the control would change or send something. */
export function isNotAWay(text: string, resourceId = ""): boolean {
  return NOT_A_WAY.test(text) || NOT_A_WAY.test(shortIdOf(resourceId).replaceAll(/[_-]/g, " "));
}

/** Dialog buttons answer a question. That's a decision, not a way. */
export function isDialogButton(resourceId: string): boolean {
  return /^android:id\/button\d+$/.test(resourceId);
}

/** A tap on this element must never be replayed by itself. */
export function isRiskyTarget(text: string, resourceId: string): boolean {
  return isDialogButton(resourceId) || isNotAWay(text, resourceId);
}

/** The clickable element under a point, described so it can be found again. undefined when it isn't a way. */
export function targetAtPoint(nodes: readonly UiNode[], at: Point, salt: string): MapTarget | undefined {
  const own = ownNodes(nodes);
  const under = own
    .filter(
      (node) =>
        node.clickable && node.bounds.left <= at.x && node.bounds.right >= at.x && node.bounds.top <= at.y && node.bounds.bottom >= at.y,
    )
    .toSorted((a, b) => area(a) - area(b))[0];
  if (under === undefined || /EditText|Switch|CheckBox|RadioButton|SeekBar|ToggleButton/.test(under.className)) return undefined;
  if (isDialogButton(under.resourceId)) return undefined;
  const text = labelOf(own, under);
  if (isNotAWay(text, under.resourceId)) return undefined;
  if (text === "" && under.resourceId === "") return undefined;
  return {
    id: under.resourceId.slice(0, 200),
    kind: under.className.slice(0, 200),
    ...(text === "" ? {} : { text: fingerprint(text, salt) }),
  };
}

/** An element's own text, or the first text inside it, such as a row's title. */
export function labelOf(nodes: readonly UiNode[], node: UiNode): string {
  if (textOf(node) !== "") return textOf(node);
  const inside = nodes.find((other) => other !== node && contains(node, other) && textOf(other) !== "");
  return inside === undefined ? "" : textOf(inside);
}

/** Where to tap for a stored target. undefined when it isn't there, or when it isn't the only one. */
export function findTarget(nodes: readonly UiNode[], target: MapTarget, salt: string): Point | undefined {
  const own = ownNodes(nodes);
  const matches = own.filter((node) => {
    if (!node.clickable || node.resourceId !== target.id || node.className !== target.kind) return false;
    const text = labelOf(own, node);
    return target.text === undefined ? text === "" : text !== "" && fingerprint(text, salt) === target.text;
  });
  const [only] = matches;
  if (only === undefined || matches.length > 1) return undefined;
  return { x: Math.round((only.bounds.left + only.bounds.right) / 2), y: Math.round((only.bounds.top + only.bounds.bottom) / 2) };
}

const sameTarget = (a: MapWay["by"], b: MapWay["by"]): boolean =>
  a === "back" || b === "back" ? a === b : a.id === b.id && a.kind === b.kind && a.text === b.text;

/** Adds a screen, or refreshes what is known about it. */
export function addScreen(map: AppMap, seen: ScreenPrint, at: number): { readonly map: AppMap; readonly screen: MapScreen } {
  const existing = recognise(map, seen);
  const screen: MapScreen = {
    id: existing?.id ?? Math.max(-1, ...map.screens.map((item) => item.id)) + 1,
    ...(seen.heading === undefined ? {} : { heading: seen.heading }),
    parts: [...seen.parts],
    seen: at,
  };
  const kept = [...map.screens.filter((item) => item.id !== screen.id), screen].toSorted((a, b) => b.seen - a.seen).slice(0, MAX_SCREENS);
  const ids = new Set(kept.map((item) => item.id));
  return { map: { ...map, screens: kept, ways: map.ways.filter((way) => ids.has(way.from) && ids.has(way.to)) }, screen };
}

/** One tap leads to one place: what was seen last replaces what was known. */
export function addWay(map: AppMap, from: number, to: number, by: MapWay["by"], at: number): AppMap {
  if (from === to) return map;
  const others = map.ways.filter((way) => way.from !== from || !sameTarget(way.by, by));
  return { ...map, ways: [...others, { from, to, by, seen: at }].toSorted((a, b) => b.seen - a.seen).slice(0, MAX_WAYS) };
}

/** Screens the words can mean: their heading, or the entry that opens them. */
export function placesFor(map: AppMap, words: string): ReadonlySet<number> {
  const wanted = fingerprint(words, map.salt);
  return new Set([
    ...map.screens.filter((screen) => screen.heading === wanted).map((screen) => screen.id),
    ...map.ways.filter((way) => way.by !== "back" && way.by.text === wanted).map((way) => way.to),
  ]);
}

/** The shortest known walk. An empty one means being there already, undefined that there is none. */
export function route(map: AppMap, from: number, to: ReadonlySet<number>): readonly MapWay[] | undefined {
  const reached = new Map<number, readonly MapWay[]>([[from, []]]);
  const queue = [from];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const walked = reached.get(next) ?? [];
    if (to.has(next)) return walked;
    for (const way of map.ways) {
      if (way.from !== next || reached.has(way.to)) continue;
      reached.set(way.to, [...walked, way]);
      queue.push(way.to);
    }
  }
  return undefined;
}

export class MapStore {
  private readonly cache = new Map<string, AppMap>();

  constructor(private readonly files: GameProfileFiles) {}

  get(packageName: string): AppMap {
    const cached = this.cache.get(packageName) ?? this.load(packageName) ?? emptyMap(packageName);
    this.cache.set(packageName, cached);
    return cached;
  }

  save(map: AppMap): void {
    this.cache.set(map.package, map);
    this.files.write(`${map.package}.json`, `${JSON.stringify(map)}\n`);
  }

  delete(packageName: string): boolean {
    const known = this.load(packageName) !== undefined;
    this.cache.delete(packageName);
    if (known) this.files.remove(`${packageName}.json`);
    return known;
  }

  list(): MapSummary[] {
    return this.files
      .list()
      .flatMap((name) => this.load(name.replace(/\.json$/, "")) ?? [])
      .filter((map) => map.ways.length > 0)
      .map((map) => ({ package: map.package, screens: map.screens.length, ways: map.ways.length }))
      .toSorted((a, b) => a.package.localeCompare(b.package));
  }

  private load(packageName: string): AppMap | undefined {
    if (!gamePackageSchema.safeParse(packageName).success) return undefined;
    const text = this.files.read(`${packageName}.json`);
    if (text === undefined) return undefined;
    try {
      const map = mapSchema.parse(JSON.parse(text));
      return map.package === packageName ? map : undefined;
    } catch {
      return undefined;
    }
  }
}

interface Pending {
  readonly package: string;
  readonly from: number;
  readonly by: MapWay["by"];
}

/** Draws the maps. It only looks at screens that were read anyway, so it costs the agent nothing. */
export class MapRecorder {
  private readonly pending = new Map<string, Pending>();
  /** The screen seen last on each phone, and whether it was scrolled since. */
  private readonly last = new Map<string, { readonly package: string; readonly id: number; readonly scrolled: boolean }>();

  constructor(
    private readonly store: MapStore,
    private readonly now: () => number,
  ) {}

  /** Something is about to happen on a screen that was just read. */
  before(serial: string, nodes: readonly UiNode[], action: Point | "back"): void {
    const from = this.saw(serial, nodes);
    this.pending.delete(serial);
    if (from === undefined) return;
    const { map, screen } = from;
    const by = action === "back" ? action : targetAtPoint(nodes, action, map.salt);
    if (by !== undefined) this.pending.set(serial, { package: map.package, from: screen.id, by });
  }

  /** Something else happened, such as typing or a swipe, so the next screen says nothing about the last tap. */
  interrupt(serial: string): void {
    this.pending.delete(serial);
    this.last.delete(serial);
  }

  /** The screen was scrolled. What it shows next is most likely the same screen, further down. */
  scrolled(serial: string): void {
    this.pending.delete(serial);
    const last = this.last.get(serial);
    if (last !== undefined) this.last.set(serial, { ...last, scrolled: true });
  }

  /** A screen was read. When it follows a tap and is a different one, the tap was a way. */
  saw(serial: string, nodes: readonly UiNode[]): { readonly map: AppMap; readonly screen: MapScreen } | undefined {
    const packageName = frontPackage(nodes);
    if (packageName === undefined || !gamePackageSchema.safeParse(packageName).success) return undefined;
    const known = this.store.get(packageName);
    const seen = printOf(nodes, known.salt);
    if (seen === undefined) return undefined;
    const pending = this.pending.get(serial);
    const last = this.last.get(serial);
    const from = last?.scrolled === true && last.package === packageName ? known.screens.find((screen) => screen.id === last.id) : undefined;
    if (from !== undefined && pending === undefined && isSameScrolled(from, seen)) return { map: known, screen: from };
    const before = recognise(known, seen);
    // Still on the way: the tap hasn't done anything yet.
    if (pending !== undefined && before?.id === pending.from) return { map: known, screen: before };
    this.pending.delete(serial);
    const added = addScreen(known, seen, this.now());
    this.last.set(serial, { package: packageName, id: added.screen.id, scrolled: false });
    const linked =
      pending?.package === packageName ? addWay(added.map, pending.from, added.screen.id, pending.by, this.now()) : added.map;
    // Only what changes the map is worth writing to disk.
    if (before === undefined || linked.ways.length !== known.ways.length || pending !== undefined) this.store.save(linked);
    return { map: linked, screen: added.screen };
  }
}

/** Screen pixels as the phone counts them, from a fraction of the picture. */
export function toDevicePoint(at: Point, video: Size, device: Size): Point {
  return { x: Math.round((at.x * device.width) / video.width), y: Math.round((at.y * device.height) / video.height) };
}
