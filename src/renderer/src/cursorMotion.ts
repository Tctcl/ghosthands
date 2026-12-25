export interface Spot {
  readonly x: number;
  readonly y: number;
}

export interface CursorMove {
  readonly frames: readonly { readonly at: Spot; readonly offset: number; readonly easing: string }[];
  readonly durationMs: number;
}

/** Starts and stops softly, and arrives while its ripple still shows. */
const GLIDE = "cubic-bezier(0.4, 0, 0.2, 1)";
const LEAD_MS = 120;

/**
 * How a cursor gets from where it is now to its next spot. A tap glides over in a quarter of a
 * second at most. A swipe first glides to where the finger goes down, then follows the finger.
 */
export function planMove(now: Spot, to: Spot, swipe?: { readonly from: Spot; readonly durationMs: number }): CursorMove | undefined {
  if (swipe !== undefined) {
    const durationMs = Math.max(swipe.durationMs, 60);
    const lead = Math.min(0.35, LEAD_MS / durationMs);
    return {
      durationMs,
      frames: [
        { at: now, offset: 0, easing: GLIDE },
        { at: swipe.from, offset: lead, easing: "linear" },
        { at: to, offset: 1, easing: "linear" },
      ],
    };
  }
  const distance = Math.hypot(to.x - now.x, to.y - now.y);
  if (distance < 1) return undefined;
  return {
    durationMs: Math.round(Math.min(260, 110 + distance * 0.4)),
    frames: [
      { at: now, offset: 0, easing: GLIDE },
      { at: to, offset: 1, easing: "linear" },
    ],
  };
}

/** Reads a computed `translate`, which is where a moving element is right now. */
export function parseTranslate(value: string): Spot | undefined {
  const match = /^(-?[\d.]+)px(?: (-?[\d.]+)px)?/.exec(value);
  return match === null ? undefined : { x: Number(match[1]), y: Number(match[2] ?? 0) };
}
