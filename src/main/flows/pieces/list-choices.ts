import { buildChoices, type PickerChoice } from "../../picker/choices.js";
import { leftOutReason, MAX_RETURNS, numbered, placeKey, screenKey } from "../../picker/run.js";
import { MAX_CHOICES } from "../../../shared/flows/recording.js";
import type { PieceRunner } from "../types.js";
import { choiceEvent, clampLeftOut } from "./helpers.js";

/** Lists what can be done on the current screen, leaving out what is checked elsewhere or tried. */
export const runListChoices: PieceRunner = async (context) => {
  const state = context.state;
  state.selection = undefined;
  const nodes = state.nodes;
  if (nodes === undefined) {
    return {
      outcome: { kind: "failed", error: "The screen was not read." },
      event: { status: "error", data: { choices: [], left_out: [] } },
    };
  }
  if (state.actedSinceScreenCheck) {
    const key = screenKey(nodes);
    const count = (state.returned.get(key) ?? 0) + 1;
    state.returned.set(key, count);
    state.actedSinceScreenCheck = false;
    if (count >= MAX_RETURNS) {
      return {
        outcome: { kind: "ended", state: "same_screen" },
        event: { status: "same_screen", data: { choices: [], left_out: [] } },
      };
    }
  }

  const all = buildChoices(nodes, context.options.values);
  const wanted = context.options.wantedSwitch;
  const leftOut = new Map<number, { readonly text: string; readonly why: string }>();
  const offered: { readonly choice: PickerChoice; readonly index: number }[] = [];
  all.forEach((choice, index) => {
    const reason = leftOutReason(choice, wanted);
    if (reason !== undefined) {
      leftOut.set(index, { text: choice.text, why: reason });
      return;
    }
    offered.push({ choice, index });
  });

  const place = placeKey(offered.map(({ choice }) => choice));
  const before = state.tried.get(place) ?? new Set<string>();
  state.tried.set(place, before);
  const kept: PickerChoice[] = [];
  for (const { choice, index } of offered) {
    if (before.has(choice.text)) {
      leftOut.set(index, { text: choice.text, why: "tried_before" });
      continue;
    }
    if (choice.action.kind === "back" && state.opened <= 0) {
      leftOut.set(index, { text: choice.text, why: "nothing_to_go_back_to" });
      continue;
    }
    kept.push(choice);
  }
  const choices = numbered(kept);
  const leftOutList: { readonly text: string; readonly why: string }[] = [];
  all.forEach((_, index) => {
    const item = leftOut.get(index);
    if (item !== undefined) leftOutList.push(item);
  });

  state.choices = choices;
  state.beforeSet = before;
  return {
    outcome: { kind: "worked" },
    event: {
      status: "ok",
      data: {
        choices: choices.slice(0, MAX_CHOICES).map(choiceEvent),
        left_out: clampLeftOut(leftOutList),
      },
    },
  };
};
