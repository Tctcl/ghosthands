/** A square of a small board and what stands on it, or an arrow between two. Squares are 0 to 63 from the top left. */
export interface HelperArrow {
  readonly from: number;
  readonly to: number;
  /** move: what is being checked. reply: the answer it is afraid of. last: what was played last. */
  readonly kind: "move" | "reply" | "last";
}

export type HelperStatus = "checking" | "playing" | "waiting" | "ready" | "unsure" | "stopped" | "done";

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
  /** Warnings before this one, newest first. */
  readonly caught: readonly string[];
}
