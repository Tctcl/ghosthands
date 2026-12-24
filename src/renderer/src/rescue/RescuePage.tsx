import { useCallback, useEffect, useState } from "react";
import type { DeviceListResult } from "../../../shared/api.js";
import { displayName, isReady, type Device } from "../../../shared/devices.js";
import { appendRecordedStep, type Macro, type MacroStep } from "../../../shared/macros.js";
import type { EmulatorCreateResult, EmulatorInfo, FastbootInfo, SpeechInfo } from "../../../shared/rescue.js";
import { PairingCodeForm } from "../connect/PairingCodeForm";
import { ScreenView } from "../ScreenView";
import type { MacrosView } from "../useMacros";
import { AndroidFileCopy } from "../workspace/AndroidFileCopy";
import { StepEditor } from "../workspace/StepEditor";
import { InstructionsDialog } from "./InstructionsDialog";

const STEPS = [
  {
    id: "wrong",
    title: "What is wrong",
    desc: "The phone's screen or touch doesn't work. Charge it, plug in an OTG keyboard and check that keys wake it. This needs the phone's PIN or pattern; Ghosthands doesn't get around a lock you can't open.",
    checkpoint: "The phone still responds to keys or sound, and you know its PIN, pattern or password.",
  },
  {
    id: "identify",
    title: "Identify via fastboot",
    desc: "Power the phone off, hold Power and Volume down until the bootloader appears, connect it by USB, then click Identify. Fastboot is read-only here.",
    checkpoint: "Model and codename match the phone in your hand.",
  },
  {
    id: "twin",
    title: "Build the twin",
    desc: "Ghosthands picks a Pixel profile and the Play Store image that matches the identified phone's Android version. Create and start the twin, then wait for it to appear as a ready device.",
    checkpoint: "The twin boots to Android and appears as a ready device.",
  },
  {
    id: "rehearse",
    title: "Rehearse",
    desc: "Use the twin's screen on the left with your keyboard. Record the route, add checkpoints for text you expect and voice steps for the PC to speak.",
    checkpoint: "The twin reaches the screen you need, with checkpoints passing.",
  },
  {
    id: "phone",
    title: "Type it on your phone",
    desc: "Pick the phone to work on, then run the saved macro. Keys go through scrcpy's UHID keyboard, which also works on the lock screen. You can also type the sequence with an OTG keyboard.",
    checkpoint: "The phone reaches the same screen as the twin.",
  },
  {
    id: "pair",
    title: "Pair over Wi-Fi",
    desc: "Turn on Wireless debugging on the phone, then pair with its IP address, pairing port, 6-digit code and connect port. Ghosthands remembers paired phones and reconnects them.",
    checkpoint: "The phone appears as a ready Wi-Fi device.",
  },
  {
    id: "copy",
    title: "Copy files",
    desc: "Pick folders under /sdcard and a folder on this PC. Ghosthands copies with adb pull, shows progress and never deletes anything on the phone.",
    checkpoint: "Files arrive in the folder you picked.",
  },
] as const;

