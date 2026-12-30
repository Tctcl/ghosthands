import { useRef, useState, type ReactNode } from "react";
import { GAME_PLAY_DIRECTIONS } from "../../../shared/game-play.js";
import {
  MACRO_KEYS,
  type MacroDeviceKind,
  type MacroDeviceSlot,
  type MacroStep,
} from "../../../shared/macros.js";
import { MACRO_KIND_LABELS } from "./model";
import { draftFromStep, stepFromDraft, type StepDraft, type StepDraftMove } from "./stepDraft";
import { roleChoices } from "./steps";

const HOW_OPTIONS: Readonly<Record<MacroDeviceKind, readonly { readonly value: string; readonly label: string }[]>> = {
  phone: [
    { value: "", label: "Tap" },
    { value: "double", label: "Double tap" },
    { value: "long", label: "Long press" },
  ],
  desktop: [
    { value: "", label: "Click" },
    { value: "double", label: "Double click" },
    { value: "right", label: "Right click" },
  ],
  browser: [{ value: "", label: "Click" }],
};

function howOptions(kind: MacroDeviceKind, current: string): readonly { readonly value: string; readonly label: string }[] {
  const options = HOW_OPTIONS[kind];
  if (current === "" || options.some((option) => option.value === current)) return options;
  return [...options, { value: current, label: current }];
}

function keyOptions(current: string): readonly string[] {
  const keys: readonly string[] = MACRO_KEYS;
  if (current === "" || keys.includes(current)) return keys;
  return [current, ...keys];
}

const TARGET_STEPS: ReadonlySet<MacroStep["kind"]> = new Set([
  "tap",
  "fill",
  "select",
  "wait_for_element",
  "assert",
]);

