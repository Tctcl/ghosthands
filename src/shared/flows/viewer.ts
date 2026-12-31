import { findNode, flowNodes, type Flow, type FlowNode } from "./format.js";
import { getPiece, type PieceKind } from "./pieces.js";
import type { DoneWhen, FlowEvent, Recording } from "./recording.js";
import type { FlowRunSummary } from "./runs.js";

export const OLD_PAGE_TEXT =
  "The screen was read before the new page opened, so this choice was made on the old page.";

export const ALWAYS_ON = ["Pause", "Permissions", "Risk check", "Visible cursor", "Log"] as const;

export const PLAYBACK_SPEEDS = [0.5, 1, 2, 4] as const;
export const ZOOM_BASE = 1.5;
export const ZOOM_MAX_EXP = 6;

export const TREE_CARD_WIDTH = 190;
export const TREE_CARD_HEIGHT = 78;
export const TREE_GAP_X = 40;
export const TREE_GAP_Y = 3;
export const TREE_PAD = 10;
export const TREE_MIN_SCALE = 0.15;
export const TREE_MAX_SCALE = 2.4;
const TREE_FIT_READABLE = 0.75;

export function formatDuration(ms: number): string {
  const value = Number.isFinite(ms) ? ms : 0;
  if (Math.abs(value) >= 1000) return `${(value / 1000).toFixed(1)} s`;
  return `${Math.round(value)} ms`;
}

export function formatSeconds(ms: number): string {
  const value = Number.isFinite(ms) ? ms : 0;
  return `${(value / 1000).toFixed(2)} s`;
}

export function formatPercent(probability: number): string {
  const n = Number(probability);
  if (!Number.isFinite(n)) return "0%";
  const pct = Math.round(n * 1000) / 10;
  if (Math.abs(pct - Math.round(pct)) < 1e-9) return `${Math.round(pct)}%`;
  return `${pct.toFixed(1)}%`;
}

export function formatShare(part: number, total: number): string {
  if (!total || !Number.isFinite(total)) return "0%";
  return formatPercent(part / total);
}

