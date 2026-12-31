import { doneHolds } from "../../adapters/ways.js";
import type { PieceRunner } from "../types.js";
import { errorMessage } from "./helpers.js";

/** Checks the goal against the screen. Done ends the run; otherwise the flow goes on. */
export const runCheckDone: PieceRunner = async (context) => {
  const nodes = context.state.nodes;
  const data = context.options.doneWhen === undefined ? {} : { done_when: context.options.doneWhen };
  if (nodes === undefined) {
    return {
      outcome: { kind: "failed", error: "The screen was not read." },
      event: { status: "error", data },
    };
  }
  let done = false;
  try {
    if (context.options.isDone !== undefined) done = context.options.isDone(nodes) === true;
    else if (context.options.doneWhen !== undefined) done = doneHolds(nodes, undefined, context.options.doneWhen);
  } catch (error) {
    return {
      outcome: { kind: "failed", error: errorMessage(error) },
      event: { status: "error", data },
    };
  }
  if (done) {
    return {
      outcome: { kind: "ended", state: "done" },
      event: { status: "yes", data },
    };
  }
  return {
    outcome: { kind: "worked" },
    event: { status: "no", data },
  };
};
