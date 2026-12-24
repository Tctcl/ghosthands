import { z } from "zod";

/** Keyboard shortcuts: what can be bound, the default keys, and shortcuts people add themselves. */

export interface ShortcutBinding {
  /** The physical key (KeyboardEvent.code), so a shortcut stays on the same key in every layout. */
  readonly code: string;
  /** What that key is called on the keyboard it was set with. */
  readonly label: string;
  readonly ctrl: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
}

interface ShortcutActionInfo {
  readonly id: string;
  readonly group: "app" | "phone";
  readonly label: string;
  readonly keys: ShortcutBinding | null;
}

function keys(code: string, label: string, modifiers: "ctrl" | "ctrl+alt" | "none"): ShortcutBinding {
  return { code, label, ctrl: modifiers !== "none", alt: modifiers === "ctrl+alt", shift: false };
}

/** Everything with a fixed meaning. Phone actions go to the selected phone and start without keys. */
export const SHORTCUT_ACTIONS = [
  { id: "command-bar", group: "app", label: "Open the command bar", keys: keys("KeyK", "K", "ctrl") },
  { id: "agent-sidebar", group: "app", label: "Show or hide the agent sidebar", keys: keys("KeyA", "A", "ctrl+alt") },
  { id: "pause", group: "app", label: "Pause or resume agents, macros and scripts", keys: keys("KeyP", "P", "ctrl+alt") },
  { id: "take-over", group: "app", label: "Take over the selected phone, or release it", keys: keys("KeyT", "T", "ctrl+alt") },
  { id: "macros", group: "app", label: "Open macros", keys: null },
  { id: "connect", group: "app", label: "Connect a phone", keys: keys("KeyN", "N", "ctrl+alt") },
  { id: "settings", group: "app", label: "Open settings", keys: keys("Comma", ",", "ctrl") },
  { id: "fullscreen", group: "app", label: "Enter or leave fullscreen", keys: keys("F11", "F11", "none") },
  { id: "phone-back", group: "phone", label: "Back", keys: null },
  { id: "phone-home", group: "phone", label: "Home", keys: null },
  { id: "phone-recents", group: "phone", label: "Recents", keys: null },
  { id: "phone-wake", group: "phone", label: "Turn on the screen", keys: null },
  { id: "phone-unlock", group: "phone", label: "Unlock with saved PIN", keys: null },
  { id: "phone-volume-up", group: "phone", label: "Volume up", keys: null },
  { id: "phone-volume-down", group: "phone", label: "Volume down", keys: null },
  { id: "phone-screenshot", group: "phone", label: "Take a screenshot", keys: null },
] as const satisfies readonly ShortcutActionInfo[];

export type ShortcutActionId = (typeof SHORTCUT_ACTIONS)[number]["id"];

const ACTION_IDS = SHORTCUT_ACTIONS.map((action) => action.id);

export function isShortcutActionId(value: string): value is ShortcutActionId {
  return ACTION_IDS.some((id) => id === value);
}

/** What a shortcut someone added does. */
export type CustomShortcutRun =
  | { readonly kind: "macro"; readonly macroId: string }
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "ask"; readonly text: string };

export interface CustomShortcut {
  readonly id: string;
  readonly keys: ShortcutBinding;
  readonly run: CustomShortcutRun;
}

export interface ShortcutSettings {
  /** Only the actions someone changed. Null means no keys. */
  readonly changed: Readonly<Partial<Record<ShortcutActionId, ShortcutBinding | null>>>;
  readonly custom: readonly CustomShortcut[];
}

export const DEFAULT_SHORTCUT_SETTINGS: ShortcutSettings = { changed: {}, custom: [] };

export const MAX_CUSTOM_SHORTCUTS = 50;

/** Ctrl with these belongs to the phone and to text fields. */
const EDITING_CODES: ReadonlySet<string> = new Set([
  "KeyA", "KeyC", "KeyV", "KeyX", "KeyY", "KeyZ",
  "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "Backspace", "Delete", "Insert", "Enter",
]);

const MODIFIER_CODE = /^(Control|Shift|Alt|Meta|OS)(Left|Right)?$/;
const FUNCTION_KEY = /^F([1-9]|1\d|2[0-4])$/;

export function isModifierCode(code: string): boolean {
  return MODIFIER_CODE.test(code) || code === "AltGraph";
}

/** Why these keys can't be a shortcut, or undefined when they can. */
export function bindingProblem(binding: ShortcutBinding): string | undefined {
  const { code, ctrl, alt, shift } = binding;
  if (isModifierCode(code)) return "Hold Ctrl or Alt and press another key.";
  if (alt && !ctrl && ["Tab", "F4", "Space", "Escape"].includes(code)) return "Windows uses these keys itself.";
  if (ctrl && code === "Escape") return "Windows uses these keys itself.";
  if (ctrl && alt && code === "Delete") return "Windows uses these keys itself.";
  if (!ctrl && !alt && !FUNCTION_KEY.test(code)) return "Use Ctrl or Alt with a key, or a function key such as F6.";
  if (ctrl && !alt && EDITING_CODES.has(code) && !(shift && code.startsWith("Key") && code !== "KeyZ")) {
    return "These keys edit text on the phone and in text fields.";
  }
  return undefined;
}

