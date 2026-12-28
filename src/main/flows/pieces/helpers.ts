import type { PickerChoice } from "../../picker/choices.js";
import {
  MAX_CHOICE_NUMBER,
  MAX_CHOICE_TEXT_LENGTH,
  MAX_COORDINATE,
  MAX_EVENT_MESSAGE_LENGTH,
  MAX_LEFT_OUT,
  MAX_STATUS_LENGTH,
  MAX_WHY_LENGTH,
} from "../../../shared/flows/recording.js";

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function validChoiceNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_CHOICE_NUMBER;
}

export function shortStatus(status: string): string {
  const text = status.trim().slice(0, MAX_STATUS_LENGTH);
  return text === "" ? "ok" : text;
}

export function shortMessage(message: string): string {
  return message.length > MAX_EVENT_MESSAGE_LENGTH ? message.slice(0, MAX_EVENT_MESSAGE_LENGTH) : message;
}

export function clampText(text: string): string {
  const cleaned = text.length > 0 ? text : " ";
  return cleaned.length > MAX_CHOICE_TEXT_LENGTH ? cleaned.slice(0, MAX_CHOICE_TEXT_LENGTH) : cleaned;
}

export function clampLeftOut(items: readonly { readonly text: string; readonly why: string }[]): {
  readonly text: string;
  readonly why: string;
}[] {
  return items.slice(0, MAX_LEFT_OUT).map((item) => ({
    text: clampText(item.text),
    why: item.why.slice(0, MAX_WHY_LENGTH) || "left_out",
  }));
}

function coordinate(value: number): number | undefined {
  if (!Number.isFinite(value)) return undefined;
  return clampInt(value, 0, MAX_COORDINATE);
}

export function choiceEvent(choice: PickerChoice): {
  readonly number: number;
  readonly text: string;
  readonly x?: number;
  readonly y?: number;
} {
  const base = { number: choice.number, text: clampText(choice.text) };
  if ("target" in choice.action) {
    const x = coordinate(choice.action.target.center.x);
    const y = coordinate(choice.action.target.center.y);
    return {
      ...base,
      ...(x === undefined ? {} : { x }),
      ...(y === undefined ? {} : { y }),
    };
  }
  return base;
}

export function actEventData(choice: PickerChoice): {
  readonly kind: string;
  readonly text: string;
  readonly x?: number;
  readonly y?: number;
} {
  const kind = choice.action.kind.slice(0, 40) || "none";
  const base = { kind, text: clampText(choice.text) };
  if ("target" in choice.action) {
    const x = coordinate(choice.action.target.center.x);
    const y = coordinate(choice.action.target.center.y);
    return {
      ...base,
      ...(x === undefined ? {} : { x }),
      ...(y === undefined ? {} : { y }),
    };
  }
  return base;
}
