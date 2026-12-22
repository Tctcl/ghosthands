import { z } from "zod";
import type { Point, Size } from "./geometry.js";
import { deviceOrientationSchema } from "./orientation.js";

/** Version written into every game profile file. */
export const GAME_PROFILE_SCHEMA_VERSION = 1 as const;

export const GAME_CONTROL_KINDS = ["tap", "joystick", "swipe", "mouse_look", "repeat_tap"] as const;
export type GameControlKind = (typeof GAME_CONTROL_KINDS)[number];

export const GAME_CONTROL_LABELS: Readonly<Record<GameControlKind, string>> = {
  tap: "Tap point",
  joystick: "Joystick",
  swipe: "Swipe",
  mouse_look: "Mouse look",
  repeat_tap: "Repeat tap",
};

export const GAME_DIRECTIONS = ["up", "down", "left", "right"] as const;
export type GameDirection = (typeof GAME_DIRECTIONS)[number];

/** An Android package name such as com.example.game. */
export const gamePackageSchema = z
  .string()
  .regex(/^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/, "a package name such as com.example.game");

export const gameControlIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, "an id of letters, digits, hyphens or underscores, at most 64 characters.");

/** A position on the screen as a fraction from 0 to 1. */
export const gamePointSchema = z
  .object({
    x: z.number().finite().min(0).max(1),
    y: z.number().finite().min(0).max(1),
  })
  .strict();
export type GamePoint = z.infer<typeof gamePointSchema>;

/** Browser KeyboardEvent.code values such as KeyW, Space or ArrowUp. */
export const gameKeyCodeSchema = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9]{0,31}$/, "a key code such as KeyW or Space");

const gameLabelSchema = z.string().trim().min(1).max(80);

const keyActivationBindingSchema = z.object({ type: z.literal("key"), code: gameKeyCodeSchema }).strict();
const buttonActivationBindingSchema = z
  .object({
    type: z.literal("gamepad_button"),
    index: z.number().int().min(0).max(31),
  })
  .strict();
const axisActivationBindingSchema = z
  .object({
    type: z.literal("gamepad_axis"),
    index: z.number().int().min(0).max(7),
    direction: z.enum(["positive", "negative"]),
  })
  .strict();

export const gameActivationBindingSchema = z.discriminatedUnion("type", [
  keyActivationBindingSchema,
  buttonActivationBindingSchema,
  axisActivationBindingSchema,
]);
export type GameActivationBinding = z.infer<typeof gameActivationBindingSchema>;

const keyJoystickBindingSchema = z
  .object({
    type: z.literal("key"),
    code: gameKeyCodeSchema,
    direction: z.enum(GAME_DIRECTIONS),
  })
  .strict();
const buttonJoystickBindingSchema = z
  .object({
    type: z.literal("gamepad_button"),
    index: z.number().int().min(0).max(31),
    direction: z.enum(GAME_DIRECTIONS),
  })
  .strict();
const axisJoystickBindingSchema = z
  .object({
    type: z.literal("gamepad_axis"),
    index: z.number().int().min(0).max(7),
    role: z.enum(["x", "y"]),
    invert: z.boolean().default(false),
  })
  .strict();

export const gameJoystickBindingSchema = z.discriminatedUnion("type", [
  keyJoystickBindingSchema,
  buttonJoystickBindingSchema,
  axisJoystickBindingSchema,
]);
export type GameJoystickBinding = z.infer<typeof gameJoystickBindingSchema>;

export type GameBinding = GameActivationBinding | GameJoystickBinding;

const activationBindingListSchema = z.array(gameActivationBindingSchema).min(1).max(8);
const joystickBindingListSchema = z.array(gameJoystickBindingSchema).min(1).max(8);

const controlBase = {
  id: gameControlIdSchema,
  label: gameLabelSchema,
};

const tapControlSchema = z
  .object({
    ...controlBase,
    kind: z.literal("tap"),
    position: gamePointSchema,
    bindings: activationBindingListSchema,
  })
  .strict();

const repeatTapControlSchema = z
  .object({
    ...controlBase,
    kind: z.literal("repeat_tap"),
    position: gamePointSchema,
    bindings: activationBindingListSchema,
    intervalMs: z.number().int().min(30).max(2000).default(120),
  })
  .strict();

