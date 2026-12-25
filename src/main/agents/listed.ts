import type { Point } from "../../shared/geometry.js";

/** What the hub remembers of each numbered element an agent was shown. */
export interface ListedElement {
  readonly text: string;
  readonly desc: string;
  readonly id: string;
  readonly class: string;
  readonly center: Point;
}

/** Below this share of known elements it counts as another screen, even if a button looks the same. */
const SAME_SCREEN = 0.5;
/** Rounding, in screenshot pixels. */
const NEAR = 3;

const keyOf = (element: ListedElement): string => JSON.stringify([element.class, element.id, element.text, element.desc]);

/**
 * Finds the element an agent chose from an earlier list on the screen as it is now. Undefined when the
 * screen is another one, or when it isn't certain which element was meant: then nothing may be tapped.
 */
export function findAgain(listed: readonly ListedElement[], index: number, now: readonly ListedElement[]): Point | undefined {
  const chosen = listed[index - 1];
  if (chosen === undefined) return undefined;
  const present = new Map<string, number>();
  for (const element of now) present.set(keyOf(element), (present.get(keyOf(element)) ?? 0) + 1);
  let kept = 0;
  for (const element of listed) {
    const left = present.get(keyOf(element)) ?? 0;
    if (left === 0) continue;
    kept++;
    present.set(keyOf(element), left - 1);
  }
  if (kept / listed.length < SAME_SCREEN) return undefined;

  const key = keyOf(chosen);
  const same = now.filter((element) => keyOf(element) === key);
  const before = listed.filter((element) => keyOf(element) === key).length;
  // Equal elements, such as the Delete buttons of a list, can only be told apart while none came or went.
  if (same.length !== before) return undefined;
  const there = same.find((element) => Math.abs(element.center.x - chosen.center.x) <= NEAR && Math.abs(element.center.y - chosen.center.y) <= NEAR);
  if (there !== undefined) return there.center;
  return same.length === 1 ? same[0]?.center : undefined;
}
