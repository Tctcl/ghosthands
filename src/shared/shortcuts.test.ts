import { describe, expect, it } from "vitest";
import { DEFAULT_APP_SETTINGS, appSettingsSchema, parseStoredAppSettings } from "./settings.js";
import {
  DEFAULT_SHORTCUT_SETTINGS,
  SHORTCUT_ACTIONS,
  bindingFor,
  bindingFromEvent,
  bindingProblem,
  bindingText,
  changeBinding,
  parseStoredShortcuts,
  sameKeys,
  shortcutOwner,
  shortcutSettingsSchema,
  typesCharacter,
  type ShortcutBinding,
  type ShortcutKeyEvent,
} from "./shortcuts.js";

function press(code: string, key: string, held: Partial<ShortcutKeyEvent> = {}): ShortcutKeyEvent {
  return { code, key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, altGraph: false, ...held };
}

const ctrlM: ShortcutBinding = { code: "KeyM", label: "M", ctrl: true, alt: false, shift: false };

describe("shortcuts", () => {
  it("has usable default keys, none of them twice", () => {
    const defaults: ShortcutBinding[] = [];
    for (const action of SHORTCUT_ACTIONS) {
      if (action.keys === null) continue;
      expect(bindingProblem(action.keys)).toBeUndefined();
      expect(defaults.some((other) => sameKeys(other, action.keys))).toBe(false);
      defaults.push(action.keys);
    }
  });

  it("names the keys as they are on the keyboard", () => {
    expect(bindingText(bindingFromEvent(press("KeyP", "p", { ctrlKey: true, altKey: true })))).toBe("Ctrl+Alt+P");
    // The Z key of a German keyboard sits where Y is on a US one.
    expect(bindingText(bindingFromEvent(press("KeyY", "z", { ctrlKey: true, shiftKey: true })))).toBe("Ctrl+Shift+Z");
    expect(bindingText(bindingFromEvent(press("Digit1", "!", { ctrlKey: true, shiftKey: true })))).toBe("Ctrl+Shift+1");
    expect(bindingText(null)).toBe("");
  });

  it("refuses keys that type, edit text or belong to Windows", () => {
    const problem = (event: ShortcutKeyEvent): string | undefined => bindingProblem(bindingFromEvent(event));
    expect(problem(press("KeyP", "p"))).toContain("Ctrl or Alt");
    expect(problem(press("ControlLeft", "Control", { ctrlKey: true }))).toContain("another key");
    expect(problem(press("KeyC", "c", { ctrlKey: true }))).toContain("edit text");
    expect(problem(press("F4", "F4", { altKey: true }))).toContain("Windows");
    expect(problem(press("F6", "F6"))).toBeUndefined();
    expect(problem(press("KeyM", "m", { ctrlKey: true }))).toBeUndefined();
  });

  it("knows when AltGr types a character", () => {
    expect(typesCharacter(press("KeyQ", "@", { ctrlKey: true, altKey: true, altGraph: true }))).toBe(true);
    expect(typesCharacter(press("KeyP", "p", { ctrlKey: true, altKey: true }))).toBe(false);
  });

  it("changes, clears and resets an action", () => {
    const moved = changeBinding(DEFAULT_SHORTCUT_SETTINGS, "pause", ctrlM);
    expect(shortcutOwner(moved, ctrlM)).toEqual({ kind: "action", id: "pause" });
    expect(bindingFor(changeBinding(moved, "pause", null), "pause")).toBeNull();
    expect(changeBinding(moved, "pause", undefined)).toEqual(DEFAULT_SHORTCUT_SETTINGS);
  });

  it("finds a shortcut someone added", () => {
    const shortcut = { id: "a", keys: ctrlM, run: { kind: "macro", macroId: "m1" } } as const;
    expect(shortcutOwner({ changed: {}, custom: [shortcut] }, ctrlM)).toEqual({ kind: "custom", shortcut });
    expect(shortcutOwner(DEFAULT_SHORTCUT_SETTINGS, ctrlM)).toBeUndefined();
  });

  it("keeps the good entries of a saved file", () => {
    const good = { id: "a", keys: ctrlM, run: { kind: "text", text: "Hello" } };
    const parsed = parseStoredShortcuts({
      changed: { pause: ctrlM, macros: null, "not-an-action": ctrlM, connect: { code: "KeyC" } },
      custom: [good, { ...good, run: { kind: "shell", command: "rm" } }],
    });
    expect(parsed).toEqual({ changed: { pause: ctrlM, macros: null }, custom: [good] });
    expect(shortcutSettingsSchema.safeParse(parsed).success).toBe(true);
    expect(parseStoredShortcuts("nope")).toEqual(DEFAULT_SHORTCUT_SETTINGS);
  });

  it("survives saving and reading, also from settings saved before shortcuts existed", () => {
    const settings = { ...DEFAULT_APP_SETTINGS, shortcuts: changeBinding(DEFAULT_SHORTCUT_SETTINGS, "pause", ctrlM), chatAgent: "gemini" as const };
    const saved: unknown = JSON.parse(JSON.stringify(settings));
    expect(appSettingsSchema.safeParse(saved).success).toBe(true);
    expect(parseStoredAppSettings(saved)).toEqual(settings);
    const { video, audio, evidence } = DEFAULT_APP_SETTINGS;
    expect(parseStoredAppSettings({ video: { ...video, maxFps: 30 }, audio, evidence })).toEqual({
      ...DEFAULT_APP_SETTINGS,
      video: { ...video, maxFps: 30 },
    });
  });
});