const swipeControlSchema = z
  .object({
    ...controlBase,
    kind: z.literal("swipe"),
    position: gamePointSchema,
    to: gamePointSchema,
    durationMs: z.number().int().min(30).max(5000).default(300),
    bindings: activationBindingListSchema,
  })
  .strict();

const joystickControlSchema = z
  .object({
    ...controlBase,
    kind: z.literal("joystick"),
    position: gamePointSchema,
    radius: z.number().finite().min(0.03).max(0.4).default(0.12),
    deadZone: z.number().finite().min(0).max(0.5).default(0.12),
    bindings: joystickBindingListSchema,
  })
  .strict();

const mouseLookControlSchema = z
  .object({
    ...controlBase,
    kind: z.literal("mouse_look"),
    position: gamePointSchema,
    sensitivity: z.number().finite().min(0.1).max(10).default(1),
    maxRadius: z.number().finite().min(0.03).max(0.4).default(0.18),
    bindings: activationBindingListSchema,
  })
  .strict();

export const gameControlSchema = z.discriminatedUnion("kind", [
  tapControlSchema,
  joystickControlSchema,
  swipeControlSchema,
  mouseLookControlSchema,
  repeatTapControlSchema,
]);
export type GameControl = z.infer<typeof gameControlSchema>;
export type TapControl = z.infer<typeof tapControlSchema>;
export type RepeatTapControl = z.infer<typeof repeatTapControlSchema>;
export type SwipeControl = z.infer<typeof swipeControlSchema>;
export type JoystickControl = z.infer<typeof joystickControlSchema>;
export type MouseLookControl = z.infer<typeof mouseLookControlSchema>;

/** A game key mapping for one app package, as stored in its JSON file. */
export const gameProfileSchema = z
  .object({
    schemaVersion: z.literal(GAME_PROFILE_SCHEMA_VERSION).default(GAME_PROFILE_SCHEMA_VERSION),
    package: gamePackageSchema,
    name: z.string().trim().min(1).max(100),
    orientation: deviceOrientationSchema.optional(),
    controls: z.array(gameControlSchema).max(64),
  })
  .strict()
  .superRefine((profile, context) => {
    const seen = new Set<string>();
    for (const [index, control] of profile.controls.entries()) {
      if (seen.has(control.id)) {
        context.addIssue({
          code: "custom",
          path: ["controls", index, "id"],
          message: `Duplicate control id ${control.id}.`,
        });
      }
      seen.add(control.id);
    }
  });
export type GameProfile = z.infer<typeof gameProfileSchema>;

/** One touch event sent from the Games overlay to the main process. */
export const gameTouchSchema = z
  .object({
    action: z.enum(["down", "move", "up"]),
    x: z.number().finite().min(0).max(16384),
    y: z.number().finite().min(0).max(16384),
    pointerId: z.number().int().min(0).max(9),
  })
  .strict();
export type GameTouch = z.infer<typeof gameTouchSchema>;

/** Touches queued by the Games overlay for one animation frame. */
export const gameTouchBatchSchema = z.array(gameTouchSchema).max(64);

export type GameProfileResult =
  | { readonly ok: true; readonly profile: GameProfile }
  | { readonly ok: false; readonly error: string; readonly cancelled?: boolean | undefined };

export type GameProfileDeleteResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string };

export type GameProfileExportResult =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly error: string; readonly cancelled?: boolean | undefined };

export type GameForegroundResult =
  | { readonly ok: true; readonly package: string | undefined }
  | { readonly ok: false; readonly error: string };

/** Parses a game profile JSON file, with errors that say what to do next. */
export function parseGameProfileJson(text: string): GameProfile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("That file is not valid JSON. Choose a game profile exported from Ghosthands.");
  }
  const parsed = gameProfileSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    if (issue === undefined) {
      throw new Error("That file is not a game profile. Export one from Ghosthands and import that file.");
    }
    const where = issue.path.map(String).join(".");
    const detail = where === "" ? issue.message : `${where}: ${issue.message}`;
    throw new Error(`That file is not a game profile (${detail}). Export one from Ghosthands and import that file.`);
  }
  return parsed.data;
}