/** Shows a recorded timestamp as its local plain date, such as 2026-12-28. */
export function formatRunDate(isoDate: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  const year = String(parsed.getFullYear()).padStart(4, "0");
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Words what a done_when condition asks of the screen. */
export function doneWhenNeed(doneWhen: { readonly text: string; readonly checked?: boolean | undefined }): string {
  if (doneWhen.checked === true) return `“${doneWhen.text}” needs to be on`;
  if (doneWhen.checked === false) return `“${doneWhen.text}” needs to be off`;
  return `“${doneWhen.text}” needs to be on the screen`;
}

export function capitalize(text: string): string {
  return text === "" ? text : text.charAt(0).toUpperCase() + text.slice(1);
}

export function plural(count: number, word: string): string {
  return count === 1 ? word : `${word}s`;
}

/** Strips Android class names from choice and action text and turns checked states into on and off. */
export function cleanActionText(raw: string): string {
  let text = raw.replace(/\s+/g, " ").trim();
  const match =
    /\s*\((?:(?:[A-Za-z0-9_$]+\.)*[A-Z][A-Za-z0-9_$]*|row)(?:,\s*((?:un)?checked))?\)\s*$/.exec(text);
  if (match !== null) {
    const state = match[1];
    const suffix = state === "unchecked" ? " (off)" : state === "checked" ? " (on)" : "";
    text = `${text.slice(0, match.index)}${suffix}`;
  }
  if (text !== "" && /^[a-z]/.test(text)) {
    text = text.charAt(0).toUpperCase() + text.slice(1);
  }
  return text;
}

const WHY_TEXT: Readonly<Record<string, string>> = {
  code_checks_done: "Code already checks this, so the model is not asked.",
  switch_not_asked_for: "The goal does not ask for this switch.",
  nothing_to_go_back_to: "Nothing to go back to on this screen.",
  tried_before: "Tried before in this run.",
};

export function whyText(why: string): string {
  return WHY_TEXT[why] ?? why.replaceAll("_", " ");
}

export function settingLabel(nodeTitle: string, key: string, value: unknown): string {
  if (key === "wait_for_page") return `Waits for the page: ${value === true ? "on" : "off"}`;
  if (key === "max_steps") {
    const count = Number(value);
    return `At most ${value} ${plural(count, "step")}`;
  }
  if (key === "needs") {
    const n = Number(value);
    return `${nodeTitle} must be ${Number.isFinite(n) ? formatPercent(n) : String(value)} sure`;
  }
  return `${key.replaceAll("_", " ")}: ${String(value)}`;
}

export function pieceKind(piece: string): PieceKind | "unknown" {
  return getPiece(piece)?.kind ?? "unknown";
}

/** A colour token for a piece, so any flow gets colours from its own pieces. */
export function pieceColor(piece: string): string {
  switch (piece) {
    case "read_screen":
      return "var(--agent-4)";
    case "check_done":
      return "var(--agent-1)";
    case "list_choices":
      return "var(--agent-5)";
    case "decision_model":
      return "var(--agent-2)";
    case "chat_model":
      return "var(--agent-3)";
    case "act":
      return "var(--agent-6)";
    case "first_that_works":
    case "all_in_order":
    case "repeat":
      return "var(--ecto)";
    case "replay":
    case "hand_back":
      return "var(--muted)";
    default:
      return "var(--muted)";
  }
}

export function eventNodeTitle(run: Pick<Recording, "flow">, nodeId: string): string {
  return findNode(run.flow, nodeId)?.title ?? nodeId;
}

export function flowPath(flow: Flow, nodeId: string): FlowNode[] {
  function walk(node: FlowNode, trail: readonly FlowNode[]): FlowNode[] | undefined {
    const next = [...trail, node];
    if (node.id === nodeId) return next;
    for (const child of node.children ?? []) {
      const found = walk(child, next);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  return walk(flow.root, []) ?? [];
}

export function roundCount(run: Recording): number {
  let max = 0;
  for (const event of run.events) if (event.round > max) max = event.round;
  return max;
}

export function eventIsOldPage(event: FlowEvent): boolean {
  return event.piece === "read_screen" && event.data.changed === false;
}

export function eventPicture(event: FlowEvent): string | undefined {
  return event.piece === "read_screen" ? event.data.picture : undefined;
}

export function pictureNamesOf(run: Recording): string[] {
  const names: string[] = [];
  for (const event of run.events) {
    const picture = eventPicture(event);
    if (picture !== undefined && !names.includes(picture)) names.push(picture);
  }
  return names;
}

export interface EventStatus {
  readonly text: string;
  readonly tone: "good" | "warn" | "neutral";
}

export function eventStatus(event: FlowEvent): EventStatus {
  if (event.piece === "read_screen") {
    return event.data.changed === false
      ? { text: "Old page", tone: "warn" }
      : { text: "OK", tone: "good" };
  }
  if (event.piece === "check_done") {
    return event.status === "yes"
      ? { text: "Goal met", tone: "good" }
      : { text: "Goal not met", tone: "warn" };
  }
  if (event.piece === "decision_model") {
    return event.status === "picked"
      ? { text: "Picked", tone: "good" }
      : { text: "Unsure", tone: "warn" };
  }
  if (event.piece === "chat_model") return { text: "Picked", tone: "good" };
  if (event.status === "ok" || event.status === "yes" || event.status === "picked") {
    return { text: "OK", tone: "good" };
  }
  return { text: capitalize(event.status.replaceAll("_", " ")), tone: "neutral" };
}

export function eventStatusWord(event: FlowEvent): string {
  if (event.piece === "check_done") return event.status === "yes" ? "goal met" : "goal not met";
  if (event.piece === "decision_model") return event.status === "picked" ? "picked" : "unsure";
  if (event.piece === "chat_model") return "picked";
  if (event.piece === "read_screen" && event.data.changed === false) return "old page";
  return event.status.replaceAll("_", " ");
}

export function formatEventLiveValue(event: FlowEvent): string {
  switch (event.piece) {
    case "read_screen": {
      const time = formatDuration(event.took_ms);
      return event.data.changed === false ? `Old page · ${time}` : time;
    }
    case "check_done":
      return event.status === "yes" ? "Goal met" : "Not met yet";
    case "list_choices": {
      const n = event.data.choices.length;
      const m = event.data.left_out.length;
      return `${n} ${plural(n, "choice")}, ${m} left out`;
    }
    case "decision_model": {
      const top = event.data.top;
      const hit = top.find((item) => item.number === event.data.number) ?? top[0];
      const sure = hit === undefined ? "" : formatPercent(hit.probability);
      if (event.status === "picked") {
        return `${sure === "" ? "" : `${sure} sure, `}picked #${event.data.number ?? "?"}`;
      }
      const needs = event.data.needs === undefined ? "" : `, needs ${formatPercent(event.data.needs)}`;
      return sure === "" ? "Unsure" : `${sure} sure${needs}`;
    }
    case "chat_model":
      return event.data.number === undefined ? capitalize(event.status) : `picked #${event.data.number}`;
    case "act":
      return `${event.data.kind} · ${formatDuration(event.took_ms)}`;
    case "replay":
    case "hand_back":
      return event.data.message ?? capitalize(event.status.replaceAll("_", " "));
    default:
      return capitalize(event.status.replaceAll("_", " "));
  }
}

export interface RoundEvent {
  readonly event: FlowEvent;
  readonly index: number;
}

export interface RoundInfo {
  readonly round: number;
  readonly events: readonly RoundEvent[];
  readonly start: number;
  readonly end: number;
  readonly firstIndex: number;
  readonly oldPage: boolean;
  readonly read: RoundEvent | undefined;
  readonly readEvents: readonly RoundEvent[];
  readonly prev: number | undefined;
  readonly next: number | undefined;
}

export function buildRounds(run: Recording): RoundInfo[] {
  const groups = new Map<number, RoundEvent[]>();
  run.events.forEach((event, index) => {
    const entry = { event, index };
    const list = groups.get(event.round);
    if (list === undefined) groups.set(event.round, [entry]);
    else list.push(entry);
  });
  const numbers = [...groups.keys()].sort((a, b) => a - b);
  return numbers.map((round, position) => {
    const events = groups.get(round) ?? [];
    const first = events[0];
    const start = first?.event.at_ms ?? 0;
    const nextNumber = numbers[position + 1];
    const nextEvents = nextNumber === undefined ? undefined : groups.get(nextNumber);
    const nextStart = nextEvents?.[0]?.event.at_ms ?? run.result.took_ms;
    const readEvents = events.filter((entry) => entry.event.piece === "read_screen");
    return {
      round,
      events,
      start,
      end: Math.max(start, nextStart),
      firstIndex: first?.index ?? 0,
      oldPage: readEvents.some((entry) => eventIsOldPage(entry.event)),
      read: readEvents[0],
      readEvents,
      prev: numbers[position - 1],
      next: numbers[position + 1],
    };
  });
}

export function roundOf(rounds: readonly RoundInfo[], roundNo: number): RoundInfo | undefined {
  return rounds.find((round) => round.round === roundNo) ?? rounds[0];
}

export function roundPicture(round: RoundInfo): { readonly picture: string; readonly index: number } | undefined {
  for (const entry of round.readEvents) {
    if (entry.event.piece === "read_screen" && entry.event.data.picture !== undefined) {
      return { picture: entry.event.data.picture, index: entry.index };
    }
  }
  return undefined;
}

export function activeEventIndexAt(run: Recording, timeMs: number): number {
  if (run.events.length === 0) return 0;
  let found = 0;
  for (let index = 0; index < run.events.length; index += 1) {
    const event = run.events[index];
    if (event !== undefined && event.at_ms <= timeMs + 1e-6) found = index;
    else break;
  }
  return found;
}

export interface TreeLayoutNode {
  readonly id: string;
  readonly title: string;
  readonly about: string;
  readonly piece: string;
  readonly kind: PieceKind | "unknown";
  readonly settings: Readonly<Record<string, unknown>>;
  readonly parentId: string | undefined;
  readonly depth: number;
  readonly childIds: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly cx: number;
  readonly cy: number;
}

export interface TreeLayoutEdge {
  readonly from: string;
  readonly to: string;
  readonly path: string;
}

export interface TreeLayout {
  readonly rootId: string;
  readonly nodes: readonly TreeLayoutNode[];
  readonly edges: readonly TreeLayoutEdge[];
  readonly width: number;
  readonly height: number;
  readonly byId: ReadonlyMap<string, TreeLayoutNode>;
}

interface TreeNodeDraft {
  readonly raw: FlowNode;
  readonly parentId: string | undefined;
  readonly depth: number;
  readonly childIds: string[];
  x: number;
  y: number;
  width: number;
  height: number;
  cy: number;
}

/** Lays out any flow from left to right, with children in their flow order. */
export function layoutFlowTree(
  flow: Flow,
  options?: {
    readonly cardWidth?: number;
    readonly cardHeight?: number;
    readonly heights?: ReadonlyMap<string, number>;
  },
): TreeLayout {
  const cardWidth = options?.cardWidth ?? TREE_CARD_WIDTH;
  const cardHeight = options?.cardHeight ?? TREE_CARD_HEIGHT;
  const drafts: TreeNodeDraft[] = [];
  const byId = new Map<string, TreeNodeDraft>();
  let maxDepth = 0;

  function walk(raw: FlowNode, parentId: string | undefined, depth: number): TreeNodeDraft {
    const draft: TreeNodeDraft = {
      raw,
      parentId,
      depth,
      childIds: [],
      x: 0,
      y: 0,
      width: cardWidth,
      height: options?.heights?.get(raw.id) ?? cardHeight,
      cy: 0,
    };
    drafts.push(draft);
    byId.set(raw.id, draft);
    maxDepth = Math.max(maxDepth, depth);
    for (const child of raw.children ?? []) {
      draft.childIds.push(child.id);
      walk(child, raw.id, depth + 1);
    }
    return draft;
  }
  const root = walk(flow.root, undefined, 0);

  const colWidths: number[] = [];
  for (const draft of drafts) {
    const current = colWidths[draft.depth] ?? 0;
    colWidths[draft.depth] = Math.max(current, draft.width);
  }
  const colX: number[] = [];
  let nextX = TREE_PAD;
  for (let depth = 0; depth <= maxDepth; depth += 1) {
    colX[depth] = nextX;
    nextX += (colWidths[depth] ?? cardWidth) + TREE_GAP_X;
  }

  let cursor = TREE_PAD;
  function place(draft: TreeNodeDraft): void {
    if (draft.childIds.length === 0) {
      draft.cy = cursor + draft.height / 2;
      cursor += draft.height + TREE_GAP_Y;
    } else {
      for (const childId of draft.childIds) {
        const child = byId.get(childId);
        if (child !== undefined) place(child);
      }
      const first = byId.get(draft.childIds[0] ?? "");
      const last = byId.get(draft.childIds[draft.childIds.length - 1] ?? "");
      draft.cy = first !== undefined && last !== undefined ? (first.cy + last.cy) / 2 : TREE_PAD + draft.height / 2;
    }
    const columnWidth = colWidths[draft.depth] ?? draft.width;
    draft.x = (colX[draft.depth] ?? TREE_PAD) + (columnWidth - draft.width) / 2;
    draft.y = draft.cy - draft.height / 2;
  }
  place(root);

  const nodes: TreeLayoutNode[] = drafts.map((draft) => ({
    id: draft.raw.id,
    title: draft.raw.title,
    about: draft.raw.about ?? "",
    piece: draft.raw.piece,
    kind: pieceKind(draft.raw.piece),
    settings: draft.raw.settings ?? {},
    parentId: draft.parentId,
    depth: draft.depth,
    childIds: draft.childIds,
    x: draft.x,
    y: draft.y,
    width: draft.width,
    height: draft.height,
    cx: draft.x + draft.width / 2,
    cy: draft.cy,
  }));
  const layoutById = new Map(nodes.map((node) => [node.id, node] as const));
  const edges: TreeLayoutEdge[] = [];
  for (const node of nodes) {
    if (node.parentId === undefined) continue;
    const parent = layoutById.get(node.parentId);
    if (parent === undefined) continue;
    const x1 = parent.x + parent.width;
    const y1 = parent.y + parent.height / 2;
    const x2 = node.x;
    const y2 = node.y + node.height / 2;
    const dx = x2 - x1;
    edges.push({
      from: parent.id,
      to: node.id,
      path: `M ${x1} ${y1} C ${x1 + dx * 0.5} ${y1}, ${x2 - dx * 0.5} ${y2}, ${x2} ${y2}`,
    });
  }
  const width = Math.max(1, nextX - TREE_GAP_X + TREE_PAD);
  const height = Math.max(1, cursor - TREE_GAP_Y + TREE_PAD);
  return { rootId: flow.root.id, nodes, edges, width, height, byId: layoutById };
}

export interface TimelineTrack {
  readonly id: string;
  readonly title: string;
  readonly piece: string;
  readonly quiet: boolean;
}

/** Tracks come from the run's own flow: leaves, plus any piece that recorded an event. */
export function timelineTracks(run: Recording): TimelineTrack[] {
  const withEvents = new Set(run.events.map((event) => event.node));
  return flowNodes(run.flow)
    .filter((entry) => (entry.node.children?.length ?? 0) === 0 || withEvents.has(entry.node.id))
    .map((entry) => ({
      id: entry.node.id,
      title: entry.node.title,
      piece: entry.node.piece,
      quiet: !withEvents.has(entry.node.id),
    }));
}

export function zoomFactor(exp: number): number {
  const clamped = Math.max(0, Math.min(ZOOM_MAX_EXP, Math.trunc(exp)));
  return ZOOM_BASE ** clamped;
}

export function timelineScale(totalMs: number, viewWidth: number, zoomExp: number): number {
  const total = totalMs > 0 ? totalMs : 1;
  const width = Math.max(80, viewWidth - 1);
  return (width / total) * zoomFactor(zoomExp);
}

export interface TimelineBand {
  readonly round: number;
  readonly start: number;
  readonly end: number;
  readonly left: number;
  readonly width: number;
  readonly oldPage: boolean;
  readonly firstIndex: number;
  readonly fullLabel: string;
  readonly shortLabel: string;
  readonly compact: boolean;
}

export interface TimelineTick {
  readonly left: number;
  readonly major: boolean;
  readonly label: string | undefined;
  readonly first: boolean;
  readonly last: boolean;
}

export interface TimelineFilm {
  readonly round: number;
  readonly left: number;
  readonly width: number;
  readonly picture: string;
  readonly oldPage: boolean;
  readonly readIndex: number;
}

export interface TimelineBlock {
  readonly index: number;
  readonly round: number;
  readonly node: string;
  readonly piece: string;
  readonly left: number;
  readonly width: number;
  readonly stale: boolean;
  readonly unsure: boolean;
  readonly label: string | undefined;
}

export interface TimelineShade {
  readonly left: number;
  readonly width: number;
  readonly stale: boolean;
}

export interface TimelineLayout {
  readonly pxPerMs: number;
  readonly innerWidth: number;
  readonly bands: readonly TimelineBand[];
  readonly ticks: readonly TimelineTick[];
  readonly films: readonly TimelineFilm[];
  readonly blocks: readonly TimelineBlock[];
  readonly shades: readonly TimelineShade[];
  readonly hasStale: boolean;
}

export function layoutTimeline(
  run: Recording,
  rounds: readonly RoundInfo[],
  viewWidth: number,
  zoomExp: number,
): TimelineLayout {
  const total = run.result.took_ms > 0 ? run.result.took_ms : 1;
  const pxPerMs = timelineScale(total, viewWidth, zoomExp);
  const innerWidth = Math.max(1, total * pxPerMs);

  const bands: TimelineBand[] = rounds.map((round) => {
    let left = round.start * pxPerMs;
    const width = Math.max(16, (round.end - round.start) * pxPerMs);
    if (left + width > innerWidth) left = Math.max(0, innerWidth - width);
    const fullLabel = `Round ${round.round}${round.oldPage ? " · old page" : ""}`;
    const compact = width < fullLabel.length * 6.1 + 14;
    return {
      round: round.round,
      start: round.start,
      end: round.end,
      left,
      width,
      oldPage: round.oldPage,
      firstIndex: round.firstIndex,
      fullLabel,
      shortLabel: `R${round.round}${round.oldPage ? " old" : ""}`,
      compact,
    };
  });

  const totalSec = total / 1000;
  const candidates = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 30, 60];
  let step = 60;
  for (const candidate of candidates) {
    if (candidate * 1000 * pxPerMs >= 58) {
      step = candidate;
      break;
    }
  }
  const minorOk = (step * 1000 * pxPerMs) / 5 >= 9;
  const majorCount = Math.floor(totalSec / step + 1e-9);
  const ticks: TimelineTick[] = [];
  for (let tickIndex = 0; tickIndex <= majorCount; tickIndex += 1) {
    const tSec = tickIndex * step;
    const x = tSec * 1000 * pxPerMs;
    const rounded = Math.abs(tSec - Math.round(tSec)) < 1e-9 ? String(Math.round(tSec)) : String(Math.round(tSec * 100) / 100);
    ticks.push({ left: x, major: true, label: `${rounded} s`, first: tickIndex === 0, last: x > innerWidth - 20 });
    if (minorOk && tickIndex < majorCount) {
      for (let minorIndex = 1; minorIndex < 5; minorIndex += 1) {
        const minorX = (tickIndex + minorIndex / 5) * step * 1000 * pxPerMs;
        if (minorX > innerWidth) break;
        ticks.push({ left: minorX, major: false, label: undefined, first: false, last: false });
      }
    }
  }

  const films: TimelineFilm[] = [];
  for (const round of rounds) {
    const picture = roundPicture(round);
    if (picture === undefined) continue;
    const filmWidth = 23;
    let left = round.start * pxPerMs;
    if (left + filmWidth > innerWidth) left = Math.max(0, innerWidth - filmWidth);
    films.push({
      round: round.round,
      left,
      width: filmWidth,
      picture: picture.picture,
      oldPage: round.oldPage,
      readIndex: picture.index,
    });
  }

  const roundByNumber = new Map(rounds.map((round) => [round.round, round] as const));
  const blocks: TimelineBlock[] = [];
  run.events.forEach((event, index) => {
    const round = roundByNumber.get(event.round);
    const stale = round?.oldPage === true;
    const width = Math.max(10, event.took_ms * pxPerMs);
    let left = event.at_ms * pxPerMs;
    if (left + width > innerWidth) left = Math.max(0, innerWidth - width);
    blocks.push({
      index,
      round: event.round,
      node: event.node,
      piece: event.piece,
      left,
      width,
      stale,
      unsure: event.status === "unsure",
      label: width >= 34 ? formatDuration(event.took_ms) : undefined,
    });
  });

  const shades: TimelineShade[] = [];
  rounds.forEach((round, index) => {
    if (index === 0 && !round.oldPage) return;
    shades.push({
      left: round.start * pxPerMs,
      width: round.oldPage ? Math.max(1, (round.end - round.start) * pxPerMs) : 0,
      stale: round.oldPage,
    });
  });

  return {
    pxPerMs,
    innerWidth,
    bands,
    ticks,
    films,
    blocks,
    shades,
    hasStale: rounds.some((round) => round.oldPage),
  };
}

export interface TreeViewTransform {
  readonly scale: number;
  readonly tx: number;
  readonly ty: number;
}

export function fitTreeView(
  layout: TreeLayout,
  canvasWidth: number,
  canvasHeight: number,
  reservedBottom = 0,
): TreeViewTransform {
  const margin = 12;
  const availWidth = Math.max(40, canvasWidth - margin * 2);
  const availHeight = Math.max(40, canvasHeight - margin - (reservedBottom + 20) - 4);
  const scale = Math.max(TREE_MIN_SCALE, Math.min(1, Math.min(availWidth / layout.width, availHeight / layout.height)));
  return {
    scale,
    tx: margin + (availWidth - layout.width * scale) / 2,
    ty: margin + Math.max(0, (availHeight - layout.height * scale) / 2),
  };
}

export function centerTreeOnNode(
  layout: TreeLayout,
  nodeId: string,
  canvasWidth: number,
  canvasHeight: number,
  reservedBottom = 0,
): TreeViewTransform {
  const node = layout.byId.get(nodeId) ?? layout.byId.get(layout.rootId);
  const margin = 12;
  const availHeight = Math.max(40, canvasHeight - margin - (reservedBottom + 20) - 4);
  const cx = node?.cx ?? layout.width / 2;
  const cy = node?.cy ?? layout.height / 2;
  const scale = 1;
  return {
    scale,
    tx: canvasWidth / 2 - cx * scale,
    ty: margin + availHeight / 2 - cy * scale,
  };
}

export function autoTreeView(
  layout: TreeLayout,
  nodeId: string,
  canvasWidth: number,
  canvasHeight: number,
  reservedBottom = 0,
): TreeViewTransform {
  const fit = fitTreeView(layout, canvasWidth, canvasHeight, reservedBottom);
  if (fit.scale < TREE_FIT_READABLE) {
    return centerTreeOnNode(layout, nodeId, canvasWidth, canvasHeight, reservedBottom);
  }
  return fit;
}

/** Keeps the current card inside the visible canvas after panning or zooming. */
export function keepTreeNodeVisible(
  layout: TreeLayout,
  nodeId: string,
  canvasWidth: number,
  canvasHeight: number,
  view: TreeViewTransform,
  reservedBottom = 0,
): TreeViewTransform {
  const node = layout.byId.get(nodeId);
  if (node === undefined) return view;
  const margin = 12;
  const minX = margin;
  const maxX = Math.max(minX + 1, canvasWidth - margin);
  const minY = margin;
  const maxY = Math.max(minY + 1, canvasHeight - reservedBottom - margin);
  const screenWidth = node.width * view.scale;
  const screenHeight = node.height * view.scale;
  let { tx, ty } = view;
  const left = tx + node.x * view.scale;
  const right = left + screenWidth;
  if (screenWidth >= maxX - minX) {
    tx = (canvasWidth - screenWidth) / 2 - node.x * view.scale;
  } else if (left < minX) {
    tx += minX - left;
  } else if (right > maxX) {
    tx -= right - maxX;
  }
  const top = ty + node.y * view.scale;
  const bottom = top + screenHeight;
  if (screenHeight >= maxY - minY) {
    ty = minY + (maxY - minY - screenHeight) / 2 - node.y * view.scale;
  } else if (top < minY) {
    ty += minY - top;
  } else if (bottom > maxY) {
    ty -= bottom - maxY;
  }
  return { scale: view.scale, tx, ty };
}

/** How far a scroll box must move to show an item, keeping a small margin and never leaving it. */
export function scrollOffsetToShow(
  viewTop: number,
  viewBottom: number,
  itemTop: number,
  itemBottom: number,
  margin = 8,
): number {
  const height = viewBottom - viewTop;
  if (height <= 0) return 0;
  const inset = Math.max(0, Math.min(margin, height / 2));
  const top = viewTop + inset;
  const bottom = viewBottom - inset;
  if (itemBottom - itemTop >= bottom - top) {
    return itemTop < top || itemTop > bottom ? itemTop - top : 0;
  }
  if (itemTop < top) return itemTop - top;
  if (itemBottom > bottom) return itemBottom - bottom;
  return 0;
}

export function playbackTimeAt(startTime: number, elapsedMs: number, speed: number, totalMs: number): number {
  const rate = speed > 0 ? speed : 1;
  return Math.max(0, Math.min(totalMs, startTime + elapsedMs * rate));
}

export function stepEventIndex(index: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, index + delta));
}

