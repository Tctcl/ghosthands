import type { BrowserInput } from "../../../shared/browsers.js";

export interface PressedKey {
  readonly key: string;
  readonly code: string;
  readonly keyCode: number;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly repeat: boolean;
}

/** As the browser counts them: 1 Alt, 2 Ctrl, 4 Cmd, 8 Shift. */
export function modifiersOf(event: Pick<PressedKey, "altKey" | "ctrlKey" | "metaKey" | "shiftKey">): number {
  return (event.altKey ? 1 : 0) + (event.ctrlKey ? 2 : 0) + (event.metaKey ? 4 : 0) + (event.shiftKey ? 8 : 0);
}

const CLIPBOARD = { c: "copy", x: "cut", v: "paste" } as const;

/** What a key does on the page. Undefined for keys that only start a letter, which arrives later as text. */
export function keyInput(event: PressedKey, action: "down" | "up"): BrowserInput | undefined {
  if (event.key === "Dead" || event.key === "Process" || event.key === "Unidentified") return undefined;
  const letter = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && (letter === "c" || letter === "x" || letter === "v")) {
    // The clipboard belongs to this computer, so the page never gets the shortcut itself.
    return action === "down" && !event.repeat ? { kind: "clipboard", action: CLIPBOARD[letter] } : undefined;
  }
  return { kind: "key", action, key: event.key, code: event.code, keyCode: Math.min(255, event.keyCode), modifiers: modifiersOf(event), repeat: event.repeat };
}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** From the window to the page, and never outside it. */
export function pagePoint(at: { readonly clientX: number; readonly clientY: number }, box: Box, page: { readonly width: number; readonly height: number }): { readonly x: number; readonly y: number } | undefined {
  if (box.width <= 0 || box.height <= 0) return undefined;
  const inside = (value: number, size: number): number => Math.min(size - 1, Math.max(0, value * size));
  return { x: inside((at.clientX - box.left) / box.width, page.width), y: inside((at.clientY - box.top) / box.height, page.height) };
}
