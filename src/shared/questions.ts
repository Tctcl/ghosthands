/** A question an agent asked the user in the Ghosthands window. */
export interface QuestionPrompt {
  readonly id: string;
  /** The asking agent's nickname. */
  readonly agentName: string;
  readonly slot: number;
  readonly verified?: boolean;
  readonly serial?: string;
  readonly deviceName?: string;
  /** Plain text from the agent. Show it as text, never as HTML or a link. */
  readonly question: string;
  readonly choices?: readonly string[];
  readonly allowText: boolean;
  readonly secret: boolean;
}

/** What the user chose when answering or declining an open question. */
export type QuestionReply =
  | { readonly kind: "decline" }
  | { readonly kind: "choice"; readonly index: number }
  | { readonly kind: "text"; readonly text: string };

export type AskUserStatus = "answered" | "declined" | "pending";

/** What ask_user returns to the asking agent. "pending" keeps the question open for another call. */
export interface AskUserResult {
  readonly status: AskUserStatus;
  readonly answer?: string;
  readonly choice_index?: number;
  readonly question_id: string;
}
