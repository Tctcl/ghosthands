import type { AdapterValue } from "./expression.js";
import type { Area } from "./schema.js";

/** What an agent can use in one app, without positions. */
export interface AdapterSummary {
  readonly package: string;
  readonly name: string;
  readonly madeBy?: string;
  readonly notes: string;
  readonly screens: readonly {
    readonly name: string;
    readonly stop: boolean;
    readonly values: readonly string[];
    /** Such as "play slot(card1|card2) place(left|right)". */
    readonly actions: readonly string[];
  }[];
  readonly rules: readonly string[];
  /** What was learned: set names with their labels. */
  readonly learned: Readonly<Record<string, readonly string[]>>;
}

/** How long a running rule's actions took, from the frame's arrival to its input being sent. */
export interface AdapterRuleTiming {
  /** How many actions were measured. */
  readonly count: number;
  /** The middle of all totals, in milliseconds. */
  readonly medianMs: number;
  /** The slowest total, in milliseconds. */
  readonly slowestMs: number;
  /** The middle of each part, in milliseconds. */
  readonly waitingMs: number;
  readonly readingMs: number;
  readonly decidingMs: number;
  readonly sendingMs: number;
}

/** One rule action that did happen or would have happened during the kept history. */
export interface AdapterReplayAction {
  readonly secondsAgo: number;
  readonly do: string;
  /** The rule's condition text. */
  readonly rule: string;
  readonly screen: string;
}

export interface AdapterReplayResult {
  /** The span of the kept history, in seconds. */
  readonly seconds: number;
  readonly looks: number;
  readonly would: readonly AdapterReplayAction[];
  readonly did: readonly AdapterReplayAction[];
}

export interface AdapterReading {
  readonly package: string;
  readonly screen: string | undefined;
  readonly stop: boolean;
  /** null means Ghosthands couldn't read it for certain. */
  readonly values: Readonly<Record<string, AdapterValue | null>>;
  /** Actions that work on this screen. */
  readonly actions: readonly string[];
  readonly changes: readonly {
    readonly secondsAgo: number;
    readonly name: string;
    readonly from: AdapterValue | null;
    readonly to: AdapterValue | null;
  }[];
  /** Timing of the rules running on this screen, in milliseconds. */
  readonly rules?: AdapterRuleTiming;
  /** More for the agent to read, such as a whole chess board from a built-in helper. */
  readonly text?: string;
}

/** One short line for read_state about the speed of the running rules. */
export function describeRuleTiming(timing: AdapterRuleTiming): string {
  if (timing.count === 0) return "Rules: no action yet.";
  return `Rules: median ${timing.medianMs} ms (wait ${timing.waitingMs}, read ${timing.readingMs}, decide ${timing.decidingMs}, send ${timing.sendingMs}), slowest ${timing.slowestMs} ms`;
}

export interface AdapterMoveResult {
  readonly do: string;
  readonly ok: boolean;
  /** Why it didn't happen, or that its expected result wasn't seen. */
  readonly problem?: string;
  /** What changed after it, such as "elixir 7 to 4". */
  readonly changed: readonly string[];
}

/** Boxes Ghosthands watches right now, drawn on the screen. */
export interface AdapterWatch {
  readonly serial: string;
  readonly display: string;
  readonly name: string;
  readonly boxes: readonly { readonly name: string; readonly area: Area }[];
}

/** Rules that act on their own until they are turned off. */
export interface RunningRules {
  readonly serial: string;
  readonly display: string;
  readonly agentName: string;
  readonly slot: number;
  readonly name: string;
  /** ISO time. */
  readonly until: string;
}

/** What agents learned about getting around in a normal app. */
export interface MapSummary {
  readonly package: string;
  readonly screens: number;
  readonly ways: number;
}

export type AdapterFileResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string; readonly cancelled?: boolean };