/** The important fields of one macro step, with the rest under a closed More. */
export function StepFields({
  step,
  devices,
  deviceKind,
  onChange,
  onProblem,
}: {
  readonly step: MacroStep;
  readonly devices: readonly MacroDeviceSlot[];
  readonly deviceKind: MacroDeviceKind;
  readonly onChange: (step: MacroStep) => void;
  readonly onProblem: (problem: string | undefined) => void;
}) {
  const [draft, setDraft] = useState<StepDraft>(() => draftFromStep(step, devices[0]?.id));
  const draftRef = useRef(draft);
  const [problem, setProblem] = useState<string | undefined>();
  const [moves, setMoves] = useState<readonly StepDraftMove[]>(() => draftFromStep(step, devices[0]?.id).moves);

  const kindFor = (value: StepDraft): MacroDeviceKind => {
    const id = value.on === "" ? devices[0]?.id : value.on;
    return devices.find((slot) => slot.id === id)?.kind ?? deviceKind;
  };

  const apply = (next: StepDraft): void => {
    draftRef.current = next;
    setDraft(next);
    const result = stepFromDraft(step, next, kindFor(next));
    if (result.ok) {
      setProblem(undefined);
      onProblem(undefined);
      onChange(result.step);
    } else {
      setProblem(result.problem);
      onProblem(result.problem);
    }
  };

  const patch = (changes: Partial<StepDraft>): void => {
    apply({ ...draftRef.current, ...changes });
  };

  const currentKind = kindFor(draft);
  const slotId = draft.on === "" ? (devices[0]?.id ?? "") : draft.on;

  const textField = (
    label: string,
    value: string,
    key: keyof StepDraft,
    placeholder?: string,
  ): ReactNode => (
    <label className="mac-field">
      <span>{label}</span>
      <input
        className="input"
        type="text"
        defaultValue={value}
        placeholder={placeholder}
        onChange={(event) => patch({ [key]: event.target.value })}
      />
    </label>
  );

  const numberField = (
    label: string,
    value: string,
    key: keyof StepDraft,
    min: number,
    max: number,
    stepBy = 1,
    placeholder?: string,
  ): ReactNode => (
    <label className="mac-field">
      <span>{label}</span>
      <input
        className="input"
        type="number"
        min={min}
        max={max}
        step={stepBy}
        defaultValue={value}
        placeholder={placeholder}
        onChange={(event) => patch({ [key]: event.target.value })}
      />
    </label>
  );

  const selectField = (
    label: string,
    value: string,
    key: keyof StepDraft,
    options: readonly { readonly value: string; readonly label: string }[],
  ): ReactNode => (
    <label className="mac-field">
      <span>{label}</span>
      <select
        className="input"
        defaultValue={value}
        onChange={(event) => {
          const next = event.target.value;
          if (key === "on") apply({ ...draftRef.current, on: next });
          else patch({ [key]: next });
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );

  const roleField = (label = "Role"): ReactNode =>
    selectField(label, draft.role, "role", roleChoices(draft.role));

  const phoneExtraTargetFields = (
    <div className="mac-field-grid">
      {roleField()}
      {textField("Description", draft.desc, "desc", "Content description")}
      {textField("Resource id", draft.resourceId, "resourceId", "com.example:id/save")}
      {textField("Class", draft.className, "className", "android.widget.Button")}
    </div>
  );

  const phoneTargetPrimary =
    currentKind === "phone" ? (
      <div className="mac-field-grid">
        {textField("Name", draft.name, "name", "Search")}
        {textField("Text", draft.targetText, "targetText", "Visible text")}
      </div>
    ) : (
      <div className="mac-field-grid">
        {textField("What", draft.name, "name", "Search")}
        {roleField()}
      </div>
    );

  const actionField =
    currentKind === "browser" ? null : selectField("Action", draft.how, "how", howOptions(currentKind, draft.how));

  let primary: ReactNode = null;
  switch (step.kind) {
    case "tap":
      primary = (
        <>
          {phoneTargetPrimary}
          {actionField}
        </>
      );
      break;
    case "fill":
      primary = (
        <>
          {phoneTargetPrimary}
          <label className="mac-field">
            <span>Text</span>
            <textarea
              className="input mac-textarea"
              rows={2}
              defaultValue={draft.text}
              placeholder="Text or {{blank}}"
              onChange={(event) => patch({ text: event.target.value })}
            />
          </label>
        </>
      );
      break;
    case "select":
      primary = (
        <>
          {phoneTargetPrimary}
          {textField("Option", draft.option, "option", "The entry to choose")}
        </>
      );
      break;
    case "wait_for_element":
      primary = phoneTargetPrimary;
      break;
    case "assert":
      primary = (
        <>
          {phoneTargetPrimary}
          {textField("Text to check for", draft.text, "text", "Visible text")}
        </>
      );
      break;
    case "type":
      primary = (
        <label className="mac-field">
          <span>Text</span>
          <textarea
            className="input mac-textarea"
            rows={2}
            defaultValue={draft.text}
            onChange={(event) => patch({ text: event.target.value })}
          />
        </label>
      );
      break;
    case "checkpoint":
      primary = textField("Text", draft.text, "text", "Text the screen shows");
      break;
    case "voice":
      primary = textField("Say out loud", draft.text, "text", "Hey Google, open settings");
      break;
    case "key":
      primary = (
        <>
          {selectField(
            "Key",
            draft.key,
            "key",
            keyOptions(draft.key).map((key) => ({ value: key, label: key })),
          )}
          <div className="mac-modifiers">
            <label className="mac-check">
              <input type="checkbox" defaultChecked={draft.alt} onChange={(event) => patch({ alt: event.target.checked })} />
              Alt
            </label>
            <label className="mac-check">
              <input type="checkbox" defaultChecked={draft.ctrl} onChange={(event) => patch({ ctrl: event.target.checked })} />
              Ctrl
            </label>
            <label className="mac-check">
              <input type="checkbox" defaultChecked={draft.shift} onChange={(event) => patch({ shift: event.target.checked })} />
              Shift
            </label>
          </div>
        </>
      );
      break;
    case "wait":
      primary = numberField("Wait (ms)", draft.ms, "ms", 1, 60_000, 100);
      break;
    case "launch_app":
      primary = textField("Package", draft.packageName, "packageName", "com.example.app");
      break;
    case "scroll":
      primary = (
        <div className="mac-field-grid">
          {selectField("Direction", draft.direction, "direction", [
            { value: "up", label: "Up" },
            { value: "down", label: "Down" },
            { value: "left", label: "Left" },
            { value: "right", label: "Right" },
          ])}
          {numberField("Amount", draft.amount, "amount", 0.1, 20, 0.1)}
        </div>
      );
      break;
    case "open":
      primary = textField("What", draft.what, "what", "https://example.com or com.example.app");
      break;
    case "helper":
      primary = (
        <>
          {textField("Do", draft.do, "do", "Action of the helper")}
          {textField("When", draft.when, "when", "When it shows (optional)")}
        </>
      );
      break;
    case "goal":
      primary = (
        <>
          {textField("Goal", draft.goal, "goal", "Open the settings")}
          {textField("Done when", draft.doneWhen, "doneWhen", "Settings are on screen")}
        </>
      );
      break;
    case "go_to":
      primary = textField("Place", draft.place, "place", "Home");
      break;
    case "photo":
      primary = (
        <div className="mac-field-grid">
          {selectField("Camera", draft.camera, "camera", [
            { value: "back", label: "Back" },
            { value: "front", label: "Front" },
          ])}
          {textField("Lens", draft.lens, "lens", "auto or 5x")}
        </div>
      );
      break;
    case "macro":
      primary = textField("Macro", draft.macro, "macro", "Name of the macro to run");
      break;
    case "press":
      primary =
        currentKind === "phone"
          ? selectField(
              "Key",
              draft.key,
              "key",
              keyOptions(draft.key).map((key) => ({ value: key, label: key })),
            )
          : textField("Key", draft.key, "key", "Enter");
      break;
    case "swipe":
      primary = (
        <>
          <div className="mac-field-grid">
            {numberField("From X %", draft.fromX, "fromX", 0, 100, 0.1)}
            {numberField("From Y %", draft.fromY, "fromY", 0, 100, 0.1)}
          </div>
          <div className="mac-field-grid">
            {numberField("To X %", draft.toX, "toX", 0, 100, 0.1)}
            {numberField("To Y %", draft.toY, "toY", 0, 100, 0.1)}
          </div>
          {numberField("Duration (ms)", draft.durationMs, "durationMs", 50, 10_000, 50)}
        </>
      );
      break;
    case "game":
      primary = textField("Package", draft.packageName, "packageName", "com.example.game");
      break;
  }

  const phoneTargetStep = currentKind === "phone" && TARGET_STEPS.has(step.kind);

  const movesEditor = (
    <div className="mac-moves">
      <div className="mac-field-heading">Moves</div>
      {moves.map((move, index) => (
        <div className="mac-move" key={index}>
          <label className="mac-field">
            <span>Control</span>
            <input
              className="input"
              type="text"
              value={move.control}
              onChange={(event) => {
                const next = moves.map((item, position) =>
                  position === index ? { ...item, control: event.target.value } : item,
                );
                setMoves(next);
                patch({ moves: next });
              }}
            />
          </label>
          <label className="mac-field">
            <span>Direction</span>
            <select
              className="input"
              value={move.direction}
              onChange={(event) => {
                const next = moves.map((item, position) =>
                  position === index ? { ...item, direction: event.target.value } : item,
                );
                setMoves(next);
                patch({ moves: next });
              }}
            >
              <option value="">None</option>
              {GAME_PLAY_DIRECTIONS.map((direction) => (
                <option key={direction} value={direction}>
                  {direction.replace("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <div className="mac-field-grid">
            <label className="mac-field">
              <span>Hold ms</span>
              <input
                className="input"
                type="number"
                min={30}
                max={30_000}
                value={move.holdMs}
                onChange={(event) => {
                  const next = moves.map((item, position) =>
                    position === index ? { ...item, holdMs: event.target.value } : item,
                  );
                  setMoves(next);
                  patch({ moves: next });
                }}
              />
            </label>
            <label className="mac-field">
              <span>Start ms</span>
              <input
                className="input"
                type="number"
                min={0}
                max={30_000}
                value={move.startMs}
                onChange={(event) => {
                  const next = moves.map((item, position) =>
                    position === index ? { ...item, startMs: event.target.value } : item,
                  );
                  setMoves(next);
                  patch({ moves: next });
                }}
              />
            </label>
          </div>
          <button
            type="button"
            className="btn xs"
            aria-label={`Remove move ${index + 1}`}
            onClick={() => {
              const next = moves.filter((_item, position) => position !== index);
              setMoves(next);
              patch({ moves: next });
            }}
          >
            Remove move
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn xs"
        disabled={moves.length >= 20}
        onClick={() => {
          const next = [...moves, { control: "A", direction: "", holdMs: "", startMs: "" }];
          setMoves(next);
          patch({ moves: next });
        }}
      >
        Add move
      </button>
    </div>
  );

  return (
    <div className="mac-step-fields">
      {primary}
      <details className="mac-details mac-more">
        <summary>More</summary>
        <div className="mac-more-body">
          {phoneTargetStep && (
            <div className="mac-target">
              <div className="mac-field-heading">More about the element</div>
              {phoneExtraTargetFields}
            </div>
          )}
          {currentKind === "phone" && step.kind === "tap" && (
            <div className="mac-target">
              <div className="mac-field-heading">Position</div>
              <div className="mac-field-grid">
                {numberField("X %", draft.posX, "posX", 0, 100, 0.1, "50")}
                {numberField("Y %", draft.posY, "posY", 0, 100, 0.1, "50")}
              </div>
              <label className="mac-check">
                <input
                  type="checkbox"
                  defaultChecked={draft.allowPositionFallback}
                  onChange={(event) => patch({ allowPositionFallback: event.target.checked })}
                />
                Use the position when the element is missing
              </label>
            </div>
          )}
          {currentKind === "phone" && step.kind === "swipe" && (
            <div className="mac-target">
              <div className="mac-field-heading">Start from an element (optional)</div>
              <div className="mac-field-grid">
                {textField("Name", draft.name, "name", "Search")}
                {textField("Text", draft.targetText, "targetText", "Visible text")}
                {roleField()}
                {textField("Description", draft.desc, "desc", "Content description")}
                {textField("Resource id", draft.resourceId, "resourceId", "com.example:id/save")}
                {textField("Class", draft.className, "className", "android.widget.Button")}
              </div>
              <label className="mac-check">
                <input
                  type="checkbox"
                  defaultChecked={draft.allowPositionFallback}
                  onChange={(event) => patch({ allowPositionFallback: event.target.checked })}
                />
                Use the position when the element is missing
              </label>
            </div>
          )}
          {currentKind === "phone" && step.kind === "game" && movesEditor}
          {devices.length > 1 && (
            <div className="mac-field-grid">
              {selectField(
                "Device",
                slotId,
                "on",
                devices.map((slot) => ({ value: slot.id, label: `${slot.id} · ${MACRO_KIND_LABELS[slot.kind]}` })),
              )}
            </div>
          )}
          <div className="mac-field-grid">
            {numberField("Retries", draft.retries, "retries", 0, 10, 1, "0")}
            {numberField("Time limit (ms)", draft.timeoutMs, "timeoutMs", 1, 300_000, 100, "Default")}
          </div>
        </div>
      </details>
      {problem !== undefined && (
        <p className="mac-field-problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
