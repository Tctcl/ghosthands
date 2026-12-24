import { useEffect, useRef } from "react";
import {
  bindingFromEvent,
  isModifierCode,
  shortcutOwner,
  typesCharacter,
  type CustomShortcut,
  type ShortcutActionId,
  type ShortcutKeyEvent,
  type ShortcutSettings,
} from "../../../shared/shortcuts.js";

export function keyEvent(event: KeyboardEvent): ShortcutKeyEvent {
  return {
    code: event.code,
    key: event.key,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    altKey: event.altKey,
    shiftKey: event.shiftKey,
    altGraph: event.getModifierState("AltGraph"),
  };
}

/** Keys that make sense to hold. Everything else runs once per press. */
const REPEATS: ReadonlySet<ShortcutActionId> = new Set(["phone-volume-up", "phone-volume-down"]);

/** Runs shortcuts from anywhere in the window, before a phone screen or text field sees the keys. */
export function useShortcuts(
  settings: ShortcutSettings,
  runAction: (id: ShortcutActionId) => void,
  runCustom: (shortcut: CustomShortcut) => void,
): void {
  const latest = useRef({ settings, runAction, runCustom });
  useEffect(() => {
    latest.current = { settings, runAction, runCustom };
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isModifierCode(event.code) || event.isComposing) return;
      // Settings is listening for new keys.
      if (event.target instanceof Element && event.target.closest("[data-key-recorder]") !== null) return;
      const keys = keyEvent(event);
      if (typesCharacter(keys)) return;
      const owner = shortcutOwner(latest.current.settings, bindingFromEvent(keys));
      if (owner === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat && !(owner.kind === "action" && REPEATS.has(owner.id))) return;
      if (owner.kind === "action") latest.current.runAction(owner.id);
      else latest.current.runCustom(owner.shortcut);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
}