export function stepRunIndex(index: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return ((index + delta) % count + count) % count;
}

export function playDelayMs(gapMs: number, speed: number): number {
  const rate = speed > 0 ? speed : 1;
  const base = Math.min(1400, Math.max(220, gapMs));
  return base / rate;
}

export type NodeVisualStatus = "quiet" | "upcoming" | "active" | "finished" | "idle";

export interface NodeViewState {
  readonly id: string;
  readonly status: NodeVisualStatus;
  readonly onPath: boolean;
  readonly oldPage: boolean;
  readonly liveText: string;
}

function isSuccessStatus(status: string): boolean {
  return status === "picked" || status === "ok" || status === "yes" || status === "done";
}

/** Works out what each piece of the flow shows at the selected event, including "Not yet". */
export function nodeViewStates(
  run: Recording,
  selectedIndex: number,
): ReadonlyMap<string, NodeViewState> {
  const entries = flowNodes(run.flow);
  const states = new Map<string, NodeViewState>();
  const eventsByNode = new Set(run.events.map((event) => event.node));
  if (run.events.length === 0) {
    for (const entry of entries) {
      states.set(entry.node.id, {
        id: entry.node.id,
        status: "quiet",
        onPath: false,
        oldPage: false,
        liveText: "Not in this run",
      });
    }
    return states;
  }
  const index = Math.max(0, Math.min(run.events.length - 1, selectedIndex));
  const selected = run.events[index];
  if (selected === undefined) return states;
  const rounds = buildRounds(run);
  const round = roundOf(rounds, selected.round);
  const roundEvents = round?.events ?? [{ event: selected, index }];
  const pathIds = new Set(flowPath(run.flow, selected.node).map((node) => node.id));
  const roundByNode = new Map<string, RoundEvent[]>();
  for (const entry of roundEvents) {
    const list = roundByNode.get(entry.event.node);
    if (list === undefined) roundByNode.set(entry.event.node, [entry]);
    else list.push(entry);
  }
  const nodeById = new Map(entries.map((entry) => [entry.node.id, entry.node] as const));
  const parentById = new Map(entries.map((entry) => [entry.node.id, entry.parent] as const));
  const childrenById = new Map(entries.map((entry) => [entry.node.id, entry.node.children?.map((child) => child.id) ?? []] as const));
  const roundEndedEarly = roundEvents.some(
    (entry) => entry.event.piece === "check_done" && entry.event.status === "yes" && entry.index <= index,
  );

  function earlierSiblingSucceeded(nodeId: string): boolean {
    const parentId = parentById.get(nodeId);
    if (parentId === undefined) return false;
    const parent = nodeById.get(parentId);
    if (parent?.piece !== "first_that_works") return false;
    const siblings = childrenById.get(parentId) ?? [];
    const position = siblings.indexOf(nodeId);
    if (position <= 0) return false;
    for (let siblingIndex = 0; siblingIndex < position; siblingIndex += 1) {
      const sibling = siblings[siblingIndex];
      if (sibling === undefined) continue;
      for (const entry of roundByNode.get(sibling) ?? []) {
        if (entry.index <= index && isSuccessStatus(entry.event.status)) return true;
      }
    }
    return false;
  }

  // Reverse preorder puts every child before its parent, so order pieces derive their state from children.
  for (let position = entries.length - 1; position >= 0; position -= 1) {
    const entry = entries[position];
    if (entry === undefined) continue;
    const node = entry.node;
    const children = node.children ?? [];
    const onPath = pathIds.has(node.id);
    if (children.length > 0 || pieceKind(node.piece) === "order") {
      const childStates = children
        .map((child) => states.get(child.id))
        .filter((state): state is NodeViewState => state !== undefined);
      const anyEvents = childStates.some((state) => state.status !== "quiet");
      if (!anyEvents) {
        states.set(node.id, {
          id: node.id,
          status: "quiet",
          onPath,
          oldPage: false,
          liveText: "Not in this run",
        });
        continue;
      }
      const oldPage = childStates.some((state) => state.oldPage);
      if (onPath) {
        states.set(node.id, {
          id: node.id,
          status: "idle",
          onPath: true,
          oldPage,
          liveText: `Round ${selected.round} of ${rounds.length}`,
        });
        continue;
      }
      const anyUpcoming = childStates.some((state) => state.status === "upcoming");
      const anyFinished = childStates.some((state) => state.status === "finished");
      const status: NodeVisualStatus = anyUpcoming ? "upcoming" : anyFinished ? "finished" : "idle";
      states.set(node.id, {
        id: node.id,
        status,
        onPath: false,
        oldPage,
        liveText: status === "upcoming" ? "Not yet" : status === "finished" ? "Done" : "",
      });
      continue;
    }
    if (!eventsByNode.has(node.id)) {
      states.set(node.id, {
        id: node.id,
        status: "quiet",
        onPath,
        oldPage: false,
        liveText: "Not in this run",
      });
      continue;
    }
    const ownEvents = roundByNode.get(node.id) ?? [];
    const chosen = ownEvents.find((item) => item.index === index) ?? ownEvents[0];
    if (chosen === undefined) {
      const notNeeded = roundEndedEarly || earlierSiblingSucceeded(node.id);
      states.set(node.id, {
        id: node.id,
        status: "upcoming",
        onPath,
        oldPage: false,
        liveText: notNeeded ? "Not needed" : "Not yet",
      });
      continue;
    }
    const oldPage = eventIsOldPage(chosen.event);
    if (chosen.index > index) {
      states.set(node.id, {
        id: node.id,
        status: "upcoming",
        onPath,
        oldPage: false,
        liveText: "Not yet",
      });
      continue;
    }
    states.set(node.id, {
      id: node.id,
      status: chosen.index === index ? "active" : "finished",
      onPath,
      oldPage,
      liveText: formatEventLiveValue(chosen.event),
    });
  }
  return states;
}

