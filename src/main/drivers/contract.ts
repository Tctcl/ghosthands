import type { BrowserTab, PageDialog } from "../../shared/browsers.js";
import type { ReadBatch, ReadPage, ReadResult } from "../../shared/extract/types.js";
import type { Point, Size } from "../../shared/geometry.js";

/**
 * What a kind of device has to offer so agents can use it (docs/adr/0002-device-driver-contract.md).
 * A driver observes and acts. The core decides: a driver never sees tokens or permissions and never asks the user.
 * Everything here is plain data and calls, so a driver could later run as its own process.
 */

export type TargetId = string;

/** The core stopped the read before this address was opened or read. The driver stops at once. */
export class ReadStepStopped extends Error {
  constructor(
    message: string,
    readonly reason: "permission" | "paused" | "watcher" | "limit" | "repeat" | "stale" | "driver",
    readonly outcome: "refused" | "held" | "failed" | "stale" | "unknown",
    readonly page?: ReadPage,
  ) {
    super(message);
    this.name = "ReadStepStopped";
  }
}

/** The smallest thing that can be used alone: a phone's display, a browser tab. */
export interface Target {
  readonly id: TargetId;
  readonly name: string;
  /** True when it runs already and is attached to, false when the driver has to start it. */
  readonly running: boolean;
}

export type ActionKind = Action["do"];
export type StreamKind = "picture" | "sound";

export interface Capabilities {
  readonly actions: readonly ActionKind[];
  readonly streams: readonly StreamKind[];
  /** How many targets can be open at once. The user can lower it. */
  readonly maxTargets: number;
}

export interface Driver {
  /** "android", "browser" */
  readonly kind: string;
  readonly capabilities: Capabilities;
  discover(): Promise<readonly Target[]>;
  open(target: TargetId, how: "attach" | "start", signal: AbortSignal): Promise<Session>;
}

export interface Session {
  /** False once the connection is gone for good. The core then opens a new session. */
  connected(): boolean;
  /** The website or app this target is on now, when the session knows it without looking. */
  scope?(): string | undefined;
  observe(request: ObserveRequest, signal: AbortSignal): Promise<Observation>;
  /**
   * Runs the actions in order and stops at the first outcome that isn't "done". For each action:
   * 1. Find its element. Not certain that it is the one the agent saw: "stale".
   * 2. Await `onStep`. When it rejects, send nothing and stop.
   * 3. Check the element and the signal again, because the user may have taken a minute to answer.
   * 4. Send it once. When the connection breaks after that, the outcome is "unknown". Never send it again.
   * Nothing stays pressed when the batch is over.
   */
  act(batch: ActionBatch, signal: AbortSignal): Promise<ActResult>;
  /**
   * Reads 1 to 10 pages in the agent's tab, one after the other, or the page in front when there are none.
   * For each page `batch.onStep` is awaited first with its address and site, so the core checks permission,
   * logs and draws the cursor. A page that fails yields a reason and the others go on.
   */
  read?(batch: ReadBatch, signal: AbortSignal): Promise<ReadResult>;
  stream?(kind: StreamKind, sink: FrameSink): StopStream;
  /** Lifts every finger, key and button, also while `act` is still running. */
  releaseAll(): Promise<void>;
  /** Tells about every dialog that opens and how it ended. */
  onDialog?(listener: (event: DialogEvent) => void): void;
  /** Answers an open dialog with Cancel, because its agent can't do it any more. */
  cancelDialog?(by: "paused" | "left"): Promise<void>;
  /** Ends the session. A target that was attached to keeps running. */
  close(): Promise<void>;
}

/** Who ended a dialog. "itself": the page went away, or it was one that needs no answer. */
export type DialogEnd = "agent" | "user" | "timeout" | "paused" | "left" | "itself";

export type DialogEvent =
  | { readonly phase: "opened"; readonly dialog: PageDialog }
  | { readonly phase: "closed"; readonly dialog: PageDialog; readonly accepted: boolean; readonly by: DialogEnd };

export interface ObserveRequest {
  /** An earlier state id of this session. The driver may then answer with the changes only. */
  readonly since?: string;
  /** Only what contains this text, also from the part of a long page that is otherwise cut off. */
  readonly find?: string;
  /** Everything, where otherwise only the first lines are shown. "helper" is for helpers in the app: up to 5,001 elements, and `text` can be too long for an agent. */
  readonly all?: boolean | "helper";
  /** A picture as well, for charts and layout. */
  readonly picture?: boolean;
  /** Read the page's own console messages, or its network requests. */
  readonly log?: "console" | "requests";
}

export interface Observation {
  /** Opaque, and only known to the session that made it. It must not be part of `text`. */
  readonly stateId: string;
  /** Set when this holds only the changes since that state. */
  readonly since?: string;
  readonly elements: readonly Element[];
  /** What the agent reads. */
  readonly text: string;
  /** The website or app this shows, for permissions that hold only there. */
  readonly scope?: string;
  /** The page's own address, when this is a website. */
  readonly address?: string;
  /** What happened meanwhile, one sentence each: a dialog, a new tab, a download. */
  readonly events?: readonly string[];
  /** Open right now. Everything else waits until it is answered with this state. */
  readonly dialog?: PageDialog;
  /** Set when there is more than one tab. This shows the one in front. */
  readonly tabs?: readonly BrowserTab[];
  /** After acting: whether the target came to rest, or was still changing when the time was up. */
  readonly settled?: boolean;
  readonly picture?: Frame;
  /** Newest lines of the page's console or network log, when asked for with `log`. */
  readonly log?: readonly string[];
}

