import type { UiNode } from "../ui-tree.js";

/** How often a page is read while waiting. A fast read takes only milliseconds, so this keeps the wait short. */
export const PAGE_POLL_MS = 120;
/** A tap that changes nothing, such as a tap on a full list, ends here instead of waiting for the limit. */
export const PAGE_UNCHANGED_MS = 1200;
/**
 * The longest a page wait lets new reads start. The limit is checked between reads, and a read
 * that is already running is waited for, so a slow read can take the wait past this.
 */
export const PAGE_MAX_MS = 3000;
/** Node centres closer than this many pixels count as the same place, so small layout shifts are ignored. */
export const PAGE_POSITION_STEP = 16;
/** Text changes on up to this many nodes count as a ticking clock or progress, not as a new page. */
export const PAGE_MAX_TICKING_TEXT_NODES = 3;

const SYSTEM_UI_PACKAGE = "com.android.systemui";
const SYSTEM_BAR_ID = /(?:status|navigation)[_-]?bar/i;
const IGNORED_CLASS = /(?:ProgressBar|SeekBar|VideoView|SurfaceView|TextureView)/i;
const PROGRESS_ID = /progress/i;
const LOADING_TEXT = /^(?:loading|please wait|lädt|wird geladen)[.…\s]*$/i;
const CLOCK_TEXT = /^(?:\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?|\d+(?:[.,]\d+)?\s*(?:%|ms|s|sec|secs|seconds?|min|mins|minutes?|fps))$/i;
const TICKING_TEXT = /^(?:\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?|\d+(?:[.,]\d+)?\s*(?:%|ms|s|sec|secs|seconds?|min|mins|minutes?|fps)?)$/i;

export type PageWaitReason = "changed" | "unchanged" | "timeout";

export interface PageWaitLimits {
  readonly pollMs: number;
  readonly unchangedMs: number;
  readonly maxMs: number;
  readonly minMs?: number | undefined;
}

export interface PageWaitOptions {
  /** Reads the current page's elements. */
  readonly read: () => Promise<readonly UiNode[]> | readonly UiNode[];
  /** The page before the action, when known. */
  readonly before?: readonly UiNode[] | undefined;
  /** A change is not accepted before this many milliseconds have passed. */
  readonly minMs?: number | undefined;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly limits?: Partial<PageWaitLimits> | undefined;
  /** Throws the normal pause, lock or disconnected-device error when waiting must end. */
  readonly assertAvailable?: () => void | Promise<void> | undefined;
}

export interface PageWaitResult {
  readonly nodes: readonly UiNode[];
  readonly reads: number;
  readonly changed: boolean;
  readonly why: PageWaitReason;
}

interface PageView {
  readonly structureKey: string;
  readonly texts: readonly string[];
  readonly clickable: readonly boolean[];
  /** False when the page has nothing an agent could use yet, which means it is still loading. */
  readonly loading: boolean;
}

