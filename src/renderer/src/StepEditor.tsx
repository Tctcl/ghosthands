import type { MacroStep, MacroTarget } from "../../shared/macros.js";
import { keyStepLabel } from "../../shared/rescue.js";

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function describeTarget(target: MacroTarget): string {
  if (target.resourceId !== undefined) return `id ${target.resourceId}`;
  if (target.text !== undefined) return `text ${JSON.stringify(target.text)}`;
  if (target.desc !== undefined) return `description ${JSON.stringify(target.desc)}`;
  if (target.className !== undefined) return `class ${target.className}`;
  return "element";
}

/** Plain-words description of one macro step for the editor. */
export function describeMacroStep(step: MacroStep): string {
  switch (step.kind) {
    case "tap": {
      const where = step.target === undefined ? `at ${percent(step.position.x)}, ${percent(step.position.y)}` : describeTarget(step.target);
      return `Tap ${where}`;
    }
    case "swipe": {
      const from = step.target === undefined ? `${percent(step.from.x)}, ${percent(step.from.y)}` : describeTarget(step.target);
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
  }
}

/**
 * Edits a macro's steps: reorder, delete, and change wait times. Used for both
 * the recorder's draft and saved macros.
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

  const setWait = (index: number, raw: string): void => {
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    const ms = Math.min(60_000, Math.max(1, Math.round(value)));
    const step = steps[index];
    if (step?.kind !== "wait") return;
    const next = [...steps];
    next[index] = { kind: "wait", ms };
    onChange(next);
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
