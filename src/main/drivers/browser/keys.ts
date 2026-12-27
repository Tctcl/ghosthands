import type { BrowserInput } from "../../../shared/browsers.js";

interface Key {
  readonly key: string;
  readonly code: string;
  readonly keyCode: number;
  readonly text?: string;
}

const NAMED: Readonly<Record<string, Key>> = {
  Enter: { key: "Enter", code: "Enter", keyCode: 13, text: "\r" },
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

export const KEY_NAMES = Object.keys(NAMED);

export type Press = Key & { readonly shift: boolean };

/**
 * A named key, one character, or Shift with a named key. No other combinations: Ctrl+V would paste the
 * user's own clipboard into the page.
 */
export function parseKey(raw: string): Press | undefined {
  const shift = raw.startsWith("Shift+");
  const name = shift ? raw.slice("Shift+".length) : raw;
  const named = Object.hasOwn(NAMED, name) ? NAMED[name] : undefined;
  if (named !== undefined) return { ...named, shift };
  if (shift || [...name].length !== 1 || name < " ") return undefined;
  return { key: name, code: "", keyCode: /^[a-z0-9]$/i.test(name) ? name.toUpperCase().charCodeAt(0) : 0, text: name, shift };
}

/** Shortcuts for editing. Those of the browser itself, such as Ctrl+T, have nothing to act on here. */
const EDITING: Readonly<Record<string, string>> = { a: "selectAll", z: "undo", y: "redo" };
const [ALT, CTRL, CMD, SHIFT] = [1, 2, 4, 8];

/** A key the user pressed in the panel, or undefined when it isn't for the page. */
export function userKey({ key, code, keyCode, modifiers: held }: Extract<BrowserInput, { kind: "key" }>):
  | { readonly key: Readonly<Record<string, unknown>>; readonly text?: string; readonly command?: string }
  | undefined {
  const named = Object.values(NAMED).find((other) => other.key === key);
  const letter = [...key].length === 1 && key >= " ";
  // AltGr counts as Ctrl and Alt on Windows. It only makes another letter, such as @ on a German keyboard.
  const modifiers = letter && (held & ALT) !== 0 && (held & CTRL) !== 0 ? held & ~(ALT | CTRL) : held;
  const event = { key, code, windowsVirtualKeyCode: named?.keyCode ?? keyCode, modifiers };
  if ((modifiers & (CTRL | CMD)) !== 0) {
    if (letter) {
      const command = Object.hasOwn(EDITING, key.toLowerCase()) ? EDITING[key.toLowerCase()] : undefined;
      return command === undefined ? undefined : { key: event, command: command === "undo" && (modifiers & SHIFT) !== 0 ? "redo" : command };
    }
    return named === undefined ? undefined : { key: event };
  }
  if (letter) return { key: event, text: key };
  if (named !== undefined) return { key: event, ...(named.text === undefined ? {} : { text: named.text }) };
  return ["Shift", "Control", "Alt", "Meta"].includes(key) ? { key: event } : undefined;
}
