/** Pure helpers for the Firefox page content script, kept apart so they can be tested in Node. */

export const MAX_NAME = 200;
export const MAX_VALUE = 200;

/** Collapses whitespace and cuts to what Chrome's snapshot keeps. */
export function tidy(value: unknown): string {
  return typeof value === "string" || typeof value === "number"
    ? String(value).replaceAll(/\s+/gu, " ").trim().slice(0, MAX_NAME)
    : "";
}

/** What a field holds, cut like a name, with its real length when something is missing. */
export function heldValue(value: unknown): { value?: string; length?: number } {
  const whole = clean(value);
  if (whole === "") return {};
  return whole.length <= MAX_VALUE ? { value: whole } : { value: whole.slice(0, MAX_VALUE), length: whole.length };
}

/** Collapses whitespace without the short cut, for short labels and names of things. */
export function clean(value: unknown): string {
  return typeof value === "string" || typeof value === "number"
    ? String(value).replaceAll(/\s+/gu, " ").trim()
    : "";
}

interface Key {
  readonly key: string;
  readonly code: string;
  readonly keyCode: number;
  readonly text?: string;
}

const NAMED: Readonly<Record<string, Key>> = {
  Enter: { key: "Enter", code: "Enter", keyCode: 13 },
  Tab: { key: "Tab", code: "Tab", keyCode: 9 },
  Escape: { key: "Escape", code: "Escape", keyCode: 27 },
  Backspace: { key: "Backspace", code: "Backspace", keyCode: 8 },
  Delete: { key: "Delete", code: "Delete", keyCode: 46 },
  Space: { key: " ", code: "Space", keyCode: 32, text: " " },
  ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", keyCode: 38 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", keyCode: 39 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", keyCode: 40 },
  Home: { key: "Home", code: "Home", keyCode: 36 },
  End: { key: "End", code: "End", keyCode: 35 },
  PageUp: { key: "PageUp", code: "PageUp", keyCode: 33 },
  PageDown: { key: "PageDown", code: "PageDown", keyCode: 34 },
};

export const PRESS_NAMES = Object.keys(NAMED);

export interface PressKey {
  readonly key: string;
  readonly code: string;
  readonly keyCode: number;
  readonly text?: string;
  readonly shift: boolean;
}

/**
 * A named key plus Shift, a single printable character plus Shift, or a raw "Shift+Name".
 * No other modifiers: Ctrl+V would paste the user's own clipboard into the page.
 */
export function parsePress(raw: string, shift: boolean): PressKey | undefined {
  let name = raw;
  let withShift = shift;
  if (name.startsWith("Shift+")) {
    withShift = true;
    name = name.slice("Shift+".length);
  }
  const named = Object.hasOwn(NAMED, name) ? NAMED[name] : undefined;
  if (named !== undefined) return { ...named, shift: withShift };
  if ([...name].length !== 1 || name < " ") return undefined;
  const key = withShift && /[a-z]/u.test(name) ? name.toUpperCase() : name;
  const upper = key.toUpperCase();
  const letter = /^[A-Z]$/u.test(upper);
  const digit = /^[0-9]$/u.test(upper);
  return {
    key,
    code: letter ? `Key${upper}` : digit ? `Digit${upper}` : "",
    keyCode: letter || digit ? upper.charCodeAt(0) : 0,
    ...(key.length === 1 ? { text: key } : {}),
    shift: withShift,
  };
}

/** Finds the option CHOOSE would pick: enabled, matching its label or its value. */
export function optionIndex(
  names: readonly string[],
  values: readonly string[],
  disabled: readonly boolean[],
  wanted: string,
): number {
  return names.findIndex((name, index) => disabled[index] !== true && (name === wanted || values[index] === wanted));
}
