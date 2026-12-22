import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import mark from "../assets/mark.svg";
import { SETUP_STEP_IDS, type SetupChoice, type SetupStepId } from "../../../shared/onboarding.js";
import type { ConnectAdbInfo } from "../../../shared/connect.js";
import { AdbSetup } from "../AdbSetup";
import { ConnectWizard } from "../connect/ConnectWizard";
import { Icon } from "../Icons";
import { CameraSetupStep } from "./CameraSetupStep";
import { SETUP_CHOICE_OPTIONS } from "./setupChoices";

const STEP_TITLES: Readonly<Record<SetupStepId, string>> = {
  welcome: "Welcome",
  adb: "Get adb",
  connect: "Connect a phone",
  choice: "What next",
  media: "Camera and audio",
};

const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

/**
 * First-launch setup: welcome, adb check, Connect wizard and a first choice.
 * Progress is reported to App, which saves it through validated IPC.
 */
function adbErrorInfo(error: unknown): ConnectAdbInfo {
  return {
    adbPath: "",
    platform: "unknown",
    error: error instanceof Error ? error.message : String(error),
  };
}

export function SetupFlow({
  initialStep,
  completedSteps,
  onStepComplete,
  onSkip,
  onFinish,
}: {
  readonly initialStep: SetupStepId;
  readonly completedSteps: readonly SetupStepId[];
  readonly onStepComplete: (step: SetupStepId) => void;
  readonly onSkip: () => void;
  readonly onFinish: (choice: SetupChoice) => void;
}) {
  const [step, setStep] = useState<SetupStepId>(initialStep);
  const [choice, setChoice] = useState<SetupChoice>();
  const [adbInfo, setAdbInfo] = useState<ConnectAdbInfo>();
  const [checkingAdb, setCheckingAdb] = useState(initialStep === "adb");
  const dialogRef = useRef<HTMLDivElement>(null);

  const index = SETUP_STEP_IDS.indexOf(step);

  const loadAdbInfo = useCallback(async (): Promise<void> => {
    try {
      setAdbInfo(await window.ghosthands.connectAdbInfo());
    } catch (error) {
      setAdbInfo(adbErrorInfo(error));
    } finally {
      setCheckingAdb(false);
    }
  }, []);

  useEffect(() => {
    if (step !== "adb") return;
    let cancelled = false;
    void window.ghosthands.connectAdbInfo().then(
      (info) => {
        if (cancelled) return;
        setAdbInfo(info);
        setCheckingAdb(false);
      },
      (error: unknown) => {
        if (cancelled) return;
        setAdbInfo(adbErrorInfo(error));
        setCheckingAdb(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [step]);

  const checkAdbAgain = (): void => {
    setCheckingAdb(true);
    void loadAdbInfo();
  };

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  const goNext = (): void => {
    onStepComplete(step);
    const next = SETUP_STEP_IDS[index + 1];
    if (next !== undefined) {
      if (next === "adb") setCheckingAdb(true);
      setStep(next);
    }
  };

  const goBack = (): void => {
    const previous = SETUP_STEP_IDS[index - 1];
    if (previous !== undefined) {
      if (previous === "adb") setCheckingAdb(true);
      setStep(previous);
    }
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onSkip();
      return;
    }
    if (event.key !== "Tab") return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (element) => element.offsetParent !== null,
    );
    const first = items[0];
    const end = items[items.length - 1];
    if (first === undefined || end === undefined) return;
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === event.currentTarget || !event.currentTarget.contains(active)) {
        event.preventDefault();
        end.focus();
      }
    } else if (active === end || active === event.currentTarget || !event.currentTarget.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  const adbFound = adbInfo !== undefined && adbInfo.error === undefined;
  const alreadyDone = completedSteps.includes(step);

  return (
    <div className="onboarding-backdrop" role="presentation">
      <div
        ref={dialogRef}
        className="setup-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="setup-title"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <header className="setup-head">
          <div className="setup-brand">
            <img className="setup-mark" src={mark} alt="" />
            <div>
              <span className="label">Setup</span>
              <h2 id="setup-title" className="heading setup-title">
                {STEP_TITLES[step]}
              </h2>
            </div>
          </div>
          <span className="small muted">
            Step {index + 1} of {SETUP_STEP_IDS.length}
          </span>
        </header>

        <div className="setup-body">
          {step === "welcome" && (
            <div className="setup-centered">
              <h3 className="setup-headline">Your phone, on your PC.</h3>
              <p className="body">
                Ghosthands mirrors Android screens, lets agents use them with your permission, and shows every action.
              </p>
              <p className="body">It is free, open source and needs no account. Everything runs on this computer.</p>
            </div>
          )}

          {step === "adb" && (
            <div className="setup-stack">
              <p className="body">
                Ghosthands uses adb to talk to Android phones. It looks for an existing adb first.
              </p>
              <div className="setup-status">
                {checkingAdb ? (
                  <p className="small muted">Checking for adb.</p>
                ) : adbFound && adbInfo !== undefined ? (
                  <p className="small setup-ok">
                    <Icon name="check" size="sm" /> adb found at <code className="code">{adbInfo.adbPath}</code>.
                  </p>
                ) : (
                  <p className="small muted">
                    No working adb found yet. Install Android platform tools or use the download below.
                  </p>
                )}
                <div className="setup-actions">
                  <button type="button" className="btn xs" onClick={checkAdbAgain} disabled={checkingAdb}>
                    {checkingAdb ? "Checking" : "Check again"}
                  </button>
                </div>
              </div>
              <AdbSetup
                error={adbInfo?.error}
                onInstalled={checkAdbAgain}
              />
            </div>
          )}

          {step === "connect" && (
            <div className="setup-stack">
              <p className="body">
                Plug in a phone with USB debugging on, or pair one over Wi-Fi. Nothing opens on the phone until you choose a
                screen.
              </p>
              <ConnectWizard embedded onClose={goNext} />
            </div>
          )}

          {step === "choice" && (
            <div className="setup-stack">
              <p className="body">Pick what you want to do first. Ghosthands turns on the modes that help with it.</p>
              <div className="setup-choices" role="group" aria-label="What do you want to do first">
                {SETUP_CHOICE_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className="setup-choice"
                    aria-pressed={choice === option.id}
                    onClick={() => setChoice(option.id)}
                  >
                    <span className="setup-choice-label">{option.label}</span>
                    <span className="small muted">{option.body}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === "media" && <CameraSetupStep />}
        </div>

        <footer className="setup-foot">
          <button type="button" className="btn sm ghost" onClick={onSkip}>
            Skip setup
          </button>
          <span className="setup-spacer" />
          {step !== "welcome" && (
            <button type="button" className="btn sm" onClick={goBack} disabled={index === 0}>
              Back
            </button>
          )}
          {step === "choice" && choice !== "camera" && (
            <button type="button" className="btn sm" disabled={choice === undefined} onClick={() => goNext()}>
              Set up camera and audio
            </button>
          )}
          {step === "media" || (step === "choice" && choice !== "camera") ? (
            <button
              type="button"
              className="btn sm primary"
              disabled={choice === undefined}
              onClick={() => {
                if (choice !== undefined) onFinish(choice);
              }}
            >
              Finish setup
            </button>
          ) : (
            <button
              type="button"
              className="btn sm primary"
              disabled={step === "choice" && choice === undefined}
              onClick={goNext}
            >
              {step === "welcome" ? "Get started" : "Continue"}
            </button>
          )}
        </footer>
        {alreadyDone && (
          <span className="sr-only" aria-live="polite">
            You are revisiting this step.
          </span>
        )}
      </div>
    </div>
  );
}
