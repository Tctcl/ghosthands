import type { FlowNode } from "../../../shared/flows/format.js";
import { getPiece, repeatSettingsSchema } from "../../../shared/flows/pieces.js";
import { MAX_EVENT_ROUND } from "../../../shared/flows/recording.js";
import type { PieceOutcome, PieceRunner } from "../types.js";
import { runChildrenInOrder } from "./sequence.js";

function hasCheckDone(node: FlowNode): boolean {
  if (node.piece === "check_done") return true;
  return (node.children ?? []).some((child) => hasCheckDone(child));
}

function isObservation(node: FlowNode): boolean {
  const definition = getPiece(node.piece);
  if (definition === undefined) return false;
  if (definition.kind === "look") return true;
  return definition.kind === "decide" && definition.gives.length === 0;
}

const MAX_REPEAT_ROUNDS = MAX_EVENT_ROUND;

/** Runs its children in rounds until one ends the run or fails, at most max_steps actions. */
export const runRepeat: PieceRunner = async (context) => {
  const settings = repeatSettingsSchema.parse(context.node.settings ?? {});
  const children = context.node.children ?? [];
  const startActions = context.state.actions;
  const checkDone = hasCheckDone(context.node);
  const roundBefore = context.state.round;
  let round = 0;
  try {
    for (;;) {
      round += 1;
      if (round > MAX_REPEAT_ROUNDS) {
        return {
          outcome: {
            kind: "ended",
            state: "error",
            message: "The repeat ran too many rounds. Check that its children can end or fail.",
          },
          event: null,
        };
      }
      context.state.round = round;
      const reachedLimit = (): boolean => context.state.actions - startActions >= settings.max_steps;
      const outcome = await runChildrenInOrder(context, children, {
        beforeChild: (child): PieceOutcome | undefined => {
          if (reachedLimit() && !(checkDone && isObservation(child))) {
            return { kind: "ended", state: "max_steps" };
          }
          return undefined;
        },
      });
      if (outcome.kind === "ended" || outcome.kind === "failed") return { outcome, event: null };
      if (reachedLimit() && !checkDone) {
        return { outcome: { kind: "ended", state: "max_steps" }, event: null };
      }
    }
  } finally {
    context.state.round = roundBefore;
  }
};