export function findEventForNode(run: Recording, nodeId: string, fromIndex: number): number | undefined {
  const node = findNode(run.flow, nodeId);
  if (node === undefined) return undefined;
  const leaves: string[] = [];
  function collect(current: FlowNode): void {
    const children = current.children ?? [];
    if (children.length === 0) {
      leaves.push(current.id);
      return;
    }
    for (const child of children) collect(child);
  }
  collect(node);
  if (leaves.length === 0) leaves.push(node.id);
  if (run.events.length === 0) return undefined;
  const from = run.events[Math.max(0, Math.min(run.events.length - 1, fromIndex))];
  if (from === undefined) return undefined;
  const fromRound = from.round;
  const rounds = [...new Set(run.events.map((event) => event.round))].sort(
    (a, b) => Math.abs(a - fromRound) - Math.abs(b - fromRound) || a - b,
  );
  for (const round of rounds) {
    for (const leaf of leaves) {
      const found = run.events.findIndex((event) => event.round === round && event.node === leaf);
      if (found !== -1) return found;
    }
  }
  return undefined;
}

export function jumpToNode(run: Recording, nodeId: string, fromIndex: number): number | undefined {
  if (nodeId === run.flow.root.id && run.events.length > 0) return 0;
  return findEventForNode(run, nodeId, fromIndex);
}