interface TextTracker {
  readonly volatile: Set<number>;
  readonly changedOnce: Set<number>;
  lastStructureKey: string | undefined;
  lastTexts: readonly string[] | undefined;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function roundPosition(value: number): number {
  return Math.round(value / PAGE_POSITION_STEP) * PAGE_POSITION_STEP;
}

function ignoredNode(node: UiNode): boolean {
  if (!node.visibleToUser) return true;
  if (node.packageName === SYSTEM_UI_PACKAGE) return true;
  if (SYSTEM_BAR_ID.test(node.resourceId)) return true;
  if (IGNORED_CLASS.test(node.className)) return true;
  if (PROGRESS_ID.test(node.resourceId)) return true;
  return false;
}

function viewOf(nodes: readonly UiNode[]): PageView {
  const structure: string[] = [];
  const texts: string[] = [];
  const clickable: boolean[] = [];
  let content = 0;
  let loadingOnly = false;
  for (const node of nodes) {
    if (ignoredNode(node)) continue;
    const centerX = roundPosition((node.bounds.left + node.bounds.right) / 2);
    const centerY = roundPosition((node.bounds.top + node.bounds.bottom) / 2);
    structure.push(
      JSON.stringify([
        node.packageName,
        node.className,
        node.resourceId,
        node.clickable,
        node.checked === undefined ? "?" : node.checked,
        centerX,
        centerY,
      ]),
    );
    texts.push(`${node.text}\u0000${node.description}`);
    clickable.push(node.clickable);
    const hasContent =
      node.text !== "" || node.description !== "" || node.clickable || node.scrollable || node.checked !== undefined;
    if (hasContent) content += 1;
    if (!node.clickable && LOADING_TEXT.test(node.text.trim())) loadingOnly = true;
  }
  return { structureKey: structure.join("\n"), texts, clickable, loading: content === 0 || (content === 1 && loadingOnly) };
}

function matchesClockText(text: string, pattern: RegExp): boolean {
  return text.split("\u0000").some((part) => {
    const value = part.trim();
    return value !== "" && pattern.test(value);
  });
}

function isTickingText(text: string): boolean {
  return matchesClockText(text, TICKING_TEXT);
}

function isObviousTickingText(text: string): boolean {
  return matchesClockText(text, CLOCK_TEXT);
}

/** Notes texts that keep changing on a few nodes, such as clock or progress labels. */
function noteTextChanges(view: PageView, tracker: TextTracker): void {
  if (tracker.lastStructureKey !== view.structureKey || tracker.lastTexts === undefined) {
    tracker.volatile.clear();
    tracker.changedOnce.clear();
    tracker.lastStructureKey = view.structureKey;
    tracker.lastTexts = view.texts;
    return;
  }
  for (let index = 0; index < view.texts.length; index++) {
    const before = tracker.lastTexts[index] ?? "";
    const now = view.texts[index] ?? "";
    if (before === now) continue;
    const canBeVolatile = tracker.volatile.size < PAGE_MAX_TICKING_TEXT_NODES || tracker.volatile.has(index);
    if (!canBeVolatile) continue;
    if (!view.clickable[index] && (isTickingText(before) || isTickingText(now))) {
      tracker.volatile.add(index);
    } else if (tracker.changedOnce.has(index)) {
      tracker.volatile.add(index);
    } else {
      tracker.changedOnce.add(index);
    }
  }
  tracker.lastTexts = view.texts;
}

function sameView(first: PageView, second: PageView, volatile: ReadonlySet<number>): boolean {
  if (first.structureKey !== second.structureKey) return false;
  for (let index = 0; index < first.texts.length; index++) {
    if (volatile.has(index)) continue;
    if (first.texts[index] !== second.texts[index]) return false;
  }
  return true;
}

/**
 * Reads the page right away, then about every 120 ms, until it has changed and holds still, has
 * stayed the same as before for 1200 ms over at least two reads, or the 3000 ms limit ends. The
 * limit is checked between reads: a read that is already running is waited for. If the limit is
 * reached with fewer than two reads and the newest page is still the page before (or there was no
 * before), one more read is made and returned so a slow read from before the change is not the
 * last word. Pure and injectable so tests need no device or real clock.
 */
export async function waitForPage(options: PageWaitOptions): Promise<PageWaitResult> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const pollMs = options.limits?.pollMs ?? PAGE_POLL_MS;
  const unchangedMs = options.limits?.unchangedMs ?? PAGE_UNCHANGED_MS;
  const maxMs = options.limits?.maxMs ?? PAGE_MAX_MS;
  const minMs = options.minMs ?? options.limits?.minMs ?? 0;
  const assertAvailable = options.assertAvailable;
  const startedAt = now();
  let reads = 0;

  const readOnce = async (): Promise<readonly UiNode[]> => {
    await assertAvailable?.();
    try {
      const nodes = await options.read();
      reads += 1;
      return nodes;
    } catch (error) {
      // Prefer the normal pause, lock or disconnected-device error when the read failed.
      await assertAvailable?.();
      throw error;
    }
  };

