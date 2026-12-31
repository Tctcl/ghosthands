import type { GameMove } from "../../shared/game-play.js";
import type { Size } from "../../shared/geometry.js";
import type { MacroDeviceKind, MacroKey, MacroKeyModifiers, MacroStep, NormalizedPoint } from "../../shared/macros.js";
import type { ListedElement } from "../agents/listed.js";

/** One thing on the screen, the same for every kind of device. Secret fields never carry a value. */
export interface MacroElement {
  /** Stays valid until the next look. */
  readonly ref: number;
  readonly role: string;
  /** On a phone the text, or the description when there is no text. */
  readonly name: string;
  readonly value?: string | undefined;
  readonly secret?: boolean | undefined;
  /** Phones only, for macros recorded there. */
  readonly resourceId?: string | undefined;
  readonly text?: string | undefined;
  readonly desc?: string | undefined;
  readonly className?: string | undefined;
  /** The centre, as fractions of the screen, where it is known. */
  readonly at?: NormalizedPoint | undefined;
}

export interface MacroLook {
  /** Passed back with an action, so an action never lands on something that changed meanwhile. */
  readonly state: string;
  /** The app, website or program in front, such as web:example.com. */
  readonly scope?: string | undefined;
  readonly elements: readonly MacroElement[];
  /** Everything readable, for checks. */
  readonly text: string;
  /** Phones only: the same listing the agent gets, for element numbers from the last ui_tree. */
  readonly listed?: readonly ListedElement[] | undefined;
  /** Phones only: the screenshot size that listed centres use. */
  readonly shot?: Size | undefined;
}

/** Why a macro step did not work, when the code knows it. */
export type MacroStepReason = "stale" | "refused" | "held" | "failed";

/** An action a device did not do. `sent` says whether anything may have reached the device. */
export class MacroStepError extends Error {
  constructor(
    message: string,
    /** True or "maybe": the runner never repeats the step. */
    readonly sent: boolean | "maybe" = false,
    /** The user paused, took over or declined, so the whole macro ends. */
    readonly stops = false,
    /** Why it stopped, when known, so callers never have to read the message. */
    readonly reason?: MacroStepReason,
  ) {
    super(message);
    this.name = "MacroStepError";
  }
}

/** The step kinds that a device does in its own way and nothing else can do for it. */
export type MacroSpecialStep = Extract<MacroStep, { kind: "helper" | "goal" | "go_to" | "photo" | "voice" }>;

/**
 * One device of a running macro. Everything below goes through the same permissions, questions, cursor,
 * limits and log as an agent's own steps. Methods reject with MacroStepError and plain words.
 */
export interface MacroDevice {
  readonly kind: MacroDeviceKind;
  /** For messages: "Pixel 7 Pro", "Browser 2", "Notepad". */
  readonly name: string;
  look(signal: AbortSignal): Promise<MacroLook>;
  click(look: MacroLook, element: MacroElement, how: "double" | "right" | "long" | undefined, signal: AbortSignal): Promise<void>;
  fill(look: MacroLook, element: MacroElement, text: string, signal: AbortSignal): Promise<void>;
  select(look: MacroLook, element: MacroElement, option: string, signal: AbortSignal): Promise<void>;
  press(key: string, signal: AbortSignal): Promise<void>;
  scroll(direction: "up" | "down" | "left" | "right", amount: number, signal: AbortSignal, at?: NormalizedPoint): Promise<void>;
  open(what: string, signal: AbortSignal): Promise<void>;
  /** Steps only this device knows. */
  special(step: MacroSpecialStep, signal: AbortSignal): Promise<void>;
  /** Positions and raw keys, on phones only. */
  readonly touch?: {
    tap(point: NormalizedPoint, how: "double" | "long" | undefined): Promise<void>;
    swipe(from: NormalizedPoint, to: NormalizedPoint, durationMs: number): Promise<void>;
    type(text: string): Promise<void>;
    key(key: MacroKey, modifiers?: MacroKeyModifiers): Promise<void>;
    game(packageName: string, moves: readonly GameMove[]): Promise<void>;
    size(): Size | undefined;
  };
  /** Throws a MacroStepError with `stops` when the macro may not go on right now. Checked before every step. */
  check(): void;
  /** Releases what the device holds, after the run has really ended. */
  close?(): Promise<void>;
}

/** Who a macro runs for. */
export interface MacroActor {
  readonly kind: "user" | "agent";
  readonly name: string;
  /** Pressing Run was already the OK for risky steps: only the user made the macro and started it. */
  readonly riskAllowed: boolean;
}