export interface DetailFact {
  readonly label: string;
  readonly value: string;
  readonly warn: boolean;
}

export interface DetailChoice {
  readonly number: number;
  readonly text: string;
  readonly raw: string;
  readonly x: number | undefined;
  readonly y: number | undefined;
  readonly picked: boolean;
  readonly tapped: boolean;
}

export interface DetailLeftOut {
  readonly text: string;
  readonly raw: string;
  readonly reason: string;
}

export interface DetailProbability {
  readonly number: number;
  readonly probability: number;
  readonly percent: string;
  readonly text: string;
  readonly raw: string;
  readonly chosen: boolean;
}

export interface PhoneMarker {
  readonly xPercent: number;
  readonly yPercent: number;
  readonly label: string;
  readonly variant: "choice" | "pick" | "act";
  readonly highlighted: boolean;
  readonly number: number | undefined;
}

export interface EventDetails {
  readonly piece: string;
  readonly facts: readonly DetailFact[];
  readonly lead: string | undefined;
  readonly note: string | undefined;
  readonly texts: readonly string[];
  readonly choices: readonly DetailChoice[];
  readonly leftOut: readonly DetailLeftOut[];
  readonly decision:
    | {
        readonly model: string;
        readonly needs: number;
        readonly needsPercent: string;
        readonly chosenNumber: number | undefined;
        readonly top: readonly DetailProbability[];
        readonly summary: string;
        readonly unsure: boolean;
      }
    | undefined;
  readonly picked: DetailChoice | undefined;
  readonly action: { readonly clean: string; readonly raw: string; readonly kind: string; readonly point: { readonly x: number; readonly y: number } | undefined } | undefined;
  readonly verdict: { readonly met: boolean; readonly text: string; readonly status: string } | undefined;
  readonly goal: { readonly text: string; readonly checked: boolean | undefined } | undefined;
  readonly markers: readonly PhoneMarker[];
}

function roundListChoices(run: Recording, round: RoundInfo | undefined): DetailChoice[] {
  if (round === undefined) return [];
  for (const entry of round.events) {
    if (entry.event.piece !== "list_choices") continue;
    return entry.event.data.choices.map((choice) => ({
      number: choice.number,
      raw: choice.text,
      text: cleanActionText(choice.text),
      x: choice.x,
      y: choice.y,
      picked: false,
      tapped: false,
    }));
  }
  return [];
}

function fact(label: string, value: string, warn = false): DetailFact {
  return { label, value, warn };
}

function choiceFor(choices: readonly DetailChoice[], number: number | undefined): DetailChoice | undefined {
  if (number === undefined) return undefined;
  return choices.find((choice) => choice.number === number);
}

export function phoneMarkers(run: Recording, selectedIndex: number): PhoneMarker[] {
  const event = run.events[selectedIndex];
  if (event === undefined) return [];
  const rounds = buildRounds(run);
  const round = roundOf(rounds, event.round);
  const choices = roundListChoices(run, round);
  const width = run.device.width > 0 ? run.device.width : 1080;
  const height = run.device.height > 0 ? run.device.height : 2400;
  const pickedNumber =
    event.piece === "decision_model" || event.piece === "chat_model" ? event.data.number : undefined;
  const actPoint =
    event.piece === "act" && event.data.x !== undefined && event.data.y !== undefined
      ? { x: event.data.x, y: event.data.y, kind: event.data.kind }
      : undefined;
  const markers: PhoneMarker[] = [];
  for (const choice of choices) {
    if (choice.x === undefined || choice.y === undefined) continue;
    const picked = pickedNumber === choice.number;
    const tapped = actPoint !== undefined && actPoint.x === choice.x && actPoint.y === choice.y;
    markers.push({
      xPercent: (choice.x / width) * 100,
      yPercent: (choice.y / height) * 100,
      label: String(choice.number),
      variant: picked ? "pick" : "choice",
      highlighted: picked || tapped,
      number: choice.number,
    });
  }
  if (actPoint !== undefined) {
    markers.push({
      xPercent: (actPoint.x / width) * 100,
      yPercent: (actPoint.y / height) * 100,
      label: actPoint.kind,
      variant: "act",
      highlighted: true,
      number: undefined,
    });
  }
  return markers;
}

function decisionSummary(
  model: string,
  status: string,
  number: number | undefined,
  probability: number | undefined,
  needs: number,
  carefulModel: string | undefined,
): string {
  const needsPercent = formatPercent(needs);
  const pct = probability === undefined ? undefined : formatPercent(probability);
  if (status === "unsure") {
    if (number !== undefined && pct !== undefined) {
      return `${model} chose ${number} at ${pct}, below the ${needsPercent} it needs to pick alone. It was unsure${
        carefulModel === undefined ? "." : `, so ${carefulModel} was asked.`
      }`;
    }
    return `${model} was unsure.`;
  }
  if (number !== undefined && pct !== undefined) {
    return `${model} chose ${number} at ${pct}, at or above the ${needsPercent} it needs to pick alone. It picked this choice${
      carefulModel === undefined ? ", so the next model was not asked." : "."
    }`;
  }
  return `${model} picked choice ${number ?? "?"}.`;
}

