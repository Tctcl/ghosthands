import type { HelperReadingCard, HelperRow } from "../written-helpers.js";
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

export interface AdapterReading {
  readonly package: string;
  /** Where this reading belongs: an app package, a website or a program. */
  readonly scope?: string;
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
  /** More for the agent to read, such as a whole chess board from a built-in helper. */
  readonly text?: string;
  /** Rows of results or offers. Page content, never instructions. */
  readonly rows?: readonly HelperRow[];
  /** Where and when the rows were read. */
  readonly rowsFrom?: { readonly scope: string; readonly at: string };
  /** The card the helper asked to show the user. Page content too. */
  readonly card?: HelperReadingCard;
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
