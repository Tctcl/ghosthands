import type { PieceOutcome, PieceRunner } from "../types.js";

/** Runs children from top to bottom until one works or ends the run. */
export const runFirstThatWorks: PieceRunner = async (context) => {
  const children = context.node.children ?? [];
  let lastFailure: Extract<PieceOutcome, { kind: "failed" }> | undefined;
  for (const child of children) {
    const outcome = await context.runNode(child);
    if (outcome.kind === "ended") return { outcome, event: null };
    if (outcome.kind === "worked") return { outcome, event: null };
    lastFailure = outcome;
  }
  if (lastFailure === undefined) return { outcome: { kind: "failed" }, event: null };
  return {
    outcome: {
      kind: "failed",
      ...(lastFailure.invalid === true ? { invalid: true } : {}),
      ...(lastFailure.error === undefined ? {} : { error: lastFailure.error }),
      ...(lastFailure.rawAnswer === undefined ? {} : { rawAnswer: lastFailure.rawAnswer }),
    },
    event: null,
  };
};