type StepId = (typeof STEPS)[number]["id"];

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function CheckMark() {
  return (
    <svg className="rescue-check" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Seven steps for a phone with a broken screen or touch, beside the phone or its practice twin. */
export function RescuePage({
  devices,
  result,
  macros,
  onUserInput,
}: {
  readonly devices: readonly Device[];
  readonly result: DeviceListResult | undefined;
  readonly macros: MacrosView;
  readonly onUserInput: (serial: string) => void;
}) {
  const ready = devices.filter(isReady);
  const twinDevice = ready.find((device) => device.serial.startsWith("emulator-"));
  const realDevices = ready.filter((device) => !device.serial.startsWith("emulator-"));
  const [stepIndex, setStepIndex] = useState(0);
  const [selectedSerial, setSelectedSerial] = useState<string>();
  const activeSerial =
    selectedSerial !== undefined && ready.some((device) => device.serial === selectedSerial)
      ? selectedSerial
      : (realDevices[0]?.serial ?? twinDevice?.serial);
  const activeDevice = ready.find((device) => device.serial === activeSerial);
  const realDevice = realDevices.find((device) => device.serial === activeSerial) ?? realDevices[0];
  const complete = stepIndex >= STEPS.length;
  const currentStep = complete ? undefined : STEPS[stepIndex];
  const stepId: StepId | undefined = currentStep?.id;
  const stageDevice = stepId === "rehearse" ? twinDevice : stepId === "phone" ? activeDevice : realDevice;
  // A screen starts only when the user asks for it.
  const [shownSerials, setShownSerials] = useState<readonly string[]>([]);

  // Fastboot identify
  const [fastboot, setFastboot] = useState<FastbootInfo>();
  const [fastbootError, setFastbootError] = useState<string>();
  const [fastbootMessage, setFastbootMessage] = useState<string>();
  const [fastbootBusy, setFastbootBusy] = useState(false);

  // Emulator twin
  const [emulatorInfo, setEmulatorInfo] = useState<EmulatorInfo>();
  const [emulatorError, setEmulatorError] = useState<string>();
  const [emulatorResult, setEmulatorResult] = useState<EmulatorCreateResult>();
  const [emulatorBusy, setEmulatorBusy] = useState(false);

  // Speech
  const [speech, setSpeech] = useState<SpeechInfo>();

  // Rehearsal and macros
  const [recording, setRecording] = useState(false);
  const [draftSteps, setDraftSteps] = useState<readonly MacroStep[]>([]);
  const [macroName, setMacroName] = useState("");
  const [checkpointText, setCheckpointText] = useState("");
  const [voiceText, setVoiceText] = useState("");
  const [saving, setSaving] = useState(false);
  const [draftMessage, setDraftMessage] = useState<{ readonly ok: boolean; readonly text: string }>();
  const [macroId, setMacroId] = useState("");
  const [running, setRunning] = useState(false);
  const [runMessage, setRunMessage] = useState<{ readonly ok: boolean; readonly text: string }>();
  const [speakMessage, setSpeakMessage] = useState<{ readonly ok: boolean; readonly text: string }>();
  const [exporting, setExporting] = useState<Macro>();
  const activeMacro = macros.macros.find((macro) => macro.id === macroId) ?? macros.macros[0];

  // File rescue
  const [destination, setDestination] = useState<string>();
  const [destinationError, setDestinationError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    window.ghosthands
      .speechInfo()
      .then((info) => {
        if (!cancelled) setSpeech(info);
      })
      .catch((error: unknown) => {
        if (!cancelled) setSpeech({ available: false, backend: "none", reason: errorText(error) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const product = fastboot?.product;
  useEffect(() => {
    let cancelled = false;
    window.ghosthands
      .emulatorInfo(product)
      .then((info) => {
        if (!cancelled) setEmulatorInfo(info);
      })
      .catch((error: unknown) => {
        if (!cancelled) setEmulatorError(errorText(error));
      });
    return () => {
      cancelled = true;
    };
  }, [product]);

  const selectPhone = (serial: string): void => {
    setSelectedSerial(serial);
    setRecording(false);
  };

  const identify = async (): Promise<void> => {
    setFastbootBusy(true);
    setFastbootError(undefined);
    setFastbootMessage(undefined);
    try {
      const outcome = await window.ghosthands.fastbootIdentify();
      if (outcome.ok) setFastboot(outcome.info);
      else {
        setFastboot(undefined);
        setFastbootError(outcome.error);
      }
    } catch (error) {
      setFastbootError(errorText(error));
    } finally {
      setFastbootBusy(false);
    }
  };

  const rebootFastboot = async (): Promise<void> => {
    if (fastboot === undefined) return;
    setFastbootBusy(true);
    setFastbootError(undefined);
    setFastbootMessage(undefined);
    try {
      const outcome = await window.ghosthands.fastbootReboot(fastboot.serial);
      if (outcome.ok) setFastbootMessage(outcome.message);
      else setFastbootError(outcome.error);
    } catch (error) {
      setFastbootError(errorText(error));
    } finally {
      setFastbootBusy(false);
    }
  };

  const createTwin = async (): Promise<void> => {
    setEmulatorBusy(true);
    setEmulatorError(undefined);
    setEmulatorResult(undefined);
    try {
      const input =
        fastboot !== undefined && /^[a-z0-9_]{1,32}$/i.test(fastboot.product)
          ? { product: fastboot.product.toLowerCase() }
          : {};
      const outcome = await window.ghosthands.emulatorCreate(input);
      setEmulatorResult(outcome);
      if (!outcome.ok && outcome.sdkmanagerCommand !== undefined) setEmulatorInfo(await window.ghosthands.emulatorInfo(product));
    } catch (error) {
      setEmulatorError(errorText(error));
    } finally {
      setEmulatorBusy(false);
    }
  };

  const onRecordedStep = useCallback((step: MacroStep) => {
    setDraftSteps((previous) => appendRecordedStep(previous, step));
  }, []);

  const addStep = (step: MacroStep): void => {
    setDraftSteps((previous) => appendRecordedStep(previous, step));
    setDraftMessage(undefined);
  };

  const saveDraft = async (): Promise<void> => {
    const name = macroName.trim();
    if (name === "" || draftSteps.length === 0) return;
    setSaving(true);
    const saved = await macros.saveNew(name, draftSteps);
    setSaving(false);
    if (saved) {
      setDraftSteps([]);
      setRecording(false);
      setMacroName("");
      setDraftMessage({ ok: true, text: `Saved ${name}.` });
    } else {
      setDraftMessage({ ok: false, text: "Could not save the macro. Check the name and try again." });
    }
  };

  const runMacro = async (): Promise<void> => {
    if (activeSerial === undefined || activeMacro === undefined) return;
    setRunMessage(undefined);
    setRunning(true);
    try {
      const message = await macros.run(activeSerial, activeMacro.id);
      setRunMessage({ ok: message.ok, text: message.message });
    } catch (error) {
      setRunMessage({ ok: false, text: errorText(error) });
    } finally {
      setRunning(false);
    }
  };

  const previewVoice = async (): Promise<void> => {
    const text = voiceText.trim();
    if (text === "") return;
    setSpeakMessage(undefined);
    try {
      const outcome = await window.ghosthands.speak(text);
      setSpeakMessage({ ok: outcome.ok, text: outcome.ok ? outcome.message : outcome.error });
    } catch (error) {
      setSpeakMessage({ ok: false, text: errorText(error) });
    }
  };

  const chooseDestination = async (): Promise<void> => {
    setDestinationError(undefined);
    try {
      const outcome = await window.ghosthands.rescueChooseFolder();
      if (outcome.ok) setDestination(outcome.path);
      else if (outcome.cancelled !== true) setDestinationError(outcome.error);
    } catch (error) {
      setDestinationError(errorText(error));
    }
  };

  return (
    <div className="rescue-workspace">
      <section className="rescue-stage" aria-label="Rescue stage">
        <header className="rescue-stage-head">
          <div>
            <h1 className="heading">Rescue</h1>
            <p className="small muted">For a phone with a broken screen or touch.</p>
          </div>
          {stageDevice !== undefined && <span className="small muted">On {displayName(stageDevice)}</span>}
        </header>
        {stageDevice !== undefined && shownSerials.includes(stageDevice.serial) ? (
          <div className="rescue-stage-screen">
            <ScreenView
              key={stageDevice.serial}
              serial={stageDevice.serial}
              name={displayName(stageDevice)}
              uhidKeyboard
              onUserInput={() => onUserInput(stageDevice.serial)}
              record={{ active: recording && stepId === "rehearse", onStep: onRecordedStep }}
            />
          </div>
        ) : (
          <div className="rescue-phone-outline" aria-live="polite">
            <div className="rescue-outline-phone">
              <div className="rescue-outline-screen">
                {stageDevice === undefined ? (
                  <p className="small muted">
                    {stepId === "rehearse"
                      ? "The twin shows up here once it runs."
                      : "Your phone shows up here once it is connected."}
                  </p>
                ) : (
                  <>
                    <p className="small muted">{displayName(stageDevice)} is ready.</p>
                    <button
                      type="button"
                      className="btn sm primary"
                      data-usage="screen-start"
                      onClick={() => setShownSerials((list) => [...list, stageDevice.serial])}
                    >
                      Show screen
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      <aside className="rescue-panel" aria-label="Rescue steps">
        <header className="rescue-panel-head">
          <div>
            <h2 className="tile-title">Seven steps</h2>
            <p className="small muted">Rehearse on a twin, then run it on the phone.</p>
          </div>
          <span className="small muted">{complete ? "7 of 7 done" : `Step ${stepIndex + 1} of 7`}</span>
        </header>

        <div
          className="rescue-progress"
          role="progressbar"
          aria-label="Rescue progress"
          aria-valuemin={0}
          aria-valuemax={STEPS.length}
          aria-valuenow={Math.min(stepIndex, STEPS.length)}
        >
          <span style={{ width: `${(Math.min(stepIndex, STEPS.length) / STEPS.length) * 100}%` }} />
        </div>

        <ol className="rescue-step-list" aria-label="Rescue steps">
          {STEPS.map((step, index) => (
            <li key={step.id}>
              <button
                type="button"
                className={`rescue-step-button${index < stepIndex ? " done" : ""}${index === stepIndex ? " current" : ""}`}
                aria-current={index === stepIndex ? "step" : undefined}
                onClick={() => setStepIndex(index)}
              >
                <span className="rescue-step-num">{index < stepIndex ? <CheckMark /> : index + 1}</span>
                <span className="rescue-step-name">{step.title}</span>
                {index === stepIndex && <span className="rescue-step-now">Now</span>}
              </button>
            </li>
          ))}
        </ol>

        <div className="rescue-current-card">
          {complete ? (
            <>
              <div className="section-head">
                <span className="label">Complete</span>
                <span className="small muted">7 of 7 done</span>
              </div>
              <h3 className="rescue-current-title">All seven steps done</h3>
              <p className="small muted">
                The twin is rehearsed and the sequence is saved. Review any step or copy files when you are ready.
              </p>
              <div className="rescue-checkpoint">
                <span className="label">Checkpoints</span>
                <span className="small">All 7 checkpoints checked.</span>
              </div>
            </>
          ) : (
            currentStep !== undefined && (
              <>
                <div className="section-head">
                  <span className="label">Current step</span>
                  <span className="small muted">Step {stepIndex + 1} of 7</span>
                </div>
                <h3 className="rescue-current-title">{currentStep.title}</h3>
                <p className="small muted rescue-current-desc">{currentStep.desc}</p>
                <div className="rescue-checkpoint">
                  <span className="label">Checkpoint</span>
                  <span className="small">{currentStep.checkpoint}</span>
                </div>
                {stepId === "wrong" && (
                  <ul className="rescue-check-list small">
                    <li>Charge the phone for a while and check that it still vibrates or makes a sound when it starts.</li>
                    <li>Plug a USB OTG keyboard into the phone. Many phones wake when you press a key.</li>
                    <li>Try the phone's PIN followed by Enter. Pattern locks usually cannot be typed on a keyboard.</li>
                    <li>Ghosthands cannot bypass the lock screen, remove a Google account or decrypt a phone without its PIN.</li>
                  </ul>
                )}
                {stepId === "identify" && (
                  <div className="rescue-step-body">
                    <ol className="rescue-steps small">
                      <li>Power the phone off.</li>
                      <li>Hold Power and Volume down together until the bootloader screen appears.</li>
                      <li>Connect the phone to this PC with a USB cable, then click Identify.</li>
                    </ol>
                    <div className="rescue-actions">
                      <button type="button" className="btn sm" disabled={fastbootBusy} onClick={() => void identify()}>
                        {fastbootBusy ? "Checking" : "Identify"}
                      </button>
                      {fastboot !== undefined && (
                        <button type="button" className="btn sm" disabled={fastbootBusy} onClick={() => void rebootFastboot()}>
                          Reboot phone
                        </button>
                      )}
                    </div>
                    {fastbootError !== undefined && (
                      <p className="small error-text" role="alert">
                        {fastbootError}
                      </p>
                    )}
                    {fastbootMessage !== undefined && (
                      <p className="small rescue-status" role="status">
                        {fastbootMessage}
                      </p>
                    )}
                    {fastboot !== undefined && (
                      <dl className="rescue-facts small">
                        <dt>Model</dt>
                        <dd>{fastboot.model}</dd>
                        <dt>Codename</dt>
                        <dd className="code">{fastboot.product === "" ? "unknown" : fastboot.product}</dd>
                        <dt>Serial</dt>
                        <dd className="code">{fastboot.serial}</dd>
                        {fastboot.bootloaderVersion !== undefined && (
                          <>
                            <dt>Bootloader</dt>
                            <dd className="code">{fastboot.bootloaderVersion}</dd>
                          </>
                        )}
                        {fastboot.slot !== undefined && (
                          <>
                            <dt>Slot</dt>
                            <dd className="code">
                              {fastboot.slot}
                              {fastboot.slotCount === undefined ? "" : ` of ${fastboot.slotCount}`}
                            </dd>
                          </>
                        )}
                      </dl>
                    )}
                  </div>
                )}
                {stepId === "twin" && (
                  <div className="rescue-step-body">
                    {emulatorError !== undefined && (
                      <p className="small error-text" role="alert">
                        {emulatorError}
                      </p>
                    )}
                    {emulatorInfo === undefined && emulatorError === undefined && (
                      <p className="small muted">Looking for the Android SDK.</p>
                    )}
                    {emulatorInfo !== undefined && !emulatorInfo.sdkFound && (
                      <p className="small muted">
                        No Android SDK was found. Install Android Studio, or set ANDROID_HOME to your SDK folder, then open
                        this page again.
                      </p>
                    )}
                    {emulatorInfo?.sdkFound === true && (
                      <>
                        {emulatorInfo.sdkRoot !== undefined && (
                          <p className="small muted">
                            SDK: <code className="code">{emulatorInfo.sdkRoot}</code>
                          </p>
                        )}
                        <p className="small">
                          Target API level: {emulatorInfo.recommendedApi}
                          {fastboot === undefined ? " (generic default)" : ` for ${fastboot.model}`}.
                        </p>
                        {emulatorInfo.recommendedImage !== undefined ? (
                          <p className="small">
                            Installed image: Android {emulatorInfo.recommendedImage.apiLevel}{" "}
                            {emulatorInfo.recommendedImage.tag} ({emulatorInfo.recommendedImage.abi}).
                          </p>
                        ) : (
                          <div className="rescue-missing">
                            <p className="small">
                              The Play Store image for Android {emulatorInfo.recommendedApi} is not installed. Run this
                              command in a terminal, then click Refresh:
                            </p>
                            <pre className="snippet">{emulatorInfo.missingImageCommand}</pre>
                          </div>
                        )}
                        <div className="rescue-actions">
                          <button type="button" className="btn sm primary" disabled={emulatorBusy} onClick={() => void createTwin()}>
                            {emulatorBusy ? "Starting" : "Create and start twin"}
                          </button>
                          <button
                            type="button"
                            className="link-button"
                            onClick={() => {
                              void window.ghosthands.emulatorInfo(product).then(setEmulatorInfo, (error: unknown) => setEmulatorError(errorText(error)));
                            }}
                          >
                            Refresh
                          </button>
                        </div>
                      </>
                    )}
                    {emulatorResult !== undefined && (
                      <p className={emulatorResult.ok ? "small rescue-status" : "small error-text"} role="status">
                        {emulatorResult.ok ? emulatorResult.message : emulatorResult.error}
                        {!emulatorResult.ok && emulatorResult.sdkmanagerCommand !== undefined && (
                          <>
                            {" "}
                            <code className="code">{emulatorResult.sdkmanagerCommand}</code>
                          </>
                        )}
                      </p>
                    )}
                  </div>
                )}
                {stepId === "rehearse" && (
                  <div className="rescue-step-body">
                    {twinDevice === undefined && (
                      <p className="small muted">Start the twin in step 3 first. You can still add steps by hand.</p>
                    )}
                    <div className="rescue-actions">
                      {recording ? (
                        <button type="button" className="btn sm" onClick={() => setRecording(false)}>
                          Stop recording
                        </button>
                      ) : (
                        <button type="button" className="btn sm primary" disabled={twinDevice === undefined} onClick={() => setRecording(true)}>
                          Record
                        </button>
                      )}
                      {recording && (
                        <span className="small rescue-recording" role="status">
                          <span className="dot live" /> Recording keys and typing
                        </span>
                      )}
                    </div>
                    <div className="rescue-form-row">
                      <label className="small rescue-field">
                        Checkpoint text
                        <input
                          className="rescue-input"
                          type="text"
                          value={checkpointText}
                          maxLength={500}
                          placeholder="Developer options"
                          onChange={(event) => setCheckpointText(event.target.value)}
                        />
                      </label>
                      <button
                        type="button"
                        className="btn sm"
                        disabled={checkpointText.trim() === ""}
                        onClick={() => {
                          addStep({ kind: "checkpoint", text: checkpointText.trim() });
                          setCheckpointText("");
                        }}
                      >
                        Add checkpoint
                      </button>
                    </div>
                    <div className="rescue-form-row">
                      <label className="small rescue-field">
                        Voice step
                        <input
                          className="rescue-input"
                          type="text"
                          value={voiceText}
                          maxLength={500}
                          placeholder="Hey Google, open developer options"
                          onChange={(event) => setVoiceText(event.target.value)}
                        />
                      </label>
                      <div className="rescue-actions">
                        <button
                          type="button"
                          className="btn sm"
                          disabled={voiceText.trim() === ""}
                          onClick={() => {
                            addStep({ kind: "voice", text: voiceText.trim() });
                            setVoiceText("");
                          }}
                        >
                          Add voice step
                        </button>
                        <button
                          type="button"
                          className="btn sm"
                          disabled={speech?.available !== true || voiceText.trim() === ""}
                          onClick={() => void previewVoice()}
                        >
                          Speak
                        </button>
                      </div>
                    </div>
                    {speakMessage !== undefined && (
                      <p className={speakMessage.ok ? "small rescue-status" : "small error-text"} role="status">
                        {speakMessage.text}
                      </p>
                    )}
                    <div className="section-head">
                      <span className="label">Recorded steps</span>
                      <span className="small muted">{draftSteps.length}</span>
                    </div>
                    <StepEditor steps={draftSteps} onChange={setDraftSteps} />
                    <div className="rescue-form-row">
                      <label className="small rescue-field">
                        Macro name
                        <input
                          className="rescue-input"
                          type="text"
                          value={macroName}
                          maxLength={100}
                          placeholder="Dead screen rescue"
                          onChange={(event) => setMacroName(event.target.value)}
                        />
                      </label>
                      <div className="rescue-actions">
                        <button
                          type="button"
                          className="btn sm primary"
                          disabled={saving || macroName.trim() === "" || draftSteps.length === 0}
                          onClick={() => void saveDraft()}
                        >
                          Save macro
                        </button>
                        <button
                          type="button"
                          className="btn sm"
                          disabled={saving || draftSteps.length === 0}
                          onClick={() => {
                            setDraftSteps([]);
                            setRecording(false);
                          }}
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                    {draftMessage !== undefined && (
                      <p className={draftMessage.ok ? "small rescue-status" : "small error-text"} role="status">
                        {draftMessage.text}
                      </p>
                    )}
                  </div>
                )}
                {stepId === "phone" && (
                  <div className="rescue-step-body">
                    {ready.length === 0 ? (
                      <p className="small muted">
                        No ready phone yet. Start the twin, plug in a phone with USB debugging on, or pair one over Wi-Fi.
                      </p>
                    ) : (
                      <label className="small rescue-field">
                        Phone to work on
                        <select
                          className="rescue-input rescue-select"
                          value={activeSerial ?? ""}
                          onChange={(event) => selectPhone(event.target.value)}
                        >
                          {ready.map((device) => (
                            <option key={device.serial} value={device.serial}>
                              {displayName(device)} ({device.serial})
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <div className="section-head">
                      <span className="label">Saved macros</span>
                      <span className="small muted">{macros.macros.length}</span>
                    </div>
                    {macros.macros.length === 0 ? (
                      <p className="small muted">No macros saved yet. Record and save one in Rehearse.</p>
                    ) : (
                      <>
                        <label className="small rescue-field">
                          Macro
                          <select
                            className="rescue-input rescue-select"
                            value={activeMacro?.id ?? ""}
                            onChange={(event) => setMacroId(event.target.value)}
                          >
                            {macros.macros.map((macro) => (
                              <option key={macro.id} value={macro.id}>
                                {macro.name} ({macro.steps.length} steps)
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="rescue-actions">
                          <button
                            type="button"
                            className="btn sm primary"
                            disabled={running || activeMacro === undefined || activeSerial === undefined}
                            onClick={() => void runMacro()}
                          >
                            {running ? "Running" : "Run on phone"}
                          </button>
                          <button
                            type="button"
                            className="btn sm"
                            disabled={activeMacro === undefined}
                            onClick={() => setExporting(activeMacro)}
                          >
                            Export instructions
                          </button>
                        </div>
                      </>
                    )}
                    {runMessage !== undefined && (
                      <p className={runMessage.ok ? "small rescue-status" : "small error-text"} role="status">
                        {runMessage.text}
                      </p>
                    )}
                    {macros.error !== undefined && (
                      <p className="small error-text" role="alert">
                        {macros.error}
                      </p>
                    )}
                  </div>
                )}
                {stepId === "pair" && (
                  <div className="rescue-step-body">
                    <p className="small muted">
                      Once Wireless debugging is on, pairing is the authorization. You don't need the USB debugging prompt on
                      the screen. Enter the IP address, the pairing port and code, then the connect port from Wireless
                      debugging.
                    </p>
                    <PairingCodeForm />
                    {ready.length > 0 && (
                      <p className="small muted">
                        Ready now: {ready.map((device) => `${displayName(device)} (${device.serial})`).join(", ")}.
                      </p>
                    )}
                  </div>
                )}
                {stepId === "copy" && (
                  <div className="rescue-step-body">
                    {activeSerial === undefined ? (
                      <p className="small muted">Once a phone or the emulator twin is ready, its folders appear here.</p>
                    ) : (
                      <>
                        <p className="small muted">From {activeDevice === undefined ? activeSerial : displayName(activeDevice)}</p>
                        <AndroidFileCopy
                          key={activeSerial}
                          serial={activeSerial}
                          reachable
                          destination={destination}
                          destinationError={destinationError}
                          onChooseDestination={chooseDestination}
                        />
                      </>
                    )}
                  </div>
                )}
              </>
            )
          )}
        </div>

        <div className="rescue-nav">
          <button
            type="button"
            className="btn"
            disabled={stepIndex === 0}
            onClick={() => setStepIndex((index) => Math.max(0, index - 1))}
          >
            Back
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={complete}
            onClick={() => setStepIndex((index) => Math.min(STEPS.length, index + 1))}
          >
            {stepIndex === STEPS.length - 1 ? "Finish step" : complete ? "Done" : "Next"}
          </button>
        </div>
        <p className="small muted rescue-panel-hint">
          File copies go only to a folder you pick. New pairings always need your click.
        </p>
      </aside>

      {result?.ok === false && (
        <p className="small error-text rescue-result-error" role="alert">
          {result.error}
        </p>
      )}
      {exporting !== undefined && (
        <InstructionsDialog macro={exporting} onClose={() => setExporting(undefined)} />
      )}
    </div>
  );
}
