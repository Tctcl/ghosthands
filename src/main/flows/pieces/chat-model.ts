import { chatModelSettingsSchema } from "../../../shared/flows/pieces.js";
import { buildPickerPrompt } from "../../picker/prompt.js";
import type { PieceRunner } from "../types.js";
import { errorMessage, validChoiceNumber } from "./helpers.js";

/** Asks a chat model to pick one of the current choices. */
export const runChatModel: PieceRunner = async (context) => {
  const settings = chatModelSettingsSchema.parse(context.node.settings ?? {});
  const choices = context.state.choices;
  const base = { model: settings.model };
  const guard = context.takeModelCall();
  if (guard !== undefined) {
    const status = guard.kind === "ended" ? guard.state : "error";
    return { outcome: guard, event: { status, data: { ...base } } };
  }
  const prompt = buildPickerPrompt({
    goal: context.options.goal,
    steps: context.state.steps.slice(-5),
    choices,
    screenText: context.state.screenText,
  });
  let answer: number | undefined;
  try {
    answer = await context.host.choose(settings.model, prompt, choices.length, context.signal);
  } catch (error) {
    if (context.signal?.aborted === true) {
      return {
        outcome: { kind: "ended", state: "cancelled" },
        event: { status: "cancelled", data: { ...base } },
      };
    }
    return {
      outcome: { kind: "failed", error: errorMessage(error) },
      event: { status: "error", data: { ...base } },
    };
  }
  const found =
    typeof answer === "number" && Number.isInteger(answer)
      ? choices.find((choice) => choice.number === answer)
      : undefined;
  if (typeof answer !== "number" || found === undefined) {
    return {
      outcome: {
        kind: "failed",
        invalid: true,
        ...(typeof answer === "number" ? { rawAnswer: answer } : {}),
      },
      event: {
        status: "invalid",
        data: {
          ...base,
          ...(validChoiceNumber(answer) ? { number: answer } : {}),
        },
      },
    };
  }
  context.state.selection = { choice: found, answer };
  return {
    outcome: { kind: "worked" },
    event: { status: "picked", data: { ...base, number: answer } },
  };
};
