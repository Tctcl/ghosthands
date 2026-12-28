import type { PieceRunner } from "../types.js";
import { shortMessage } from "./helpers.js";

/** Hands back to the agent with the reason of the last failure. */
export const runHandBack: PieceRunner = async (context) => {
  const failure = context.state.lastFailure;
  if (failure?.error !== undefined) {
    const data = { message: shortMessage(failure.error) };
    return {
      outcome: { kind: "ended", state: "error", message: failure.error },
      event: { status: "error", data },
    };
  }
  if (failure?.invalid === true) {
    return {
      outcome: {
        kind: "ended",
        state: "invalid_answer",
        ...(failure.rawAnswer === undefined ? {} : { answer: failure.rawAnswer }),
      },
      event: { status: "invalid_answer", data: {} },
    };
  }
  return {
    outcome: { kind: "ended", state: "stuck" },
    event: { status: "stuck", data: {} },
  };
};