/** The JSON written to a game profile file. */
export function serializeGameProfile(profile: GameProfile): string {
  const parsed = gameProfileSchema.parse(profile);
  return `${JSON.stringify(parsed, null, 2)}\n`;
}

export interface GameVector {
  readonly x: number;
  readonly y: number;
}

export interface GamepadButtonLike {
  readonly pressed: boolean;
  readonly value?: number | undefined;
}

export interface GamepadLike {
  readonly buttons: readonly (GamepadButtonLike | undefined)[];
  readonly axes: readonly number[];
}

function directionVector(direction: GameDirection): GameVector {
  switch (direction) {
    case "up":
      return { x: 0, y: -1 };
    case "down":
      return { x: 0, y: 1 };
    case "left":
      return { x: -1, y: 0 };
    case "right":
      return { x: 1, y: 0 };
  }
}

function buttonActive(button: GamepadButtonLike | undefined): boolean {
  if (button === undefined) return false;
  return button.pressed || (button.value ?? 0) > 0.5;
}

function axisActive(value: number | undefined, direction: "positive" | "negative"): boolean {
  if (value === undefined) return false;
  return direction === "positive" ? value > 0.5 : value < -0.5;
}

/** Whether any keyboard key, gamepad button or gamepad axis bound to a control is active. */
export function activationActive(
  bindings: readonly GameActivationBinding[],
  keys: ReadonlySet<string>,
  gamepad?: GamepadLike,
): boolean {
  for (const binding of bindings) {
    switch (binding.type) {
      case "key":
        if (keys.has(binding.code)) return true;
        break;
      case "gamepad_button":
        if (buttonActive(gamepad?.buttons[binding.index])) return true;
        break;
      case "gamepad_axis":
        if (axisActive(gamepad?.axes[binding.index], binding.direction)) return true;
        break;
    }
  }
  return false;
}

/** Builds a joystick vector in -1..1 from WASD keys, gamepad buttons and/or gamepad axes. */
export function joystickVectorFromBindings(
  bindings: readonly GameJoystickBinding[],
  keys: ReadonlySet<string>,
  gamepad?: GamepadLike,
): GameVector {
  let x = 0;
  let y = 0;
  for (const binding of bindings) {
    switch (binding.type) {
      case "key": {
        if (!keys.has(binding.code)) break;
        const direction = directionVector(binding.direction);
        x += direction.x;
        y += direction.y;
        break;
      }
      case "gamepad_button": {
        if (!buttonActive(gamepad?.buttons[binding.index])) break;
        const direction = directionVector(binding.direction);
        x += direction.x;
        y += direction.y;
        break;
      }
      case "gamepad_axis": {
        const raw = gamepad?.axes[binding.index];
        if (raw === undefined) break;
        const value = binding.invert ? -raw : raw;
        if (binding.role === "x") x += value;
        else y += value;
        break;
      }
    }
  }
  const magnitude = Math.hypot(x, y);
  if (magnitude > 1) {
    x /= magnitude;
    y /= magnitude;
  }
  return { x, y };
}

function clampPixel(value: number, size: number): number {
  const max = Math.max(0, size - 1);
  return Math.min(max, Math.max(0, Math.round(value)));
}

/**
 * Maps a joystick vector to a touch point inside the joystick's circle.
 * `radius` is a fraction of the screen's shorter side; positions are video pixels.
 */
export function joystickTouchPoint(
  center: GamePoint,
  radius: number,
  vector: GameVector,
  video: Size,
  deadZone = 0,
): Point {
  const centerX = center.x * video.width;
  const centerY = center.y * video.height;
  const maxRadius = Math.max(0, radius) * Math.min(video.width, video.height);
  const magnitude = Math.min(1, Math.hypot(vector.x, vector.y));
  const zone = Math.min(0.95, Math.max(0, deadZone));
  const amount = magnitude <= zone ? 0 : (magnitude - zone) / (1 - zone);
  const rawMagnitude = Math.hypot(vector.x, vector.y);
  if (rawMagnitude === 0 || amount === 0) {
    return { x: clampPixel(centerX, video.width), y: clampPixel(centerY, video.height) };
  }
  const scale = (maxRadius * amount) / rawMagnitude;
  return {
    x: clampPixel(centerX + vector.x * scale, video.width),
    y: clampPixel(centerY + vector.y * scale, video.height),
  };
}

