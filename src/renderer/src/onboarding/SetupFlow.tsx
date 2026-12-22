import {
  useEffect,
  useReducer,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type { SetupChoice, SetupStepId } from "../../../shared/onboarding.js";
import mark from "../assets/mark.svg";
import { Icon } from "../Icons";
import { AdbStep } from "./AdbStep";
import { AgentsStep } from "./AgentsStep";
import { MediaStep } from "./MediaStep";
import { PhoneStep } from "./PhoneStep";
import {
  canGoBack,
  createSetupFlowState,
  currentSetupStep,
  isLastSetupStep,
  legacySetupStepId,
  setupFlowReducer,
  setupStepIsDone,
  type SetupFlowState,
} from "./setupReducer";
import type { DetectedAgent } from "./setupDetection";
import {
  SETUP_FLOW_STEP_INFO,
  SETUP_FLOW_STEPS,
  type SetupFlowStepId,
} from "./setupSteps";
import { SwitchStep } from "./SwitchStep";
import { WelcomeStep } from "./WelcomeStep";

const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

export interface SetupFlowProps {
  readonly onDone?: () => void;
  readonly detectedAgents?: readonly DetectedAgent[];
  /** Legacy props kept while the current App shell is replaced; the six-step flow only needs onDone. */
  readonly initialStep?: SetupStepId;
  readonly completedSteps?: readonly SetupStepId[];
  readonly onStepComplete?: (step: SetupStepId) => void;
  readonly onSkip?: () => void;
  readonly onFinish?: (choice: SetupChoice) => void;
}

function initialState(init: {
  readonly initialStep: SetupStepId | undefined;
  readonly completedSteps: readonly SetupStepId[] | undefined;
}): SetupFlowState {
  const initial =
    init.initialStep === undefined ? undefined : legacySetupStepId(init.initialStep);
  const completed = (init.completedSteps ?? [])
    .map((step) => legacySetupStepId(step))
    .filter((step): step is SetupFlowStepId => step !== undefined);
  return createSetupFlowState(initial, completed);
}

/**
 * First-launch setup in six steps: Welcome, ADB, Phone, Switch, Audio and video, Agents.
 * Progress is reported through onDone; the legacy props keep the current App trigger working.
 */
export function SetupFlow({
  onDone,
  detectedAgents,
  initialStep,
  completedSteps,
  onSkip,
  onFinish,
}: SetupFlowProps) {
  const [state, dispatch] = useReducer(setupFlowReducer, { initialStep, completedSteps }, initialState);
  const shellRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    shellRef.current?.focus();
  }, []);

  const step = currentSetupStep(state);
  const info = SETUP_FLOW_STEP_INFO[step];
  const total = SETUP_FLOW_STEPS.length;

  const complete = (skipped: boolean): void => {
    if (skipped) onSkip?.();
    else onFinish?.("use");
    onDone?.();
  };

  const goNext = (): void => {
    const last = isLastSetupStep(state);
    dispatch({ type: "next" });
    if (last) complete(false);
  };

  const skipStep = (): void => {
    const last = isLastSetupStep(state);
    dispatch({ type: "skip" });
    if (last) complete(false);
  };

  const skipSetup = (): void => {
    complete(true);
  };

  const goBack = (): void => {
    if (canGoBack(state)) dispatch({ type: "back" });
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      if (event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      skipSetup();
      return;
    }
    if (event.key !== "Tab") return;
    const items = Array.from(shellRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
      (element) => element.offsetParent !== null,
    );
    const first = items[0];
    const end = items[items.length - 1];
    if (first === undefined || end === undefined) return;
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === shellRef.current || !shellRef.current?.contains(active)) {
        event.preventDefault();
        end.focus();
      }
    } else if (active === end || active === shellRef.current || !shellRef.current?.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      ref={shellRef}
      className="setup-shell"
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-title"
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <header className="setup-topbar">
        <div className="setup-brand">
          <img className="setup-brand-mark" src={mark} alt="" />
          <span className="setup-brand-name">Ghosthands</span>
          <span className="setup-brand-sub">Set up Ghosthands</span>
        </div>
        <span className="setup-step-count">
          Step {state.index + 1} of {total}
        </span>
      </header>

      <div className="setup-body">
        <aside className="setup-sidebar" aria-label="Setup steps">
          <span className="label setup-sidebar-label">Setup</span>
          <ol className="setup-step-list">
            {SETUP_FLOW_STEPS.map((id, index) => {
              const current = index === state.index;
              const done = setupStepIsDone(state, id);
              const itemInfo = SETUP_FLOW_STEP_INFO[id];
              return (
                <li
                  key={id}
                  className="setup-step-item"
                  data-current={current ? "true" : "false"}
                  data-done={done ? "true" : "false"}
                  aria-current={current ? "step" : undefined}
                >
                  <span className="setup-step-mark" aria-hidden="true">
                    {current ? (
                      <span className="setup-step-dot" />
                    ) : done ? (
                      <Icon name="check" size="sm" />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <span>{itemInfo.label}</span>
                </li>
              );
            })}
          </ol>
          <span className="setup-sidebar-foot">You can change this later in Settings.</span>
        </aside>

        <div className="setup-main-col">
          <main className="setup-content">
            <div className="setup-content-inner">
              <header className="setup-page-head">
                <h1 id="setup-title" className="setup-page-title">
                  {info.title}
                </h1>
                <p className="setup-page-sub">{info.subtitle}</p>
              </header>

              {step === "welcome" && <WelcomeStep onConnect={goNext} />}
              {step === "adb" && <AdbStep />}
              {step === "phone" && <PhoneStep />}
              {step === "switch" && <SwitchStep />}
              {step === "media" && <MediaStep />}
              {step === "agents" && (
                <AgentsStep {...(detectedAgents === undefined ? {} : { detectedAgents })} />
              )}
            </div>
          </main>

          <footer className="setup-footer">
            {state.index > 0 && (
              <button type="button" className="btn" onClick={goBack}>
                <Icon name="back" size="sm" />
                Back
              </button>
            )}
            {step === "welcome" ? (
              <button type="button" className="btn" onClick={skipSetup}>
                Skip setup
              </button>
            ) : info.optional ? (
              <button type="button" className="btn ghost" onClick={skipStep}>
                Skip this step
              </button>
            ) : null}
            <span className="setup-spacer" />
            <button type="button" className="btn primary" onClick={goNext}>
              Continue
            </button>
          </footer>
        </div>
      </div>
    </div>
  );
}
