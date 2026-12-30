import { describeGameMoves } from "../../../shared/game-play.js";
import { formatMacroTarget, macroStepSchema, type MacroStep } from "../../../shared/macros.js";
import { keyStepLabel, macroStepInstruction } from "../../../shared/rescue.js";

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

/** Plain-words description of one macro step for the editor. */
export function describeMacroStep(step: MacroStep): string {
  switch (step.kind) {
    case "tap": {
      const where =
        step.target !== undefined
          ? formatMacroTarget(step.target)
          : step.position === undefined
            ? "the screen"
            : `at ${percent(step.position.x)}, ${percent(step.position.y)}`;
      return `Tap ${where}`;
    }
    case "swipe": {
      const from =
        step.target === undefined
          ? `${percent(step.from.x)}, ${percent(step.from.y)}`
          : formatMacroTarget(step.target);
      return `Swipe from ${from} to ${percent(step.to.x)}, ${percent(step.to.y)} (${step.durationMs} ms)`;
    }
    case "type": {
      const shown = step.text.length > 40 ? `${step.text.slice(0, 39)}…` : step.text;
      return `Type ${JSON.stringify(shown)}`;
    }
    case "key":
      return `Press ${keyStepLabel(step.key, step.modifiers)}`;
    case "wait":
      return `Wait ${step.ms} ms`;
    case "launch_app":
      return `Open ${step.package}`;
    case "checkpoint": {
      const shown = step.text.length > 60 ? `${step.text.slice(0, 59)}…` : step.text;
      return `Check for ${JSON.stringify(shown)}`;
    }
    case "voice": {
      const shown = step.text.length > 60 ? `${step.text.slice(0, 59)}…` : step.text;
      return `Say ${JSON.stringify(shown)}`;
    }
    case "wait_for_element":
      return `Wait for element ${formatMacroTarget(step.target)}`;
    case "assert": {
      const parts: string[] = [];
      if (step.target !== undefined) parts.push(`element ${formatMacroTarget(step.target)} is present`);
      if (step.text !== undefined) parts.push(`text ${JSON.stringify(step.text)} is visible`);
      return `Assert ${parts.join(" and ")}`;
    }
    case "game":
      return `Game controls: ${describeGameMoves(step.moves)}`;
    default:
      return macroStepInstruction(step).replace(/\.$/, "");
  }
}

/**
 * Edits a macro's steps: reorder, delete, wait times, retries, step timeout and whether
 * a target step may fall back to its stored position. Used for both the recorder's
 * draft and saved macros.
 */
export function StepEditor({
  steps,
  onChange,
  disabled = false,
}: {
  steps: readonly MacroStep[];
  onChange: (steps: readonly MacroStep[]) => void;
  disabled?: boolean;
}) {
  const move = (index: number, offset: -1 | 1): void => {
    const target = index + offset;
    if (target < 0 || target >= steps.length) return;
    const next = [...steps];
    const current = next[index];
    const other = next[target];
    if (current === undefined || other === undefined) return;
    next[index] = other;
    next[target] = current;
    onChange(next);
  };

  const remove = (index: number): void => {
    onChange(steps.filter((_step, i) => i !== index));
  };

  const updateStep = (index: number, patch: Readonly<Record<string, unknown>>): void => {
    const step = steps[index];
    if (step === undefined) return;
    const parsed = macroStepSchema.safeParse({ ...step, ...patch });
    if (!parsed.success) return;
    const next = [...steps];
    next[index] = parsed.data;
    onChange(next);
  };

  const setWait = (index: number, raw: string): void => {
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    updateStep(index, { ms: Math.min(60_000, Math.max(1, Math.round(value))) });
  };

  const setRetries = (index: number, raw: string): void => {
    if (raw.trim() === "") {
      updateStep(index, { retries: undefined });
      return;
    }
    const value = Number(raw);
    if (Number.isInteger(value) && value >= 0 && value <= 10) updateStep(index, { retries: value });
  };

  const setTimeoutMs = (index: number, raw: string): void => {
    if (raw.trim() === "") {
      updateStep(index, { timeoutMs: undefined });
      return;
    }
    const value = Number(raw);
    if (Number.isInteger(value) && value >= 1 && value <= 300_000) updateStep(index, { timeoutMs: value });
  };

  if (steps.length === 0) {
    return <p className="small muted macro-empty">No steps yet. Start recording and use the phone's screen.</p>;
  }

  return (
    <div className="step-editor">
      <ol className="macro-steps">
        {steps.map((step, index) => (
          <li key={`${index}-${step.kind}`} className="macro-step">
            <span className="small muted macro-step-number">{index + 1}</span>
            <span className="small macro-step-text">
              {step.kind === "wait" ? (
                <span className="macro-wait-row">
                  Wait{" "}
                  <input
                    className="macro-input macro-number"
                    type="number"
                    min={1}
                    max={60_000}
                    step={100}
                    value={step.ms}
                    disabled={disabled}
                    aria-label={`Wait time for step ${index + 1} in milliseconds`}
                    onChange={(event) => setWait(index, event.target.value)}
                  />{" "}
                  ms
                </span>
              ) : (
                describeMacroStep(step)
              )}
            </span>
            <span className="macro-step-actions">
              <button
                type="button"
                className="button compact"
                disabled={disabled || index === 0}
                aria-label={`Move step ${index + 1} up`}
                onClick={() => move(index, -1)}
              >
                Up
              </button>
              <button
                type="button"
                className="button compact"
                disabled={disabled || index === steps.length - 1}
                aria-label={`Move step ${index + 1} down`}
                onClick={() => move(index, 1)}
              >
                Down
              </button>
              <button
                type="button"
                className="link-button danger"
                disabled={disabled}
                aria-label={`Delete step ${index + 1}`}
                onClick={() => remove(index)}
              >
                Delete
              </button>
            </span>
            <span className="macro-step-options">
              <label className="small macro-option">
                Retries
                <input
                  className="macro-input macro-number"
                  type="number"
                  min={0}
                  max={10}
                  value={step.retries ?? ""}
                  placeholder="0"
                  disabled={disabled}
                  aria-label={`Retries for step ${index + 1}`}
                  onChange={(event) => setRetries(index, event.target.value)}
                />
              </label>
              <label className="small macro-option">
                Timeout ms
                <input
                  className="macro-input macro-number"
                  type="number"
                  min={1}
                  max={300_000}
                  value={step.timeoutMs ?? ""}
                  placeholder="default"
                  disabled={disabled}
                  aria-label={`Timeout for step ${index + 1} in milliseconds`}
                  onChange={(event) => setTimeoutMs(index, event.target.value)}
                />
              </label>
              {(step.kind === "tap" || step.kind === "swipe") && step.target !== undefined && (
                <label className="small macro-option">
                  <input
                    type="checkbox"
                    checked={step.allowPositionFallback === true}
                    disabled={disabled}
                    onChange={(event) => updateStep(index, { allowPositionFallback: event.target.checked })}
                  />
                  Use position if the element is missing
                </label>
              )}
            </span>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="button compact"
        disabled={disabled || steps.length >= 200}
        onClick={() => onChange([...steps, { kind: "wait", ms: 500 }])}
      >
        Add wait
      </button>
    </div>
  );
}
