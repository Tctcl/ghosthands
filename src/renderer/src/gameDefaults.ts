import {
  GAME_CONTROL_LABELS,
  nextGameControlId,
  type GameActivationBinding,
  type GameControl,
  type GameControlKind,
  type GameDirection,
  type GameJoystickBinding,
  type GamePoint,
} from "../../shared/games.js";

function clampPosition(value: number): number {
  return Math.min(0.95, Math.max(0.05, Math.round(value * 1000) / 1000));
}

function usedKeyCodes(controls: readonly GameControl[]): Set<string> {
  const used = new Set<string>();
  for (const control of controls) {
    for (const binding of control.bindings) {
      if (binding.type === "key") used.add(binding.code);
    }
  }
  return used;
}

function freeKey(controls: readonly GameControl[], candidates: readonly string[]): string {
  const used = usedKeyCodes(controls);
  return candidates.find((code) => !used.has(code)) ?? candidates[0] ?? "KeyJ";
}

function labelFor(kind: GameControlKind, controls: readonly GameControl[]): string {
  const base = GAME_CONTROL_LABELS[kind];
  const count = controls.filter((control) => control.kind === kind).length;
  return count === 0 ? base : `${base} ${count + 1}`;
}

function staggeredPosition(kind: GameControlKind, controls: readonly GameControl[]): GamePoint {
  const bases: Readonly<Record<GameControlKind, GamePoint>> = {
    joystick: { x: 0.22, y: 0.72 },
    tap: { x: 0.78, y: 0.72 },
    repeat_tap: { x: 0.78, y: 0.35 },
    swipe: { x: 0.5, y: 0.6 },
    mouse_look: { x: 0.5, y: 0.5 },
  };
  const base = bases[kind];
  const count = controls.filter((control) => control.kind === kind).length;
  const shift = (count % 4) * 0.04;
  return { x: clampPosition(base.x + shift), y: clampPosition(base.y + shift) };
}

function defaultJoystickBindings(controls: readonly GameControl[]): GameJoystickBinding[] {
  const used = usedKeyCodes(controls);
  const wasd: readonly (readonly [string, GameDirection])[] = [
    ["KeyW", "up"],
    ["KeyA", "left"],
    ["KeyS", "down"],
    ["KeyD", "right"],
  ];
  const arrows: readonly (readonly [string, GameDirection])[] = [
    ["ArrowUp", "up"],
    ["ArrowLeft", "left"],
    ["ArrowDown", "down"],
    ["ArrowRight", "right"],
  ];
  let keys: readonly (readonly [string, GameDirection])[];
  if (wasd.every(([code]) => !used.has(code))) {
    keys = wasd;
  } else if (arrows.every(([code]) => !used.has(code))) {
    keys = arrows;
  } else {
    keys = [[freeKey(controls, ["KeyI", "KeyJ", "KeyK", "KeyL"]), "up"]];
  }
  const bindings: GameJoystickBinding[] = keys.map(([code, direction]) => ({ type: "key", code, direction }));
  bindings.push(
    { type: "gamepad_axis", index: 0, role: "x", invert: false },
    { type: "gamepad_axis", index: 1, role: "y", invert: false },
  );
  return bindings;
}

/** A new control of the given kind with a free id, a default position and starter bindings. */
export function createDefaultControl(kind: GameControlKind, controls: readonly GameControl[]): GameControl {
  const id = nextGameControlId(controls, kind);
  const label = labelFor(kind, controls);
  const position = staggeredPosition(kind, controls);
  const bindingFor = (candidates: readonly string[]): GameActivationBinding[] => [
    { type: "key", code: freeKey(controls, candidates) },
  ];
  switch (kind) {
    case "tap":
      return { id, label, kind, position, bindings: bindingFor(["KeyJ", "KeyK", "KeyL", "KeyU", "Space"]) };
    case "repeat_tap":
      return {
        id,
        label,
        kind,
        position,
        intervalMs: 120,
        bindings: bindingFor(["KeyK", "KeyL", "KeyO", "KeyP", "Semicolon"]),
      };
    case "swipe":
      return {
        id,
        label,
        kind,
        position,
        to: { x: position.x, y: clampPosition(position.y - 0.15) },
        durationMs: 300,
        bindings: bindingFor(["KeyQ", "KeyE", "KeyR", "KeyZ", "KeyX"]),
      };
    case "mouse_look":
      return {
        id,
        label,
        kind,
        position,
        sensitivity: 1,
        maxRadius: 0.18,
        bindings: bindingFor(["KeyM", "AltLeft", "ShiftLeft"]),
      };
    case "joystick":
      return { id, label, kind, position, radius: 0.12, deadZone: 0.12, bindings: defaultJoystickBindings(controls) };
  }
}