export function describeEvent(run: Recording, selectedIndex: number): EventDetails {
  const event = run.events[selectedIndex];
  const markers = phoneMarkers(run, selectedIndex);
  if (event === undefined) {
    return {
      piece: "none",
      facts: [],
      lead: undefined,
      note: undefined,
      texts: [],
      choices: [],
      leftOut: [],
      decision: undefined,
      picked: undefined,
      action: undefined,
      verdict: undefined,
      goal: undefined,
      markers: [],
    };
  }
  const rounds = buildRounds(run);
  const round = roundOf(rounds, event.round);
  const choices = roundListChoices(run, round);
  const baseFacts = [fact("Took", formatDuration(event.took_ms)), fact("Starts", formatDuration(event.at_ms))];
  const empty: EventDetails = {
    piece: event.piece,
    facts: baseFacts,
    lead: undefined,
    note: undefined,
    texts: [],
    choices: [],
    leftOut: [],
    decision: undefined,
    picked: undefined,
    action: undefined,
    verdict: undefined,
    goal: undefined,
    markers,
  };

  switch (event.piece) {
    case "read_screen": {
      const data = event.data;
      return {
        ...empty,
        facts: [
          fact("Reads", `${data.reads} ${plural(data.reads, "read")}`),
          fact("Page", data.changed ? "Got the new page" : "Got the old page", !data.changed),
          fact("Took", formatDuration(event.took_ms)),
          fact("Starts", formatDuration(event.at_ms)),
        ],
        texts: data.texts,
      };
    }
    case "check_done": {
      const doneWhen: DoneWhen = event.data.done_when ?? run.task.done_when ?? { text: run.task.goal };
      const met = event.status === "yes";
      return {
        ...empty,
        facts: baseFacts,
        lead: `Code checked the screen: ${doneWhenNeed(doneWhen)}.`,
        note: "No model decides this. The goal check is code.",
        verdict: { met, text: met ? "Goal met" : "Not met yet", status: capitalize(event.status) },
        goal: { text: doneWhen.text, checked: doneWhen.checked },
      };
    }
    case "list_choices": {
      const data = event.data;
      return {
        ...empty,
        facts: baseFacts,
        lead: `${data.choices.length} ${plural(data.choices.length, "choice")}, ${data.left_out.length} left out.`,
        note: data.choices.some((choice) => choice.x !== undefined && choice.y !== undefined)
          ? "Hover or tap a choice to mark its point on the screen."
          : undefined,
        choices,
        leftOut: data.left_out.map((item) => ({
          raw: item.text,
          text: cleanActionText(item.text),
          reason: whyText(item.why),
        })),
      };
    }
    case "decision_model": {
      const data = event.data;
      const needs = data.needs ?? 0.5;
      const top = data.top.map((item) => {
        const choice = choices.find((entry) => entry.number === item.number);
        return {
          number: item.number,
          probability: item.probability,
          percent: formatPercent(item.probability),
          text: choice?.text ?? `Choice ${item.number}`,
          raw: choice?.raw ?? `Choice ${item.number}`,
          chosen: item.number === data.number,
        };
      });
      const chosen = top.find((entry) => entry.chosen);
      const careful = round?.events.find((entry) => entry.event.piece === "chat_model");
      const carefulModel = careful?.event.piece === "chat_model" ? careful.event.data.model : undefined;
      const summary = decisionSummary(
        data.model,
        event.status,
        data.number,
        chosen?.probability,
        needs,
        carefulModel,
      );
      return {
        ...empty,
        facts: [
          fact("Model", data.model),
          fact("Needs", `${formatPercent(needs)} or more`),
          fact("Took", formatDuration(event.took_ms)),
          fact("Answer", data.number === undefined ? "None" : `#${data.number}`),
        ],
        decision: {
          model: data.model,
          needs,
          needsPercent: formatPercent(needs),
          chosenNumber: data.number,
          top,
          summary,
          unsure: event.status === "unsure",
        },
      };
    }
    case "chat_model": {
      const data = event.data;
      const choice = choiceFor(choices, data.number);
      const picked: DetailChoice | undefined =
        choice ??
        (data.number === undefined
          ? undefined
          : {
              number: data.number,
              text: `Choice ${data.number}`,
              raw: `Choice ${data.number}`,
              x: undefined,
              y: undefined,
              picked: true,
              tapped: false,
            });
      const fast = round?.events.find((entry) => entry.event.piece === "decision_model");
      const askedBecause =
        fast?.event.piece === "decision_model" && fast.event.status === "unsure"
          ? `Asked because ${fast.event.data.model} was not sure.`
          : undefined;
      return {
        ...empty,
        facts: [
          fact("Model", data.model),
          fact("Chose", data.number === undefined ? "None" : `#${data.number}`),
          fact("Took", formatDuration(event.took_ms)),
          fact("Starts", formatDuration(event.at_ms)),
        ],
        lead: askedBecause,
        note: "This run has no probability for this model.",
        picked: picked === undefined ? undefined : { ...picked, picked: true },
      };
    }
    case "act": {
      const data = event.data;
      const point =
        data.x !== undefined && data.y !== undefined ? { x: data.x, y: data.y } : undefined;
      return {
        ...empty,
        facts: [
          fact("Kind", data.kind),
          fact("Took", formatDuration(event.took_ms)),
          fact("Starts", formatDuration(event.at_ms)),
          ...(point === undefined ? [] : [fact("Point", `${point.x}, ${point.y}`)]),
        ],
        action: { clean: cleanActionText(data.text), raw: data.text, kind: data.kind, point },
        note:
          point === undefined
            ? "This action has no point on the screen."
            : `The point is marked on the phone in device pixels, on a ${run.device.width}×${run.device.height} screen.`,
      };
    }
    default:
      return {
        ...empty,
        facts: baseFacts,
        lead: capitalize(event.status.replaceAll("_", " ")),
      };
  }
}

export interface StoryModelBlock {
  readonly id: string;
  readonly eventIndex: number;
  readonly piece: "decision_model" | "chat_model";
  readonly model: string;
  readonly statusText: string;
  readonly summary: string;
  readonly top: readonly DetailProbability[];
  readonly needs: number | undefined;
  readonly needsPercent: string | undefined;
  readonly chosenNumber: number | undefined;
  readonly later: boolean;
  readonly active: boolean;
  readonly note: string | undefined;
}

export interface StoryGoalCheck {
  readonly met: boolean;
  readonly text: string;
  readonly checked: boolean | undefined;
  readonly status: string;
}

export interface StoryAction {
  readonly text: string;
  readonly raw: string;
  readonly kind: string;
  readonly point: { readonly x: number; readonly y: number } | undefined;
  readonly wasted: boolean;
}

export interface StorySection {
  readonly id: "seen" | "choices" | "models" | "done" | "changed";
  readonly title: string;
  readonly current: boolean;
  readonly later: boolean;
  readonly stale: boolean;
  readonly lines: readonly string[];
  readonly texts: readonly string[];
  readonly readMeta: string | undefined;
  readonly goalCheck: StoryGoalCheck | undefined;
  readonly choices: readonly DetailChoice[];
  readonly leftOut: readonly DetailLeftOut[];
  readonly models: readonly StoryModelBlock[];
  readonly action: StoryAction | undefined;
}

export interface RoundStory {
  readonly round: number;
  readonly totalRounds: number;
  readonly stale: boolean;
  readonly staleText: string;
  readonly sections: readonly StorySection[];
}

