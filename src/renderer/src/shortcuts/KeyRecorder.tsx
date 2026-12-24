import { useState } from "react";
import {
  bindingFromEvent,
  bindingProblem,
  bindingText,
  isModifierCode,
  typesCharacter,
  type ShortcutBinding,
} from "../../../shared/shortcuts.js";
import { keyEvent } from "./useShortcuts";

/** A button that shows the current keys. Click it, then press the new ones. Esc keeps the old ones. */
export function KeyRecorder({
  value,
  name,
  onRecord,
  onProblem,
}: {
  readonly value: ShortcutBinding | null;
  readonly name: string;
  readonly onRecord: (binding: ShortcutBinding) => void;
  readonly onProblem: (problem: string | undefined) => void;
}) {
  const [recording, setRecording] = useState(false);
  const text = bindingText(value);
  return (
    <button
      type="button"
      className={recording ? "key-recorder is-recording" : "key-recorder"}
      aria-label={recording ? `Press the new keys for ${name}` : `${name}: ${text === "" ? "no keys" : text}. Change`}
      {...(recording ? { "data-key-recorder": "" } : {})}
      onClick={() => {
        onProblem(undefined);
        setRecording(true);
      }}
      onBlur={() => setRecording(false)}
      onKeyDown={(event) => {
        if (!recording) return;
        event.preventDefault();
        event.stopPropagation();
        const keys = keyEvent(event.nativeEvent);
        if (isModifierCode(keys.code) || event.repeat) return;
        if (keys.code === "Escape" && !keys.ctrlKey && !keys.altKey) {
          setRecording(false);
          return;
        }
        if (typesCharacter(keys)) {
          onProblem(`These keys type ${keys.key} on your keyboard. Choose others.`);
          return;
        }
        const binding = bindingFromEvent(keys);
        const problem = bindingProblem(binding);
        onProblem(problem);
        if (problem !== undefined) return;
        setRecording(false);
        onRecord(binding);
      }}
    >
      {recording ? "Press keys" : text === "" ? "Set keys" : text}
    </button>
  );
}
