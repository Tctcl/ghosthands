import type { PieceRunner } from "../types.js";
import { actEventData } from "./helpers.js";

/** Does the chosen action. Stuck first tries scrolling down when the screen can scroll. */
export const runAct: PieceRunner = async (context) => {
  const state = context.state;
  const selection = state.selection;
  if (selection === undefined) {
    return {
      outcome: { kind: "failed", error: "No choice was made before acting." },
      event: { status: "error", data: { kind: "none", text: "No choice" } },
    };
  }
  let choice = selection.choice;
  if (choice.action.kind === "stuck") {
    const nodes = state.nodes ?? [];
    const further = state.choices.find(
      (item) => item.action.kind === "scroll" && item.action.direction === "down",
    );
    if (further !== undefined && nodes.some((node) => node.scrollable && node.visibleToUser)) {
      choice = further;
      state.selection = { choice, answer: selection.answer };
    }
  }
  if (choice.action.kind === "stuck") {
    state.selection = { choice, answer: selection.answer };
    return {
      outcome: { kind: "ended", state: "stuck" },
      event: { status: "stuck", data: actEventData(choice) },
    };
  }
  const outcome = await context.actChoice(choice);
  const data = actEventData(choice);
  if (outcome.kind === "worked") {
    return { outcome, event: { status: "ok", data } };
  }
  if (outcome.kind === "ended") {
    return { outcome, event: { status: outcome.state, data } };
  }
  return { outcome, event: { status: "error", data } };
};
