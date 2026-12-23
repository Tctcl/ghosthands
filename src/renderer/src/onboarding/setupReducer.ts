import {
  ALL_SETUP_FLOW_STEPS,
  SETUP_FLOW_STEPS,
  SETUP_FLOW_STEP_INFO,
  isSetupFlowStepId,
  type SetupFlowStepId,
} from "./setupSteps";

export interface SetupFlowState {
  /** The steps this run shows, in order. Built from setupFlowSteps(). */
  readonly steps: readonly SetupFlowStepId[];
  readonly index: number;
  readonly completed: readonly SetupFlowStepId[];
  readonly skipped: readonly SetupFlowStepId[];
  readonly done: boolean;
}

export type SetupFlowAction =
  | { readonly type: "next" }
  | { readonly type: "back" }
  | { readonly type: "skip" }
  | { readonly type: "goTo"; readonly index: number };

function uniqueSteps(
  steps: readonly SetupFlowStepId[],
  completedSteps: readonly SetupFlowStepId[],
): SetupFlowStepId[] {
  const out: SetupFlowStepId[] = [];
  for (const step of completedSteps) {
    if (steps.includes(step) && !out.includes(step)) out.push(step);
  }
  return out;
}

export function createSetupFlowState(
  initialStep?: SetupFlowStepId,
  completedSteps: readonly SetupFlowStepId[] = [],
  steps: readonly SetupFlowStepId[] = SETUP_FLOW_STEPS,
): SetupFlowState {
  // A saved step this run does not show resumes at the next one it does.
  const from = initialStep === undefined ? 0 : ALL_SETUP_FLOW_STEPS.indexOf(initialStep);
  const index = Math.max(0, steps.findIndex((step) => ALL_SETUP_FLOW_STEPS.indexOf(step) >= from));
  return {
    steps,
    index,
    completed: uniqueSteps(steps, completedSteps),
    skipped: [],
    done: false,
  };
}

export function currentSetupStep(state: SetupFlowState): SetupFlowStepId {
  return state.steps[state.index] ?? "welcome";
}

export function setupStepIsDone(state: SetupFlowState, step: SetupFlowStepId): boolean {
  return state.completed.includes(step) || state.skipped.includes(step);
}

export function setupStepIsOptional(step: SetupFlowStepId): boolean {
  return SETUP_FLOW_STEP_INFO[step].optional;
}

export function canGoBack(state: SetupFlowState): boolean {
  return state.index > 0;
}

export function isLastSetupStep(state: SetupFlowState): boolean {
  return state.index >= state.steps.length - 1;
}

function markStep(
  steps: readonly SetupFlowStepId[],
  step: SetupFlowStepId,
): readonly SetupFlowStepId[] {
  return steps.includes(step) ? steps : [...steps, step];
}

/** Pure navigation reducer for the setup flow. */
export function setupFlowReducer(state: SetupFlowState, action: SetupFlowAction): SetupFlowState {
  switch (action.type) {
    case "next": {
      const step = currentSetupStep(state);
      const completed = markStep(state.completed, step);
      if (isLastSetupStep(state)) return { ...state, completed, done: true };
      return { ...state, index: state.index + 1, completed, done: false };
    }
    case "back": {
      if (state.index <= 0) return state;
      return { ...state, index: state.index - 1, done: false };
    }
    case "skip": {
      const step = currentSetupStep(state);
      if (!setupStepIsOptional(step)) return state;
      const skipped = markStep(state.skipped, step);
      if (isLastSetupStep(state)) return { ...state, skipped, done: true };
      return { ...state, index: state.index + 1, skipped, done: false };
    }
    case "goTo": {
      if (!Number.isInteger(action.index)) return state;
      const index = Math.min(Math.max(action.index, 0), state.steps.length - 1);
      return { ...state, index, done: false };
    }
  }
}

/** Maps a legacy saved setup step id to the setup flow, for the current App shell. */
export function legacySetupStepId(value: string): SetupFlowStepId | undefined {
  switch (value) {
    case "welcome":
      return "welcome";
    case "adb":
      return "adb";
    case "connect":
      return "phone";
    case "choice":
      return "switch";
    case "media":
      return "media";
    case "agents":
      return "agents";
    default:
      return isSetupFlowStepId(value) ? value : undefined;
  }
}
