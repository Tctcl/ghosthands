import { useEffect, useRef, useState } from "react";
import {
  GAME_DIRECTIONS,
  formatGameBinding,
  gameKeyCodeSchema,
  type GameActivationBinding,
  type GameControl,
  type GameDirection,
  type GameJoystickBinding,
} from "../../shared/games.js";

type CaptureType = "key" | "button" | "axis";

interface Capture {
  readonly type: CaptureType;
  readonly direction: GameDirection;
  readonly axisRole: "x" | "y";
  readonly invert: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sameBinding(a: GameActivationBinding | GameJoystickBinding, b: GameActivationBinding | GameJoystickBinding): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function addKeyBinding(control: GameControl, rawCode: string, direction: GameDirection): GameControl {
  const code = gameKeyCodeSchema.safeParse(rawCode);
  if (!code.success) return control;
  if (control.kind === "joystick") {
    const binding: GameJoystickBinding = { type: "key", code: code.data, direction };
    if (control.bindings.length >= 8 || control.bindings.some((item) => sameBinding(item, binding))) {
      return control;
    }
    return { ...control, bindings: [...control.bindings, binding] };
  }
  const binding: GameActivationBinding = { type: "key", code: code.data };
  if (control.bindings.length >= 8 || control.bindings.some((item) => sameBinding(item, binding))) {
    return control;
  }
  return { ...control, bindings: [...control.bindings, binding] };
}

function addButtonBinding(control: GameControl, index: number, direction: GameDirection): GameControl {
  if (control.kind === "joystick") {
    const binding: GameJoystickBinding = { type: "gamepad_button", index, direction };
    if (control.bindings.length >= 8 || control.bindings.some((item) => sameBinding(item, binding))) {
      return control;
    }
    return { ...control, bindings: [...control.bindings, binding] };
  }
  const binding: GameActivationBinding = { type: "gamepad_button", index };
  if (control.bindings.length >= 8 || control.bindings.some((item) => sameBinding(item, binding))) {
    return control;
  }
  return { ...control, bindings: [...control.bindings, binding] };
}

function addAxisBinding(
  control: GameControl,
  index: number,
  value: number,
  axisRole: "x" | "y",
  invert: boolean,
): GameControl {
  if (control.kind === "joystick") {
    const binding: GameJoystickBinding = { type: "gamepad_axis", index, role: axisRole, invert };
    if (control.bindings.length >= 8 || control.bindings.some((item) => sameBinding(item, binding))) {
      return control;
    }
    return { ...control, bindings: [...control.bindings, binding] };
  }
  const binding: GameActivationBinding = {
    type: "gamepad_axis",
    index,
    direction: value < 0 ? "negative" : "positive",
  };
  if (control.bindings.length >= 8 || control.bindings.some((item) => sameBinding(item, binding))) {
    return control;
  }
  return { ...control, bindings: [...control.bindings, binding] };
}

function removeBinding(control: GameControl, index: number): GameControl {
  switch (control.kind) {
    case "joystick":
      return { ...control, bindings: control.bindings.filter((_, at) => at !== index) };
    case "tap":
      return { ...control, bindings: control.bindings.filter((_, at) => at !== index) };
    case "repeat_tap":
      return { ...control, bindings: control.bindings.filter((_, at) => at !== index) };
    case "swipe":
      return { ...control, bindings: control.bindings.filter((_, at) => at !== index) };
    case "mouse_look":
      return { ...control, bindings: control.bindings.filter((_, at) => at !== index) };
  }
}

function withLabel(control: GameControl, label: string): GameControl {
  switch (control.kind) {
    case "joystick":
      return { ...control, label };
    case "tap":
      return { ...control, label };
    case "repeat_tap":
      return { ...control, label };
    case "swipe":
      return { ...control, label };
    case "mouse_look":
      return { ...control, label };
  }
}

/** Editor for one selected game control: name, bindings and kind-specific tuning. */
export function GameControlEditor({
  control,
  onChange,
  onRemove,
}: {
  control: GameControl;
  onChange: (control: GameControl) => void;
  onRemove: () => void;
}) {
  const [capture, setCapture] = useState<Capture>();
  const [direction, setDirection] = useState<GameDirection>("up");
  const [axisRole, setAxisRole] = useState<"x" | "y">("x");
  const [invertAxis, setInvertAxis] = useState(false);
  const controlRef = useRef(control);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    controlRef.current = control;
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    if (capture === undefined) return;
    if (capture.type === "key") {
      const onKeyDown = (event: KeyboardEvent): void => {
        if (event.repeat) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.code === "Escape") {
          setCapture(undefined);
          return;
        }
        onChangeRef.current(addKeyBinding(controlRef.current, event.code, capture.direction));
        setCapture(undefined);
      };
      window.addEventListener("keydown", onKeyDown, true);
      return () => window.removeEventListener("keydown", onKeyDown, true);
    }

