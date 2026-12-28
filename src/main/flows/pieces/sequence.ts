import type { FlowNode } from "../../../shared/flows/format.js";
import type { PieceContext, PieceOutcome } from "../types.js";

export interface SequenceOptions {
  /** Runs before each child, and can stop the sequence with an ended outcome. */
  readonly beforeChild?: (child: FlowNode) => PieceOutcome | undefined;
}

/**
 * Runs children from top to bottom, stopping on a failure or an ended run.
 * An invalid answer counts once and tries the same child again, at most twice in a run.
 */
export async function runChildrenInOrder(
  context: PieceContext,
  children: readonly FlowNode[],
  options: SequenceOptions = {},
): Promise<PieceOutcome> {
  let index = 0;
  while (index < children.length) {
    const child = children[index];
    if (child === undefined) {
      index += 1;
      continue;
    }
    const stop = options.beforeChild?.(child);
    if (stop !== undefined) return stop;
    const outcome = await context.runNode(child);
    if (outcome.kind === "ended") return outcome;
    if (outcome.kind === "worked") {
      index += 1;
      continue;
    }
    if (outcome.error !== undefined) return outcome;
    if (outcome.invalid === true) {
      context.state.invalid += 1;
      if (context.state.invalid >= 2) return outcome;
      continue;
    }
    return outcome;
  }
  return { kind: "worked" };
}