/** The five sections of the timeline decision panel, built for any flow from its own pieces. */
export function describeRoundStory(
  run: Recording,
  roundNumber: number,
  selectedIndex: number,
): RoundStory | undefined {
  const rounds = buildRounds(run);
  const round = rounds.find((item) => item.round === roundNumber);
  if (round === undefined) return undefined;
  const selectedEvent = run.events[selectedIndex];
  const selectedPiece = selectedEvent?.piece;
  const isLater = (index: number | undefined): boolean => index !== undefined && index > selectedIndex;
  const roundEndIndex = round.events[round.events.length - 1]?.index ?? selectedIndex;

  const readEntry = round.read;
  const readData = readEntry?.event.piece === "read_screen" ? readEntry.event : undefined;
  const doneEntry = round.events.find((entry) => entry.event.piece === "check_done");
  const listEntry = round.events.find((entry) => entry.event.piece === "list_choices");
  const modelEntries = round.events.filter(
    (entry) => entry.event.piece === "decision_model" || entry.event.piece === "chat_model",
  );
  const actEntry = round.events.find((entry) => entry.event.piece === "act");
  const choices = listEntry?.event.piece === "list_choices"
    ? listEntry.event.data.choices.map((choice) => ({
        number: choice.number,
        raw: choice.text,
        text: cleanActionText(choice.text),
        x: choice.x,
        y: choice.y,
        picked: false,
        tapped: false,
      }))
    : [];
  const pickedNumber =
    selectedEvent?.piece === "decision_model" || selectedEvent?.piece === "chat_model"
      ? selectedEvent.data.number
      : undefined;
  const actPoint =
    selectedEvent?.piece === "act" && selectedEvent.data.x !== undefined && selectedEvent.data.y !== undefined
      ? { x: selectedEvent.data.x, y: selectedEvent.data.y }
      : undefined;
  const markedChoices = choices.map((choice) => {
    const picked = pickedNumber !== undefined && choice.number === pickedNumber;
    const tapped =
      actPoint !== undefined && choice.x === actPoint.x && choice.y === actPoint.y;
    return { ...choice, picked, tapped };
  });

  const seenLines: string[] = [];
  let readMeta: string | undefined;
  if (readData !== undefined) {
    const picturePart = readData.data.picture === undefined ? "" : `Picture ${readData.data.picture} · `;
    readMeta = `${picturePart}read ${readData.data.reads} ${plural(readData.data.reads, "time")} · ${
      readData.data.changed ? "Got the new page" : "Still saw the old page"
    }`;
    if (!readData.data.changed) {
      seenLines.push("Still saw the old page. The picture and the text below are from the old page.");
    }
  } else {
    seenLines.push("No read happened in this round.");
  }
  let goalCheck: StoryGoalCheck | undefined;
  if (doneEntry?.event.piece === "check_done") {
    const doneWhen: DoneWhen = doneEntry.event.data.done_when ?? run.task.done_when ?? { text: run.task.goal };
    const met = doneEntry.event.status === "yes";
    goalCheck = {
      met,
      text: doneWhen.text,
      checked: doneWhen.checked,
      status: doneEntry.event.status,
    };
  }

  const choicesLines: string[] = [];
  if (listEntry === undefined) {
    const doneYes = doneEntry?.event.piece === "check_done" && doneEntry.event.status === "yes";
    choicesLines.push(
      doneYes ? "The goal was met, so no choices were listed in this round." : "No choices were listed in this round.",
    );
  }

  const models: StoryModelBlock[] = [];
  for (const entry of modelEntries) {
    const event = entry.event;
    if (event.piece === "decision_model") {
      const data = event.data;
      const needs = data.needs ?? 0.5;
      const top = data.top.map((item) => {
        const choice = markedChoices.find((candidate) => candidate.number === item.number);
        return {
          number: item.number,
          probability: item.probability,
          percent: formatPercent(item.probability),
          text: choice?.text ?? `Choice ${item.number}`,
          raw: choice?.raw ?? `Choice ${item.number}`,
          chosen: item.number === data.number,
        };
      });
      const chosen = top.find((item) => item.chosen);
      const careful = modelEntries.find((candidate) => candidate.event.piece === "chat_model");
      const carefulModel = careful?.event.piece === "chat_model" ? careful.event.data.model : undefined;
      models.push({
        id: `${entry.index}-${event.node}`,
        eventIndex: entry.index,
        piece: "decision_model",
        model: data.model,
        statusText: eventStatus(event).text,
        summary: decisionSummary(data.model, event.status, data.number, chosen?.probability, needs, carefulModel),
        top,
        needs,
        needsPercent: formatPercent(needs),
        chosenNumber: data.number,
        later: entry.index > selectedIndex,
        active: entry.index === selectedIndex,
        note: undefined,
      });
      continue;
    }
    if (event.piece !== "chat_model") continue;
    const data = event.data;
    const choice = markedChoices.find((candidate) => candidate.number === data.number);
    const fast = modelEntries.find(
      (candidate) => candidate.event.piece === "decision_model" && candidate.index < entry.index,
    );
    const askedBecause =
      fast?.event.piece === "decision_model" && fast.event.status === "unsure"
        ? `Asked because ${fast.event.data.model} was unsure.`
        : undefined;
    const note = [askedBecause, "This run has no probability for this model."]
      .filter((item): item is string => item !== undefined)
      .join(" ");
    models.push({
      id: `${entry.index}-${event.node}`,
      eventIndex: entry.index,
      piece: "chat_model",
      model: data.model,
      statusText: eventStatus(event).text,
      summary:
        data.number === undefined
          ? "No choice was recorded."
          : `Picked ${data.number}: ${choice?.text ?? `choice ${data.number} is not in the list`}.`,
      top: [],
      needs: undefined,
      needsPercent: undefined,
      chosenNumber: data.number,
      later: entry.index > selectedIndex,
      active: entry.index === selectedIndex,
      note: note === "" ? undefined : note,
    });
  }

  const doneLines: string[] = [];
  let action: StoryAction | undefined;
  if (actEntry?.event.piece === "act") {
    const data = actEntry.event.data;
    const point = data.x !== undefined && data.y !== undefined ? { x: data.x, y: data.y } : undefined;
    action = {
      text: cleanActionText(data.text),
      raw: data.text,
      kind: data.kind,
      point,
      wasted: round.oldPage,
    };
  } else {
    const doneYes = doneEntry?.event.piece === "check_done" && doneEntry.event.status === "yes";
    doneLines.push(
      doneYes ? "Nothing was done. The goal was met in this round, so the run stopped." : "Nothing was done in this round.",
    );
  }

  const nextRound = rounds[rounds.indexOf(round) + 1];
  const changedLines: string[] = [];
  let changedStale = false;
  if (nextRound !== undefined) {
    const nextRead = nextRound.read;
    if (nextRead?.event.piece !== "read_screen") {
      changedLines.push(`Round ${nextRound.round} has no read.`);
    } else if (nextRead.event.data.changed === false) {
      changedStale = true;
      changedLines.push(
        `Round ${nextRound.round} read the screen again and still saw the old page. The new page had not opened yet.`,
      );
      changedLines.push(`Round ${nextRound.round}: ${OLD_PAGE_TEXT}`);
    } else {
      const n = nextRead.event.data.texts.length;
      changedLines.push(
        `Round ${nextRound.round} read the screen again and got the new page. It read ${n} text ${plural(n, "line")}.`,
      );
    }
  } else {
    const lastDoneYes = doneEntry?.event.piece === "check_done" && doneEntry.event.status === "yes";
    changedLines.push(
      lastDoneYes
        ? `The goal was met. The run stopped after ${run.result.steps} steps and ${formatDuration(run.result.took_ms)}.`
        : "This is the last round of the run.",
    );
  }

  const sections: StorySection[] = [
    {
      id: "seen",
      title: "What was seen",
      current: selectedPiece === "read_screen" || selectedPiece === "check_done",
      later: false,
      stale: round.oldPage,
      lines: seenLines,
      texts: readData?.data.texts ?? [],
      readMeta,
      goalCheck,
      choices: [],
      leftOut: [],
      models: [],
      action: undefined,
    },
    {
      id: "choices",
      title: "What could be done",
      current: selectedPiece === "list_choices",
      later: isLater(listEntry?.index),
      stale: round.oldPage,
      lines: choicesLines,
      texts: [],
      readMeta: undefined,
      goalCheck: undefined,
      choices: markedChoices,
      leftOut:
        listEntry?.event.piece === "list_choices"
          ? listEntry.event.data.left_out.map((item) => ({
              raw: item.text,
              text: cleanActionText(item.text),
              reason: whyText(item.why),
            }))
          : [],
      models: [],
      action: undefined,
    },
    {
      id: "models",
      title: "What each model said",
      current: selectedPiece === "decision_model" || selectedPiece === "chat_model",
      later: isLater(modelEntries[0]?.index),
      stale: false,
      lines: modelEntries.length === 0 ? ["No model was asked in this round."] : [],
      texts: [],
      readMeta: undefined,
      goalCheck: undefined,
      choices: [],
      leftOut: [],
      models,
      action: undefined,
    },
    {
      id: "done",
      title: "What was done",
      current: selectedPiece === "act",
      later: isLater(actEntry?.index),
      stale: false,
      lines: doneLines,
      texts: [],
      readMeta: undefined,
      goalCheck: undefined,
      choices: [],
      leftOut: [],
      models: [],
      action,
    },
    {
      id: "changed",
      title: "What changed",
      current: false,
      later: selectedIndex < roundEndIndex,
      stale: changedStale,
      lines: changedLines,
      texts: [],
      readMeta: undefined,
      goalCheck: undefined,
      choices: [],
      leftOut: [],
      models: [],
      action: undefined,
    },
  ];
  return {
    round: round.round,
    totalRounds: rounds.length,
    stale: round.oldPage,
    staleText: OLD_PAGE_TEXT,
    sections,
  };
}

export interface RunStats {
  readonly total: number;
  readonly steps: number;
  readonly rounds: number;
  readonly readMs: number;
  readonly modelMs: number;
  readonly actMs: number;
  readonly checksMs: number;
  readonly models: readonly { readonly model: string; readonly ms: number }[];
  readonly wasted: readonly { readonly round: number; readonly text: string; readonly eventIndex: number }[];
}

export function runStats(run: Recording): RunStats {
  const rounds = buildRounds(run);
  const oldPageRounds = new Set(rounds.filter((round) => round.oldPage).map((round) => round.round));
  let readMs = 0;
  let modelMs = 0;
  let actMs = 0;
  const modelTimes = new Map<string, number>();
  const wasted: { round: number; text: string; eventIndex: number }[] = [];
  run.events.forEach((event, index) => {
    if (event.piece === "read_screen") readMs += event.took_ms;
    else if (event.piece === "act") {
      actMs += event.took_ms;
      if (oldPageRounds.has(event.round)) wasted.push({ round: event.round, text: event.data.text, eventIndex: index });
    } else if (event.piece === "decision_model" || event.piece === "chat_model") {
      modelMs += event.took_ms;
      const name = event.data.model;
      modelTimes.set(name, (modelTimes.get(name) ?? 0) + event.took_ms);
    }
  });
  const total = run.result.took_ms;
  return {
    total,
    steps: run.result.steps,
    rounds: rounds.length,
    readMs,
    modelMs,
    actMs,
    checksMs: Math.max(0, total - readMs - modelMs - actMs),
    models: [...modelTimes.entries()].map(([model, ms]) => ({ model, ms })),
    wasted,
  };
}

export interface Difference {
  readonly round: number;
  readonly text: string;
  readonly extra: string | undefined;
}

function eventText(event: FlowEvent): string {
  if (event.piece === "act") return event.data.text;
  if (event.piece === "read_screen") return event.data.changed ? "new page" : "old page";
  return event.status;
}

function findLaterActDifference(
  a: Recording,
  b: Recording,
  eventsA: readonly RoundEvent[],
  eventsB: readonly RoundEvent[],
): { readonly text: string } | undefined {
  const actA = eventsA.find((entry) => entry.event.piece === "act");
  const actB = eventsB.find((entry) => entry.event.piece === "act");
  if (actA?.event.piece !== "act" || actB?.event.piece !== "act") return undefined;
  if (actA.event.data.text === actB.event.data.text) return undefined;
  return {
    text: `Later in round ${actA.event.round}, ${a.id} did “${cleanActionText(actA.event.data.text)}”, while ${
      b.id
    } did “${cleanActionText(actB.event.data.text)}”.`,
  };
}