    let frame = 0;
    let cancelled = false;
    let primed = false;
    const previousButtons = new Map<number, boolean>();
    const previousAxes = new Map<number, number>();
    const tick = (): void => {
      if (cancelled) return;
      const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
      const pad = [...pads].find((candidate) => candidate !== null && candidate.connected);
      if (pad !== null && pad !== undefined) {
        if (!primed) {
          pad.buttons.forEach((button, index) => {
            previousButtons.set(index, button.pressed || button.value > 0.5);
          });
          pad.axes.forEach((value, index) => previousAxes.set(index, value));
          primed = true;
        } else if (capture.type === "button") {
          for (let index = 0; index < pad.buttons.length; index += 1) {
            const button = pad.buttons[index];
            if (button === undefined) continue;
            const active = button.pressed || button.value > 0.5;
            const was = previousButtons.get(index) ?? false;
            previousButtons.set(index, active);
            if (active && !was) {
              onChangeRef.current(addButtonBinding(controlRef.current, index, capture.direction));
              setCapture(undefined);
              return;
            }
          }
        } else {
          for (let index = 0; index < pad.axes.length; index += 1) {
            const value = pad.axes[index] ?? 0;
            const was = previousAxes.get(index) ?? 0;
            previousAxes.set(index, value);
            if (Math.abs(value) > 0.6 && Math.abs(was) <= 0.5) {
              onChangeRef.current(
                addAxisBinding(controlRef.current, index, value, capture.axisRole, capture.invert),
              );
              setCapture(undefined);
              return;
            }
          }
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [capture]);

  const captureText =
    capture === undefined
      ? undefined
      : capture.type === "key"
        ? "Press a key. Esc cancels."
        : capture.type === "button"
          ? "Press a gamepad button. If no gamepad is connected, connect one and try again."
          : "Move a gamepad axis or stick. If no gamepad is connected, connect one and try again.";

  return (
    <section className="games-section" aria-label="Selected control">
      <div className="games-head">
        <h3 className="tile-title">Selected control</h3>
        <button type="button" className="link-button danger" onClick={onRemove}>
          Remove control
        </button>
      </div>

      <label className="games-field small">
        Control name
        <input
          type="text"
          value={control.label}
          maxLength={80}
          onChange={(event) => onChange(withLabel(control, event.target.value))}
        />
      </label>
      <p className="small muted games-note">
        Position: {Math.round(control.position.x * 100)}% across, {Math.round(control.position.y * 100)}% down.
        Drag it on the screen to move it.
      </p>

      <div className="section-head">
        <span className="label">Bindings</span>
        <span className="small muted">{control.bindings.length} of 8</span>
      </div>
      {control.kind === "joystick" && (
        <div className="games-field-row">
          <label className="games-field small">
            Direction
            <select
              value={direction}
              onChange={(event) => {
                const next = event.target.value;
                if (next === "up" || next === "down" || next === "left" || next === "right") setDirection(next);
              }}
            >
              {GAME_DIRECTIONS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="games-field small">
            Axis role
            <select
              value={axisRole}
              onChange={(event) => setAxisRole(event.target.value === "y" ? "y" : "x")}
            >
              <option value="x">X</option>
              <option value="y">Y</option>
            </select>
          </label>
          <label className="games-actions small">
            <input
              type="checkbox"
              checked={invertAxis}
              onChange={(event) => setInvertAxis(event.target.checked)}
            />
            Invert axis
          </label>
        </div>
      )}

      {control.bindings.length === 0 ? (
        <p className="small error-text">Add at least one binding before saving.</p>
      ) : (
        <ul className="games-binding-list">
          {control.bindings.map((binding, index) => (
            <li key={`${JSON.stringify(binding)}-${index}`} className="games-binding-row">
              <span className="small">{formatGameBinding(binding)}</span>
              <button type="button" className="link-button danger" onClick={() => onChange(removeBinding(control, index))}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      {captureText !== undefined ? (
        <div className="games-form">
          <p className="small" role="status">
            {captureText}
          </p>
          <div className="games-actions">
            <button type="button" className="button compact" onClick={() => setCapture(undefined)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="games-actions">
          <button
            type="button"
            className="button compact"
            onClick={() => setCapture({ type: "key", direction, axisRole, invert: invertAxis })}
          >
            Bind key
          </button>
          <button
            type="button"
            className="button compact"
            onClick={() => setCapture({ type: "button", direction, axisRole, invert: invertAxis })}
          >
            Bind gamepad button
          </button>
          <button
            type="button"
            className="button compact"
            onClick={() => setCapture({ type: "axis", direction, axisRole, invert: invertAxis })}
          >
            Bind gamepad axis
          </button>
        </div>
      )}

      {control.kind === "joystick" && (
        <>
          <div className="games-field-row">
            <label className="games-field small">
              Radius (%)
              <input
                type="number"
                min={3}
                max={40}
                step={1}
                value={Math.round(control.radius * 100)}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isFinite(value)) onChange({ ...control, radius: clamp(value / 100, 0.03, 0.4) });
                }}
              />
            </label>
            <label className="games-field small">
              Dead zone (%)
              <input
                type="number"
                min={0}
                max={50}
                step={1}
                value={Math.round(control.deadZone * 100)}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isFinite(value)) onChange({ ...control, deadZone: clamp(value / 100, 0, 0.5) });
                }}
              />
            </label>
          </div>
          <p className="small muted games-note">
            Bound keys and the gamepad stick drive a held touch inside this circle.
          </p>
        </>
      )}

      {control.kind === "repeat_tap" && (
        <label className="games-field small">
          Repeat every (ms)
          <input
            type="number"
            min={30}
            max={2000}
            step={10}
            value={control.intervalMs}
            onChange={(event) => {
              const value = Number(event.target.value);
              if (Number.isFinite(value)) {
                onChange({ ...control, intervalMs: Math.round(clamp(value, 30, 2000)) });
              }
            }}
          />
        </label>
      )}

      {control.kind === "swipe" && (
        <>
          <div className="games-field-row">
            <label className="games-field small">
              Duration (ms)
              <input
                type="number"
                min={30}
                max={5000}
                step={10}
                value={control.durationMs}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isFinite(value)) {
                    onChange({ ...control, durationMs: Math.round(clamp(value, 30, 5000)) });
                  }
                }}
              />
            </label>
            <label className="games-field small">
              End x (%)
              <input
                type="number"
                min={0}
                max={100}
                step={1}
                value={Math.round(control.to.x * 100)}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isFinite(value)) {
                    onChange({ ...control, to: { x: clamp(value / 100, 0, 1), y: control.to.y } });
                  }
                }}
              />
            </label>
            <label className="games-field small">
              End y (%)
              <input
                type="number"
                min={0}
                max={100}
                step={1}
                value={Math.round(control.to.y * 100)}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isFinite(value)) {
                    onChange({ ...control, to: { x: control.to.x, y: clamp(value / 100, 0, 1) } });
                  }
                }}
              />
            </label>
          </div>
          <p className="small muted games-note">Drag the circle on the screen to move the swipe's end point.</p>
        </>
      )}

      {control.kind === "mouse_look" && (
        <>
          <div className="games-field-row">
            <label className="games-field small">
              Sensitivity
              <input
                type="number"
                min={0.1}
                max={10}
                step={0.1}
                value={control.sensitivity}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isFinite(value)) onChange({ ...control, sensitivity: clamp(value, 0.1, 10) });
                }}
              />
            </label>
            <label className="games-field small">
              Range (%)
              <input
                type="number"
                min={3}
                max={40}
                step={1}
                value={Math.round(control.maxRadius * 100)}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isFinite(value)) onChange({ ...control, maxRadius: clamp(value / 100, 0.03, 0.4) });
                }}
              />
            </label>
          </div>
          <p className="small muted games-note">
            In Play, click the screen to lock the mouse. Esc or the bound key releases pointer lock.
          </p>
        </>
      )}
    </section>
  );
}
