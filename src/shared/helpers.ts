/** A square of a small board and what stands on it, or an arrow between two. Squares are 0 to 63 from the top left. */
export interface HelperArrow {
  readonly from: number;
  readonly to: number;
  /** move: what is being checked. reply: the answer it is afraid of. last: what was played last. */
  readonly kind: "move" | "reply" | "last";
}

export type HelperStatus = "checking" | "playing" | "waiting" | "ready" | "unsure" | "stopped" | "done";

/** The parts that work in the background while the agent waits or thinks. All of them run on this PC, without an AI model. */
export const HELPER_WORKERS = {
  screen: { label: "Screen reader", about: "Gets the text on the screen" },
  pictures: { label: "Picture reader", about: "Cuts small pictures out of the live video" },
  rules: { label: "Move checker", about: "Looks ahead for lost pieces" },
  code: { label: "Helper code", about: "Runs locked away" },
  hands: { label: "Hands", about: "Taps with the agent's permission" },
} as const;
export type HelperWorkerName = keyof typeof HELPER_WORKERS;

/** Measured, never estimated, except for the tokens. */
export interface HelperWork {
  readonly workers: readonly { readonly name: HelperWorkerName; readonly runs: number; readonly busy: boolean; readonly lastMs: number; readonly averageMs: number }[];
  /** The latest jobs, oldest first. */
  readonly jobs: readonly { readonly worker: HelperWorkerName; readonly ms: number }[];
  /** Reads, waits and moves the agent asked for, and how long one took. */
  readonly steps: number;
  readonly stepMs: number;
  /** Compared with one screenshot per step. */
  readonly savedTokens: number;
  readonly memoryMb?: number;
}

/**
 * What one helper is doing right now. Everything in it is the helper's own data: the app draws it and
 * adds nothing, so a card never looks busier than the helper is.
 */
export interface HelperCard {
  readonly id: string;
  readonly title: string;
  readonly app: string;
  readonly agentName: string;
  readonly slot: number;
  readonly serial: string;
  readonly deviceName: string;
  readonly status: HelperStatus;
  /** One sentence about the status. */
  readonly message: string;
  readonly board?: {
    /** 64 letters from a8 to h1, upper case for white, "." for empty. */
    readonly pieces: string;
    /** Seen from black's side, like on the phone. */
    readonly turned: boolean;
    readonly arrows: readonly HelperArrow[];
  };
  /** Rows of short texts, such as a puzzle. */
  readonly grid?: readonly (readonly string[])[];
  /** Who wrote it, for helpers that aren't built in. */
  readonly madeBy?: string;
  readonly facts: readonly { readonly name: string; readonly value: string }[];
  readonly warning?: string;
  readonly work?: HelperWork;
  /** Warnings before this one, newest first. */
  readonly caught: readonly string[];
}
