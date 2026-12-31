import type { PieceRunner } from "../types.js";
import { runChildrenInOrder } from "./sequence.js";

/** Runs each child in order and stops at the first that fails or ends the run. */
export const runAllInOrder: PieceRunner = async (context) => ({
  outcome: await runChildrenInOrder(context, context.node.children ?? []),
  event: null,
});