export interface Element {
  /** The number the agent uses. It stays the same while the element lives. */
  readonly ref: number;
  readonly role: string;
  readonly name: string;
  /** Never set for a secret field. */
  readonly value?: string;
  /** A password or card field. */
  readonly secret?: boolean;
  /** Where a link leads, when known. */
  readonly address?: string;
}

interface Expecting {
  /** The page or app is meant to change, so that doesn't stop the batch. */
  readonly expect?: "navigation";
}

export type Action = Expecting &
  (
    // `how` is desktop right/double click and Android long press. `holdMs` is only for a long press.
    // An element by its number, or in a browser by its name: that is looked up on the page as it is right then.
    | { readonly do: "click"; readonly element: number | string; readonly again?: boolean; readonly how?: "right" | "double" | "long"; readonly holdMs?: number }
    | { readonly do: "fill"; readonly element: number | string; readonly text: string }
    | { readonly do: "select"; readonly element: number | string; readonly option: string }
    // Full paths on this computer. The core has checked them and asks the user about exactly these.
    | { readonly do: "upload"; readonly element: number; readonly files: readonly string[] }
    | { readonly do: "scroll"; readonly element?: number; readonly by: Point }
    | { readonly do: "press"; readonly key: string; readonly again?: boolean }
    | { readonly do: "goto"; readonly address: string }
    | { readonly do: "back" }
    | { readonly do: "wait_for"; readonly text: string; readonly timeoutMs: number }
    // Without an answer a dialog counts as cancelled. `text` is only for a prompt.
    | { readonly do: "answer"; readonly dialog: string; readonly accept: boolean; readonly text?: string }
    // Brings another tab to the front, or closes one. The numbers after it would mean another page, so it comes last.
    | { readonly do: "tab" | "close_tab"; readonly tab: number }
    // By position: only where the driver lists them (games, canvas). Nothing checks what is there.
    | { readonly do: "click_at"; readonly at: Point }
    | { readonly do: "drag_at"; readonly from: Point; readonly to: Point }
  );

/** One field of a form, as the page has it. The core hashes it and keeps none of it. */
export interface FormFieldFact {
  readonly label: string;
  readonly name: string;
  readonly kind: string;
  readonly value: string;
  /** The full length when only the start of a long value was read. */
  readonly length?: number;
  /** A password or other secret: only filled or empty counts. */
  readonly secret?: true;
  readonly search?: true;
  readonly hidden?: true;
}

/** A form or send-like button that an action may send. */
export interface FormFact {
  readonly origin: string;
  readonly path: string;
  readonly method: string;
  readonly button: string;
  readonly fields: readonly FormFieldFact[];
  /** A risky button outside any form, with the visible fields around it. */
  readonly outsideForm?: true;
}

export const MAX_ACTIONS = 20;

export interface ActionBatch {
  readonly stateId: string;
  /** 1 to MAX_ACTIONS */
  readonly actions: readonly Action[];
  /** The core checks, draws and writes down the action, then lets it run. It rejects when the action must not run. */
  readonly onStep: (step: Step) => Promise<void>;
  /** Told as soon as one action has its final result, before the next one starts. */
  readonly onResult?: (index: number, result: StepResult) => void;
}

/** The action the driver is about to send, as things are right now. */
export interface Step {
  /** Its place in the batch, from 0. */
  readonly index: number;
  readonly element?: Element;
  /** The dialog that is about to be answered. */
  readonly dialog?: PageDialog;
  /** Where the cursor is drawn, and in a picture of what size. */
  readonly at?: Point;
  readonly size?: Size;
  readonly scope?: string;
  /**
   * Other texts on the screen, without secret values. A button that only says "Yes" is risky because of them.
   * They come from the page, so nobody may trust them: they can lead to a question, never to a permission.
   * The core keeps only the first few and cuts long ones.
   */
  readonly around?: readonly string[];
  /** The form this action would send, when it can send one. Never logged or kept; the core hashes it. */
  readonly form?: FormFact;
}

/**
 * - done: it ran.
 * - stale: its element isn't the one the agent saw. Nothing was sent.
 * - refused: not allowed. Nothing was sent.
 * - held: paused, taken over by the user or not watched. Nothing was sent.
 * - failed: it certainly didn't work.
 * - unknown: it was sent, or may have been, and nobody knows what happened. Look before doing anything else.
 */
export type Outcome = "done" | "stale" | "refused" | "held" | "failed" | "unknown";

/** How a form was seen to go out: a navigation, a non-GET request, or both. */
export type FormSentEvidence = "navigation" | "request" | "both";

export interface StepResult {
  readonly outcome: Outcome;
  /** What the agent can do next. Never holds a secret. */
  readonly message?: string;
  /** The view was scrolled to find the place, which happens before `onStep` and also when nothing was sent. */
  readonly scrolled?: true;
  /** The action sent the form of its step, as this evidence shows. */
  readonly formSent?: FormSentEvidence;
}

export interface ActResult {
  /** One for each action up to the last one that was tried. */
  readonly steps: readonly StepResult[];
  /** The state afterwards. Missing when the connection is gone. */
  readonly observation?: Observation;
  /** In plain words, why the driver ended the batch early although every step is "done": the page changed. */
  readonly stopped?: string;
}

export interface Frame {
  readonly data: Uint8Array;
  /** "image/jpeg", "video/h264" */
  readonly type: string;
}
export type FrameSink = (frame: Frame) => void;
export type StopStream = () => void;
