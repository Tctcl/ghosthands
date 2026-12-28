import { checkFlow } from "../../shared/flows/check.js";
import type { Flow, FlowNode } from "../../shared/flows/format.js";
import { isPieceId, type PieceId } from "../../shared/flows/pieces.js";
import {
  flowEventSchema,
  MAX_DURATION_MS,
  MAX_EVENT_ROUND,
  type DoneWhen,
  type RecordingState,
} from "../../shared/flows/recording.js";
import { isPasswordField } from "../picker/choices.js";
import type { PickerChoice } from "../picker/choices.js";
import { isRiskyChoice, type WantedSwitch } from "../picker/run.js";
import type { UiNode } from "../ui-tree.js";
import { PIECE_RUNNERS } from "./pieces/index.js";
import { clampInt, errorMessage, shortStatus } from "./pieces/helpers.js";
import { collectSecrets, redactValue } from "./redact.js";
import type {
  Failure,
  FlowEventSink,
  FlowHost,
  PieceContext,
  PieceEvent,
  PieceOptions,
  PieceOutcome,
  RunState,
} from "./types.js";

export const MAX_RUN_ACTIONS = 30;
export const MAX_RUN_TIME_MS = 5 * 60 * 1000;
export const MAX_RUN_MODEL_CALLS = 200;

const ACTION_LIMIT_MESSAGE = `A run can take at most ${MAX_RUN_ACTIONS} actions.`;
const TIME_LIMIT_MESSAGE = "The run took longer than 5 minutes.";
const MODEL_LIMIT_MESSAGE = `A run can ask models at most ${MAX_RUN_MODEL_CALLS} times.`;

export interface RunFlowOptions {
  readonly flow: unknown;
  readonly goal: string;
  readonly values?: Readonly<Record<string, string>> | undefined;
  readonly doneWhen?: DoneWhen | undefined;
  readonly isDone?: ((nodes: readonly UiNode[]) => boolean) | undefined;
  readonly wantedSwitch?: WantedSwitch | undefined;
  readonly host: FlowHost;
  readonly signal?: AbortSignal | undefined;
  readonly onEvent?: FlowEventSink | undefined;
  readonly now?: (() => number) | undefined;
}

export interface FlowRunResult {
  readonly state: RecordingState;
  readonly steps: readonly string[];
  readonly choice?: PickerChoice;
  readonly answer?: number;
  readonly message?: string;
  readonly tookMs: number;
  readonly droppedEvents: number;
}

function failureOf(outcome: Extract<PieceOutcome, { kind: "failed" }>): Failure {
  return {
    ...(outcome.error === undefined ? {} : { error: outcome.error }),
    ...(outcome.invalid === true ? { invalid: true } : {}),
    ...(outcome.rawAnswer === undefined ? {} : { rawAnswer: outcome.rawAnswer }),
  };
}

export class FlowEngine {
  private readonly state: RunState = {
    nodes: undefined,
    screenText: [],
    choices: [],
    beforeSet: undefined,
    selection: undefined,
    lastChoice: undefined,
    lastAnswer: undefined,
    lastFailure: undefined,
    steps: [],
    tried: new Map(),
    returned: new Map(),
    opened: 0,
    actedSinceScreenCheck: false,
    invalid: 0,
    actions: 0,
    modelCalls: 0,
    round: 1,
    lastEventAt: 0,
    droppedEvents: 0,
  };

  private readonly options: PieceOptions;
  private readonly secrets: Set<string>;
  private readonly readNow: () => number;
  private runStarted = 0;

  constructor(
    private readonly flow: Flow,
    private readonly input: RunFlowOptions,
    private readonly onEvent: FlowEventSink | undefined,
  ) {
    const values = input.values ?? {};
    this.options = {
      goal: input.goal,
      values,
      ...(input.doneWhen === undefined ? {} : { doneWhen: input.doneWhen }),
      ...(input.isDone === undefined ? {} : { isDone: input.isDone }),
      ...(input.wantedSwitch === undefined ? {} : { wantedSwitch: input.wantedSwitch }),
    };
    const now = input.now;
    this.readNow = now ?? (() => Date.now());
    this.secrets = new Set(collectSecrets(values));
  }

  private clock(): number {
    const value = this.readNow();
    return Number.isFinite(value) ? value : Date.now();
  }

  private guard(nowMs: number): PieceOutcome | undefined {
    if (this.input.signal?.aborted === true) return { kind: "ended", state: "cancelled" };
    if (nowMs - this.runStarted > MAX_RUN_TIME_MS) {
      return { kind: "ended", state: "error", message: TIME_LIMIT_MESSAGE };
    }
    return undefined;
  }

  private contextFor(node: FlowNode): PieceContext {
    return {
      node,
      state: this.state,
      options: this.options,
      host: this.input.host,
      signal: this.input.signal,
      runNode: (child) => this.runNode(child),
      actChoice: (choice) => this.actChoice(choice),
      takeModelCall: () => this.takeModelCall(),
      now: () => this.clock(),
    };
  }

  private async runNode(node: FlowNode): Promise<PieceOutcome> {
    if (!isPieceId(node.piece)) {
      const message = `Unknown piece "${node.piece}".`;
      this.state.lastFailure = { error: message };
      return { kind: "ended", state: "error", message };
    }
    const start = this.clock();
    const guard = this.guard(start);
    if (guard !== undefined) return guard;
    const pieceId: PieceId = node.piece;
    const runner = PIECE_RUNNERS[pieceId];
    let result;
    try {
      result = await runner(this.contextFor(node));
    } catch (error) {
      const outcome: PieceOutcome = { kind: "failed", error: errorMessage(error) };
      this.state.lastFailure = failureOf(outcome);
      return outcome;
    }
    const end = this.clock();
    if (result.event !== null) await this.emit(node, pieceId, result.event, start, end);
    const outcome = result.outcome;
    if (outcome.kind === "worked") {
      this.state.lastFailure = undefined;
    } else if (outcome.kind === "failed") {
      this.state.lastFailure = failureOf(outcome);
    }
    return outcome;
  }

