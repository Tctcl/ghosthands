import { decisionModelSettingsSchema } from "../../../shared/flows/pieces.js";
import type { PickerChoice } from "../../picker/choices.js";
import type { FlowDecision, FlowDecisionProbability, PieceContext, PieceOutcome, PieceRunner } from "../types.js";
import { errorMessage, validChoiceNumber } from "./helpers.js";

function clampProbability(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function roundedProbability(value: number): number {
  return Number(clampProbability(value).toFixed(3));
}

function orderedProbabilities(
  decision: FlowDecision | undefined,
  choices: readonly PickerChoice[],
): FlowDecisionProbability[] {
  if (decision === undefined) return [];
  const numbers = new Set(choices.map((choice) => choice.number));
  const entries: FlowDecisionProbability[] = [];
  for (const entry of decision.probabilities) {
    if (!numbers.has(entry.number) || !Number.isFinite(entry.probability)) continue;
    entries.push({ number: entry.number, probability: clampProbability(entry.probability) });
  }
  entries.sort((a, b) => b.probability - a.probability || a.number - b.number);
  return entries;
}

function guardEvent(context: PieceContext, guard: PieceOutcome | undefined, data: Record<string, unknown>): {
  readonly outcome: PieceOutcome;
  readonly event: { readonly status: string; readonly data: unknown };
} | undefined {
  if (guard === undefined) return undefined;
  const status = guard.kind === "ended" ? guard.state : "error";
  return { outcome: guard, event: { status, data: { ...data, top: [] } } };
}

/** Asks a decision model for the next choice and whether it is sure enough. */
export const runDecisionModel: PieceRunner = async (context) => {
  const settings = decisionModelSettingsSchema.parse(context.node.settings ?? {});
  const choices = context.state.choices;
  const base = { model: settings.model, needs: settings.needs };
  const guard = guardEvent(context, context.takeModelCall(), base);
  if (guard !== undefined) return guard;

  let decision: FlowDecision | undefined;
  try {
    decision = await context.host.decide(
      settings.model,
      {
        goal: context.options.goal,
        steps: context.state.steps.slice(-5),
        choices,
        screenText: context.state.screenText,
      },
      context.signal,
    );
  } catch (error) {
    if (context.signal?.aborted === true) {
      return {
        outcome: { kind: "ended", state: "cancelled" },
        event: { status: "cancelled", data: { ...base, top: [] } },
      };
    }
    return {
      outcome: { kind: "failed", error: errorMessage(error) },
      event: { status: "error", data: { ...base, top: [] } },
    };
  }

  const entries = orderedProbabilities(decision, choices);
  const top = entries.slice(0, 5).map((entry) => ({
    number: entry.number,
    probability: roundedProbability(entry.probability),
  }));
  const number = decision?.number;
  const found =
    decision !== undefined && typeof number === "number" && Number.isInteger(number)
      ? choices.find((choice) => choice.number === number)
      : undefined;

  if (decision === undefined || found === undefined || number === undefined) {
    return {
      outcome: {
        kind: "failed",
        invalid: true,
        ...(typeof number === "number" ? { rawAnswer: number } : {}),
      },
      event: {
        status: "invalid",
        data: {
          ...base,
          top,
          ...(validChoiceNumber(number) ? { number } : {}),
        },
      },
    };
  }

  const probability = entries.find((entry) => entry.number === number)?.probability ?? 0;
  const data = { ...base, top, number };
  if (probability >= settings.needs) {
    context.state.selection = { choice: found, answer: number };
    return { outcome: { kind: "worked" }, event: { status: "picked", data } };
  }
  return { outcome: { kind: "failed" }, event: { status: "unsure", data } };
};