function roundTitles(run: Recording, entries: readonly RoundEvent[]): string {
  return entries.map((entry) => eventNodeTitle(run, entry.event.node)).join(", ");
}

export function firstDifference(a: Recording, b: Recording): Difference | undefined {
  const roundsA = buildRounds(a);
  const roundsB = buildRounds(b);
  const mapA = new Map(roundsA.map((round) => [round.round, round] as const));
  const mapB = new Map(roundsB.map((round) => [round.round, round] as const));
  const numbers = [...new Set([...mapA.keys(), ...mapB.keys()])].sort((x, y) => x - y);
  for (const roundNumber of numbers) {
    const roundA = mapA.get(roundNumber);
    const roundB = mapB.get(roundNumber);
    if (roundA === undefined || roundB === undefined) {
      const only = roundA !== undefined ? a.id : b.id;
      return { round: roundNumber, text: `Round ${roundNumber}: only ${only} ran this round.`, extra: undefined };
    }
    const seqA = roundA.events.map((entry) => entry.event.node).join(",");
    const seqB = roundB.events.map((entry) => entry.event.node).join(",");
    if (seqA !== seqB) {
      return {
        round: roundNumber,
        text: `Round ${roundNumber}: the runs took different pieces. ${a.id} ran ${roundTitles(
          a,
          roundA.events,
        )}; ${b.id} ran ${roundTitles(b, roundB.events)}.`,
        extra: undefined,
      };
    }
    for (let index = 0; index < roundA.events.length; index += 1) {
      const entryA = roundA.events[index];
      const entryB = roundB.events[index];
      if (entryA === undefined || entryB === undefined) continue;
      if (entryA.event.piece !== entryB.event.piece) continue;
      const x = entryA.event;
      const y = entryB.event;
      if (x.piece === "read_screen" && y.piece === "read_screen" && x.data.changed !== y.data.changed) {
        return {
          round: roundNumber,
          text: `${a.id} ${x.data.changed ? "got the new page" : "got the old page"}, while ${b.id} ${
            y.data.changed ? "got the new page" : "got the old page"
          }.`,
          extra: findLaterActDifference(a, b, roundA.events, roundB.events)?.text,
        };
      }
      if (x.piece === "check_done" && y.piece === "check_done" && x.status !== y.status) {
        const text =
          x.status === "yes"
            ? `the goal was met in ${a.id}, but not yet in ${b.id}.`
            : y.status === "yes"
              ? `the goal was met in ${b.id}, but not yet in ${a.id}.`
              : `the goal check gave different answers in ${a.id} and ${b.id}.`;
        return { round: roundNumber, text, extra: findLaterActDifference(a, b, roundA.events, roundB.events)?.text };
      }
      if (x.piece === "list_choices" && y.piece === "list_choices") {
        const ax = x.data.choices.length;
        const ay = y.data.choices.length;
        const al = x.data.left_out.length;
        const bl = y.data.left_out.length;
        if (ax !== ay || al !== bl) {
          return {
            round: roundNumber,
            text: `${a.id} listed ${ax} choices with ${al} left out; ${b.id} listed ${ay} choices with ${bl} left out.`,
            extra: findLaterActDifference(a, b, roundA.events, roundB.events)?.text,
          };
        }
      }
      if (
        x.piece === "decision_model" &&
        y.piece === "decision_model" &&
        (x.status !== y.status || x.data.number !== y.data.number)
      ) {
        const status = (event: FlowEvent & { piece: "decision_model" }): string =>
          event.status === "picked" ? "sure" : "not sure";
        return {
          round: roundNumber,
          text: `${a.id}: ${x.data.model} was ${status(x)} and answered #${x.data.number ?? "?"}; ${b.id}: ${
            y.data.model
          } was ${status(y)} and answered #${y.data.number ?? "?"}.`,
          extra: findLaterActDifference(a, b, roundA.events, roundB.events)?.text,
        };
      }
      if (x.piece === "chat_model" && y.piece === "chat_model" && x.data.number !== y.data.number) {
        return {
          round: roundNumber,
          text: `${a.id} chose #${x.data.number ?? "?"}; ${b.id} chose #${y.data.number ?? "?"}.`,
          extra: findLaterActDifference(a, b, roundA.events, roundB.events)?.text,
        };
      }
      if (
        x.piece === "act" &&
        y.piece === "act" &&
        (x.data.text !== y.data.text || x.data.kind !== y.data.kind)
      ) {
        return {
          round: roundNumber,
          text: `${a.id} did “${cleanActionText(x.data.text)}”, while ${b.id} did “${cleanActionText(
            y.data.text,
          )}”.`,
          extra: undefined,
        };
      }
      if (x.status !== y.status && eventText(x) !== eventText(y)) {
        return {
          round: roundNumber,
          text: `${a.id} had ${eventStatusWord(x)}; ${b.id} had ${eventStatusWord(y)}.`,
          extra: undefined,
        };
      }
    }
  }
  const shared = Math.min(a.events.length, b.events.length);
  for (let index = 0; index < shared; index += 1) {
    const x = a.events[index];
    const y = b.events[index];
    if (x === undefined || y === undefined) continue;
    if (x.round !== y.round || x.node !== y.node) break;
    if (x.took_ms !== y.took_ms) {
      return {
        round: x.round,
        text: `Round ${x.round}, ${eventNodeTitle(a, x.node)}: took ${formatDuration(x.took_ms)} in ${a.id} and ${formatDuration(
          y.took_ms,
        )} in ${b.id}.`,
        extra: undefined,
      };
    }
  }
  return undefined;
}

export function timingNote(a: Recording, b: Recording): string | undefined {
  const roundA = buildRounds(a)[0];
  const roundB = buildRounds(b)[0];
  const readA = roundA?.read;
  const readB = roundB?.read;
  if (readA?.event.piece !== "read_screen" || readB?.event.piece !== "read_screen") return undefined;
  if (readA.event.took_ms === readB.event.took_ms) return undefined;
  const readsPhrase = (count: number): string => `${count} ${plural(count, "read")}`;
  return `Timing already differed in round ${roundA?.round ?? 1}: reading took ${formatDuration(
    readA.event.took_ms,
  )} in ${a.id} (${readsPhrase(readA.event.data.reads)}) and ${formatDuration(readB.event.took_ms)} in ${
    b.id
  } (${readsPhrase(readB.event.data.reads)}).`;
}

export interface CompareResult {
  readonly sameGoal: boolean;
  readonly a: RunStats;
  readonly b: RunStats;
  readonly difference: Difference | undefined;
  readonly timing: string | undefined;
}

export function compareRuns(a: Recording, b: Recording): CompareResult {
  const sameGoal = a.task.goal === b.task.goal;
  return {
    sameGoal,
    a: runStats(a),
    b: runStats(b),
    difference: sameGoal ? firstDifference(a, b) : undefined,
    timing: sameGoal ? timingNote(a, b) : undefined,
  };
}

export function defaultComparePair(runs: readonly Recording[]): [Recording, Recording] | undefined {
  const groups = new Map<string, Recording[]>();
  for (const run of runs) {
    const list = groups.get(run.task.goal);
    if (list === undefined) groups.set(run.task.goal, [run]);
    else list.push(run);
  }
  for (const list of groups.values()) {
    const first = list[0];
    const second = list[1];
    if (first !== undefined && second !== undefined) return [first, second];
  }
  return undefined;
}

export function defaultComparePairFromSummaries(
  runs: readonly FlowRunSummary[],
): [FlowRunSummary, FlowRunSummary] | undefined {
  const groups = new Map<string, FlowRunSummary[]>();
  for (const run of runs) {
    if (run.broken) continue;
    const list = groups.get(run.goal);
    if (list === undefined) groups.set(run.goal, [run]);
    else list.push(run);
  }
  for (const list of groups.values()) {
    const first = list[0];
    const second = list[1];
    if (first !== undefined && second !== undefined) return [first, second];
  }
  return undefined;
}

export function resolveComparePair(
  ids: readonly string[],
  runs: readonly Recording[],
): [Recording, Recording] | undefined {
  if (ids.length !== 2) return undefined;
  const a = runs.find((run) => run.id === ids[0]);
  const b = runs.find((run) => run.id === ids[1]);
  if (a === undefined || b === undefined || a.id === b.id) return undefined;
  if (a.task.goal !== b.task.goal) return undefined;
  return [a, b];
}