  const firstStartedAt = now();
  let latestNodes = await readOnce();
  let latestEndedAt = now();
  await assertAvailable?.();
  let latestView = viewOf(latestNodes);
  const firstView = latestView;
  let beforeView = options.before === undefined ? undefined : viewOf(options.before);
  const tracker: TextTracker = {
    volatile: new Set<number>(),
    changedOnce: new Set<number>(),
    lastStructureKey: latestView.structureKey,
    lastTexts: latestView.texts,
  };
  if (beforeView !== undefined && beforeView.structureKey === latestView.structureKey) {
    for (let index = 0; index < latestView.texts.length; index++) {
      if (tracker.volatile.size >= PAGE_MAX_TICKING_TEXT_NODES) break;
      if (beforeView.texts[index] === latestView.texts[index]) continue;
      if (latestView.clickable[index] === true) continue;
      const beforeText = beforeView.texts[index] ?? "";
      const nowText = latestView.texts[index] ?? "";
      if (isObviousTickingText(beforeText) || isObviousTickingText(nowText)) tracker.volatile.add(index);
    }
  }
  // An old remembered tree can be from before the user changed the screen. Take the first read as
  // the new before so the wait goes on until the page changes from there or unchangedMs is over.
  if (minMs > 0 && beforeView !== undefined && !sameView(beforeView, latestView, tracker.volatile)) {
    beforeView = latestView;
    tracker.volatile.clear();
    tracker.changedOnce.clear();
    tracker.lastStructureKey = latestView.structureKey;
    tracker.lastTexts = latestView.texts;
  }
  let previousView: PageView | undefined;
  let readStartedAt = firstStartedAt;

  const finishTimeout = async (): Promise<PageWaitResult> => {
    await assertAvailable?.();
    const sameAsBefore = beforeView === undefined || sameView(beforeView, latestView, tracker.volatile);
    if (reads < 2 && sameAsBefore) {
      previousView = latestView;
      readStartedAt = now();
      latestNodes = await readOnce();
      latestEndedAt = now();
      await assertAvailable?.();
      latestView = viewOf(latestNodes);
      noteTextChanges(latestView, tracker);
    }
    await assertAvailable?.();
    const changed =
      beforeView === undefined
        ? reads > 1 && !sameView(firstView, latestView, tracker.volatile)
        : !sameView(beforeView, latestView, tracker.volatile);
    return { nodes: latestNodes, reads, changed, why: "timeout" };
  };

  for (;;) {
    const at = now();
    if (!latestView.loading) {
      const sameAsBefore = beforeView !== undefined && sameView(beforeView, latestView, tracker.volatile);
      const heldStill = previousView !== undefined && sameView(previousView, latestView, tracker.volatile);
      if (beforeView === undefined) {
        if (heldStill && at - startedAt >= minMs) {
          await assertAvailable?.();
          return { nodes: latestNodes, reads, changed: true, why: "changed" };
        }
      } else if (sameAsBefore) {
        if (reads >= 2 && at - startedAt >= unchangedMs) {
          await assertAvailable?.();
          return { nodes: latestNodes, reads, changed: false, why: "unchanged" };
        }
      } else if (heldStill && at - startedAt >= minMs) {
        await assertAvailable?.();
        return { nodes: latestNodes, reads, changed: true, why: "changed" };
      }
    }

    const elapsed = at - startedAt;
    if (elapsed >= maxMs) return finishTimeout();

    const readDuration = Math.max(0, latestEndedAt - readStartedAt);
    const wait = Math.max(0, pollMs - readDuration);
    const remaining = maxMs - elapsed;
    const pause = Math.min(wait, remaining);
    if (pause > 0) {
      await sleep(pause);
      await assertAvailable?.();
    }
    if (now() - startedAt >= maxMs) return finishTimeout();

    previousView = latestView;
    readStartedAt = now();
    latestNodes = await readOnce();
    latestEndedAt = now();
    await assertAvailable?.();
    latestView = viewOf(latestNodes);
    noteTextChanges(latestView, tracker);
  }
}
