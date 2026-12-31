import type { FlowNode } from "../../shared/flows/format.js";
import type { DoneWhen, FlowEvent, RecordingState } from "../../shared/flows/recording.js";
import type { PickerAction, PickerChoice } from "../picker/choices.js";
import type { DecideInput } from "../picker/decide.js";
import type { WantedSwitch } from "../picker/run.js";
import type { UiNode } from "../ui-tree.js";

export interface FlowReadOptions {
  readonly waitForPage: boolean;
  readonly signal?: AbortSignal | undefined;
}

export interface FlowReadResult {
  readonly nodes: readonly UiNode[];
  readonly reads: number;
  readonly changed: boolean;
  readonly picture?: string | undefined;
}

export interface FlowDecisionProbability {
  readonly number: number;
  readonly probability: number;
}

/** What a host's decide returns: the pick and its probability list. */
export interface FlowDecision {
  readonly number: number;
  readonly probabilities: readonly FlowDecisionProbability[];
}

/** Everything the engine needs from the outside world. No adb, hub or network lives here. */
export interface FlowHost {
  read(options: FlowReadOptions): Promise<FlowReadResult> | FlowReadResult;
  act(action: PickerAction, choice: PickerChoice, signal?: AbortSignal): Promise<void> | void;
  decide(
    model: string,
    input: DecideInput,
    signal?: AbortSignal,
  ): Promise<FlowDecision | undefined> | FlowDecision | undefined;
  choose(
    model: string,
    prompt: string,
    count: number,
    signal?: AbortSignal,
  ): Promise<number | undefined> | number | undefined;
  replay?(): Promise<boolean> | boolean;
}

export interface Selection {
  readonly choice: PickerChoice;
  readonly answer: number;
}

export interface Failure {
  readonly error?: string;
  readonly invalid?: boolean;
  readonly rawAnswer?: number | undefined;
}

/** Mutable state shared by the pieces of one run. */
export interface RunState {
  nodes: readonly UiNode[] | undefined;
  screenText: readonly string[];
  choices: readonly PickerChoice[];
  beforeSet: Set<string> | undefined;
  selection: Selection | undefined;
  lastChoice: PickerChoice | undefined;
  lastAnswer: number | undefined;
  lastFailure: Failure | undefined;
  readonly steps: string[];
  readonly tried: Map<string, Set<string>>;
  readonly returned: Map<string, number>;
  opened: number;
  actedSinceScreenCheck: boolean;
  invalid: number;
  actions: number;
  modelCalls: number;
  round: number;
  lastEventAt: number;
  droppedEvents: number;
}

export type PieceOutcome =
  | { readonly kind: "worked" }
  | { readonly kind: "failed"; readonly invalid?: boolean; readonly error?: string; readonly rawAnswer?: number | undefined }
  | {
      readonly kind: "ended";
      readonly state: RecordingState;
      readonly message?: string;
      readonly answer?: number | undefined;
    };

export interface PieceEvent {
  readonly status: string;
  readonly data: unknown;
}

export interface PieceResult {
  readonly outcome: PieceOutcome;
  /** Null records no event, used by order pieces and by replay without a host function. */
  readonly event: PieceEvent | null;
}

export interface PieceOptions {
  readonly goal: string;
  readonly values: Readonly<Record<string, string>>;
  readonly doneWhen?: DoneWhen | undefined;
  readonly isDone?: ((nodes: readonly UiNode[]) => boolean) | undefined;
  readonly wantedSwitch?: WantedSwitch | undefined;
}

export interface PieceContext {
  readonly node: FlowNode;
  readonly state: RunState;
  readonly options: PieceOptions;
  readonly host: FlowHost;
  readonly signal?: AbortSignal | undefined;
  runNode(node: FlowNode): Promise<PieceOutcome>;
  actChoice(choice: PickerChoice): Promise<PieceOutcome>;
  takeModelCall(): PieceOutcome | undefined;
  now(): number;
}

export type PieceRunner = (context: PieceContext) => Promise<PieceResult>;

export type FlowEventSink = (event: FlowEvent) => void | Promise<void>;