  private async actChoice(choice: PickerChoice): Promise<PieceOutcome> {
    const nowMs = this.clock();
    const guard = this.guard(nowMs);
    if (guard !== undefined) return guard;
    if (isRiskyChoice(choice, this.state.nodes ?? [], this.options.wantedSwitch)) {
      return { kind: "ended", state: "risky" };
    }
    if (this.state.actions >= MAX_RUN_ACTIONS) {
      return { kind: "ended", state: "max_steps", message: ACTION_LIMIT_MESSAGE };
    }
    try {
      await this.input.host.act(choice.action, choice, this.input.signal);
    } catch (error) {
      if (this.input.signal?.aborted === true) return { kind: "ended", state: "cancelled" };
      return { kind: "failed", error: errorMessage(error) };
    }
    const answer = this.state.selection?.answer ?? choice.number;
    if (choice.action.kind === "tap") this.state.opened += 1;
    else if (choice.action.kind === "back") this.state.opened -= 1;
    this.state.beforeSet?.add(choice.text);
    this.state.steps.push(choice.text);
    this.state.actions += 1;
    this.state.actedSinceScreenCheck = true;
    this.state.lastChoice = choice;
    this.state.lastAnswer = answer;
    this.state.selection = undefined;
    this.state.nodes = undefined;
    this.state.screenText = [];
    this.state.choices = [];
    this.state.beforeSet = undefined;
    return { kind: "worked" };
  }

  private takeModelCall(): PieceOutcome | undefined {
    const nowMs = this.clock();
    const guard = this.guard(nowMs);
    if (guard !== undefined) return guard;
    if (this.state.modelCalls >= MAX_RUN_MODEL_CALLS) {
      return { kind: "ended", state: "error", message: MODEL_LIMIT_MESSAGE };
    }
    this.state.modelCalls += 1;
    return undefined;
  }

  private collectNodeSecrets(): void {
    const nodes = this.state.nodes;
    if (nodes === undefined) return;
    for (const node of nodes) {
      if (isPasswordField(node) && node.text !== "") this.secrets.add(node.text);
    }
  }

  private async emit(
    node: FlowNode,
    pieceId: PieceId,
    event: PieceEvent,
    start: number,
    end: number,
  ): Promise<void> {
    if (this.onEvent === undefined) return;
    this.collectNodeSecrets();
    const took = clampInt(end - start, 0, MAX_DURATION_MS);
    const rawAt = clampInt(start - this.runStarted, 0, MAX_DURATION_MS);
    const at = Math.max(this.state.lastEventAt, rawAt);
    this.state.lastEventAt = at;
    const data = redactValue(event.data, [...this.secrets]);
    const raw = {
      round: clampInt(this.state.round, 1, MAX_EVENT_ROUND),
      node: node.id,
      at_ms: at,
      took_ms: took,
      status: shortStatus(event.status),
      piece: pieceId,
      data,
    };
    const parsed = flowEventSchema.safeParse(raw);
    if (!parsed.success) {
      this.state.droppedEvents += 1;
      return;
    }
    try {
      await this.onEvent(parsed.data);
    } catch {
      // A listener's error must not change the run.
    }
  }

  async run(): Promise<FlowRunResult> {
    this.runStarted = this.clock();
    const outcome = await this.runNode(this.flow.root);
    const end = this.clock();
    const tookMs = clampInt(end - this.runStarted, 0, MAX_DURATION_MS);
    let stateName: RecordingState;
    let message: string | undefined;
    let answerOverride: number | undefined;
    if (outcome.kind === "ended") {
      stateName = outcome.state;
      message = outcome.message;
      answerOverride = outcome.answer;
    } else if (outcome.kind === "worked") {
      stateName = "done";
    } else {
      const failure = this.state.lastFailure ?? failureOf(outcome);
      if (failure.error !== undefined) {
        stateName = "error";
        message = failure.error;
      } else if (failure.invalid === true) {
        stateName = "invalid_answer";
        answerOverride = failure.rawAnswer;
      } else {
        stateName = "stuck";
      }
    }
    const result: FlowRunResult = {
      state: stateName,
      steps: [...this.state.steps],
      tookMs,
      droppedEvents: this.state.droppedEvents,
      ...(message === undefined ? {} : { message }),
    };
    if (stateName === "invalid_answer") {
      return answerOverride === undefined ? result : { ...result, answer: answerOverride };
    }
    const selection = this.state.selection;
    if (selection !== undefined) {
      return { ...result, choice: selection.choice, answer: selection.answer };
    }
    if (
      (stateName === "done" || stateName === "max_steps" || stateName === "error" || stateName === "cancelled") &&
      this.state.lastChoice !== undefined &&
      this.state.lastAnswer !== undefined
    ) {
      return { ...result, choice: this.state.lastChoice, answer: this.state.lastAnswer };
    }
    return result;
  }
}

/**
 * Runs one flow on an injected screen: read, choose, act. Refuses a flow that checkFlow
 * rejects. Risk checks and upper limits live here, outside any flow.
 */
export async function runFlow(options: RunFlowOptions): Promise<FlowRunResult> {
  const checked = checkFlow(options.flow);
  if (!checked.ok) {
    return {
      state: "error",
      steps: [],
      message: checked.problems.map((problem) => problem.message).join("\n"),
      tookMs: 0,
      droppedEvents: 0,
    };
  }
  return new FlowEngine(checked.flow, options, options.onEvent).run();
}

export type { FlowHost } from "./types.js";