const bindingSchema: z.ZodType<ShortcutBinding> = z
  .object({
    code: z.string().regex(/^[A-Za-z0-9]{1,24}$/),
    label: z.string().min(1).max(24),
    ctrl: z.boolean(),
    alt: z.boolean(),
    shift: z.boolean(),
  })
  .strict()
  .superRefine((value, context) => {
    const problem = bindingProblem(value);
    if (problem !== undefined) context.addIssue({ code: "custom", message: problem });
  });

const textSchema = z.string().trim().min(1, "Write the text first.").max(2000, "Keep the text to 2000 characters.");

const customShortcutSchema: z.ZodType<CustomShortcut> = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9-]{1,64}$/),
    keys: bindingSchema,
    run: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("macro"), macroId: z.string().min(1).max(200) }).strict(),
      z.object({ kind: z.literal("text"), text: textSchema }).strict(),
      z.object({ kind: z.literal("ask"), text: textSchema }).strict(),
    ]),
  })
  .strict();

export const shortcutSettingsSchema: z.ZodType<ShortcutSettings> = z
  .object({
    changed: z.partialRecord(z.enum(ACTION_IDS), bindingSchema.nullable()),
    custom: z.array(customShortcutSchema).max(MAX_CUSTOM_SHORTCUTS, `Keep to ${MAX_CUSTOM_SHORTCUTS} own shortcuts.`),
  })
  .strict();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads saved shortcuts one by one, so a single broken entry doesn't lose the others. */
export function parseStoredShortcuts(raw: unknown): ShortcutSettings {
  if (!isRecord(raw)) return DEFAULT_SHORTCUT_SETTINGS;
  const changed: Partial<Record<ShortcutActionId, ShortcutBinding | null>> = {};
  if (isRecord(raw["changed"])) {
    for (const [id, value] of Object.entries(raw["changed"])) {
      const parsed = bindingSchema.nullable().safeParse(value);
      if (isShortcutActionId(id) && parsed.success) changed[id] = parsed.data;
    }
  }
  const custom: CustomShortcut[] = [];
  if (Array.isArray(raw["custom"])) {
    for (const value of raw["custom"].slice(0, MAX_CUSTOM_SHORTCUTS)) {
      const parsed = customShortcutSchema.safeParse(value);
      if (parsed.success) custom.push(parsed.data);
    }
  }
  return { changed, custom };
}

/** The keys an action has now: the person's own choice, or the default. */
export function bindingFor(settings: ShortcutSettings, id: ShortcutActionId): ShortcutBinding | null {
  const own = settings.changed[id];
  if (own !== undefined) return own;
  return SHORTCUT_ACTIONS.find((action) => action.id === id)?.keys ?? null;
}

export function sameKeys(a: ShortcutBinding, b: ShortcutBinding): boolean {
  return a.code === b.code && a.ctrl === b.ctrl && a.alt === b.alt && a.shift === b.shift;
}

/** "Ctrl+Alt+P", or an empty text without keys. */
export function bindingText(binding: ShortcutBinding | null): string {
  if (binding === null) return "";
  return [
    ...(binding.ctrl ? ["Ctrl"] : []),
    ...(binding.alt ? ["Alt"] : []),
    ...(binding.shift ? ["Shift"] : []),
    binding.label,
  ].join("+");
}

export type ShortcutOwner =
  | { readonly kind: "action"; readonly id: ShortcutActionId }
  | { readonly kind: "custom"; readonly shortcut: CustomShortcut };

/** What these keys do now. */
export function shortcutOwner(settings: ShortcutSettings, binding: ShortcutBinding): ShortcutOwner | undefined {
  for (const action of SHORTCUT_ACTIONS) {
    const own = bindingFor(settings, action.id);
    if (own !== null && sameKeys(own, binding)) return { kind: "action", id: action.id };
  }
  const shortcut = settings.custom.find((item) => sameKeys(item.keys, binding));
  return shortcut === undefined ? undefined : { kind: "custom", shortcut };
}

/** Gives an action new keys, none (null), or its default again (undefined). */
export function changeBinding(
  settings: ShortcutSettings,
  id: ShortcutActionId,
  next: ShortcutBinding | null | undefined,
): ShortcutSettings {
  const { [id]: _previous, ...changed } = settings.changed;
  void _previous;
  return { ...settings, changed: next === undefined ? changed : { ...changed, [id]: next } };
}

export interface ShortcutKeyEvent {
  readonly code: string;
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  /** True while AltGr types a character, such as @ on a German keyboard. Windows reports it as Ctrl+Alt. */
  readonly altGraph: boolean;
}

const KEY_NAMES: Readonly<Record<string, string>> = {
  Space: "Space",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  ArrowUp: "Up",
  ArrowDown: "Down",
  PageUp: "Page up",
  PageDown: "Page down",
};

/** The keys held in this event, as a shortcut. */
export function bindingFromEvent(event: ShortcutKeyEvent): ShortcutBinding {
  const named = KEY_NAMES[event.code];
  const digit = /^Digit(\d)$/.exec(event.code)?.[1];
  const label = named ?? digit ?? (event.key.length === 1 ? event.key.toUpperCase() : event.key);
  return {
    code: event.code,
    label: label.trim() === "" ? event.code : label.slice(0, 24),
    ctrl: event.ctrlKey || event.metaKey,
    alt: event.altKey,
    shift: event.shiftKey,
  };
}

/** True when AltGr is typing a character, which must never run a shortcut. */
export function typesCharacter(event: ShortcutKeyEvent): boolean {
  return event.altGraph && [...event.key].length === 1;
}