export interface MouseLookState {
  readonly offsetX: number;
  readonly offsetY: number;
}

export interface MouseLookOptions {
  readonly sensitivity: number;
  readonly maxRadius: number;
}

export interface MouseLookStep {
  readonly state: MouseLookState;
  readonly recentered: boolean;
}

/**
 * Adds a relative mouse move to a mouse-look drag. Offsets are in video pixels.
 * When the new offset would pass `maxRadius`, the drag is re-centred at (0, 0).
 */
export function accumulateMouseLook(
  state: MouseLookState,
  delta: { readonly dx: number; readonly dy: number },
  options: MouseLookOptions,
): MouseLookStep {
  const nextX = state.offsetX + delta.dx * options.sensitivity;
  const nextY = state.offsetY + delta.dy * options.sensitivity;
  const maxRadius = Math.max(0, options.maxRadius);
  if (Math.hypot(nextX, nextY) > maxRadius) {
    return { state: { offsetX: 0, offsetY: 0 }, recentered: true };
  }
  return { state: { offsetX: nextX, offsetY: nextY }, recentered: false };
}

/** Maps a mouse-look offset from the control's anchor to a touch point in video pixels. */
export function mouseLookPoint(anchor: GamePoint, offset: MouseLookState, video: Size): Point {
  return {
    x: clampPixel(anchor.x * video.width + offset.offsetX, video.width),
    y: clampPixel(anchor.y * video.height + offset.offsetY, video.height),
  };
}

/** The touch point along a swipe from `from` to `to`, with progress from 0 to 1. */
export function swipePoint(from: GamePoint, to: GamePoint, progress: number, video: Size): Point {
  const t = Math.min(1, Math.max(0, progress));
  return {
    x: clampPixel((from.x + (to.x - from.x) * t) * video.width, video.width),
    y: clampPixel((from.y + (to.y - from.y) * t) * video.height, video.height),
  };
}

/** A short label for a browser key code, for binding chips. */
export function gameKeyLabel(code: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return `Numpad ${code.slice(6)}`;
  const names: Readonly<Record<string, string>> = {
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    Space: "Space",
    Enter: "Enter",
    Escape: "Esc",
    Tab: "Tab",
    Backspace: "Backspace",
    Delete: "Delete",
    Insert: "Insert",
    Home: "Home",
    End: "End",
    PageUp: "Page up",
    PageDown: "Page down",
    ShiftLeft: "Left shift",
    ShiftRight: "Right shift",
    ControlLeft: "Left Ctrl",
    ControlRight: "Right Ctrl",
    AltLeft: "Left Alt",
    AltRight: "Right Alt",
    CapsLock: "Caps lock",
  };
  return names[code] ?? code;
}

/** A readable description of a binding, for the editor and play overlay. */
export function formatGameBinding(binding: GameBinding): string {
  switch (binding.type) {
    case "key": {
      const direction = "direction" in binding && binding.direction !== undefined ? ` (${binding.direction})` : "";
      return `${gameKeyLabel(binding.code)}${direction}`;
    }
    case "gamepad_button": {
      const direction = "direction" in binding && binding.direction !== undefined ? ` (${binding.direction})` : "";
      return `Gamepad button ${binding.index}${direction}`;
    }
    case "gamepad_axis": {
      if ("role" in binding) {
        const inverted = binding.invert ? ", inverted" : "";
        return `Gamepad axis ${binding.index} (${binding.role.toUpperCase()}${inverted})`;
      }
      return `Gamepad axis ${binding.index} ${binding.direction === "positive" ? "+" : "-"}`;
    }
  }
}

/** A unique control id for a new control of the given kind. */
export function nextGameControlId(controls: readonly GameControl[], kind: GameControlKind): string {
  const ids = new Set(controls.map((control) => control.id));
  let n = 1;
  while (ids.has(`${kind}-${n}`)) n += 1;
  return `${kind}-${n}`;
}
