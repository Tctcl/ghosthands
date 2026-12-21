import { useCallback, useEffect, useState } from "react";
import type { DeviceListResult } from "../../shared/api.js";
import { displayName, isReady, type Device } from "../../shared/devices.js";
import { appendRecordedStep, type Macro, type MacroStep } from "../../shared/macros.js";
import {
  macroStepInstruction,
  macroToHtml,
  macroToMarkdown,
  type EmulatorCreateResult,
  type EmulatorInfo,
  type FastbootInfo,
  type PullFolderResult,
  type SdcardFolderInfo,
  type SpeechInfo,
} from "../../shared/rescue.js";
import { PairOverWifiDialog } from "./PairOverWifiDialog";
import { ScreenView } from "./ScreenView";
import { StepEditor } from "./StepEditor";
import type { MacrosView } from "./useMacros";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function downloadText(fileName: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function safeFileName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned === "" ? "rescue-instructions" : cleaned;
}

/** Printable instructions for a keyboard-only rescue macro. */
export function RescueInstructionsDialog({ macro, onClose }: { macro: Macro; onClose: () => void }) {
  const markdown = macroToMarkdown(macro);
  const html = macroToHtml(macro);
  const [copied, setCopied] = useState<string>();
  const copy = async (): Promise<void> => {
    await window.ghosthands.copyText(markdown);
    setCopied("Copied the Markdown instructions.");
  };
  return (
    <div className="dialog-backdrop" role="presentation">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="rescue-instructions-title">
        <h2 id="rescue-instructions-title" className="heading">
          Instructions for {macro.name}
        </h2>
        <p className="body">
          These are the steps to type on the dead phone with an OTG keyboard. Print them, copy them or save them as a
          Markdown or HTML file.
        </p>
        <div className="rescue-instructions-print">
          <h3>{macro.name}</h3>
          <p>Keyboard-only steps for a phone with a dead screen. Use an OTG keyboard on the phone and type the keys exactly.</p>
          <ol>
            {macro.steps.map((step, index) => (
              <li key={`${index}-${step.kind}`}>{macroStepInstruction(step)}</li>
            ))}
          </ol>
        </div>
        <pre className="snippet rescue-markdown">{markdown}</pre>
        {copied !== undefined && (
          <p className="small rescue-status" role="status">
            {copied}
          </p>
        )}
        <div className="dialog-actions rescue-dialog-actions">
          <button type="button" className="button" onClick={() => void copy()}>
            Copy Markdown
          </button>
          <button
            type="button"
            className="button"
            onClick={() => downloadText(`${safeFileName(macro.name)}.md`, markdown, "text/markdown")}
          >
            Save Markdown
          </button>
          <button
            type="button"
            className="button"
            onClick={() => downloadText(`${safeFileName(macro.name)}.html`, html, "text/html")}
          >
            Save HTML
          </button>
          <button type="button" className="button" onClick={() => window.print()}>
            Print
          </button>
          <button type="button" className="button primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

/** Rescue mode: pair over Wi-Fi, identify a phone in fastboot, build an emulator twin, rehearse and copy files off. */
export function RescuePage({
  devices,
  result,
  macros,
}: {
  devices: readonly Device[];
  result: DeviceListResult | undefined;
  macros: MacrosView;
}) {
  const ready = devices.filter(isReady);
  const [selectedSerial, setSelectedSerial] = useState<string>();
  const activeSerial =
    selectedSerial !== undefined && ready.some((device) => device.serial === selectedSerial)
      ? selectedSerial
      : (ready.find((device) => device.serial.startsWith("emulator-"))?.serial ?? ready[0]?.serial);
  const activeDevice = ready.find((device) => device.serial === activeSerial);

  // Pair over Wi-Fi
  const [pairDialog, setPairDialog] = useState(false);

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
  const [runMessage, setRunMessage] = useState<{ readonly ok: boolean; readonly text: string }>();
  const [speakMessage, setSpeakMessage] = useState<{ readonly ok: boolean; readonly text: string }>();
  const [exporting, setExporting] = useState<Macro>();
  const activeMacro = macros.macros.find((macro) => macro.id === macroId) ?? macros.macros[0];

  // File rescue
  const [folders, setFolders] = useState<readonly SdcardFolderInfo[]>();
  const [folderError, setFolderError] = useState<string>();
  const [foldersBusy, setFoldersBusy] = useState(false);
  const [checkedFolders, setCheckedFolders] = useState<readonly string[]>([]);
  const [destination, setDestination] = useState<string>();
  const [destinationError, setDestinationError] = useState<string>();
  const [pulling, setPulling] = useState(false);
  const [progress, setProgress] = useState<{ readonly index: number; readonly total: number; readonly folder: string }>();
  const [pullResults, setPullResults] = useState<readonly PullFolderResult[]>([]);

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
    setFolders(undefined);
    setFolderError(undefined);
    setCheckedFolders([]);
    setPullResults([]);
    setProgress(undefined);
  };

  const loadFolders = useCallback(async (serial: string): Promise<void> => {
    try {
      const list = await window.ghosthands.rescueListFolders(serial);
      if (list.ok) {
        setFolders(list.folders);
        setFolderError(undefined);
        setCheckedFolders(list.folders.filter((folder) => !folder.path.includes("/Android/media/")).map((folder) => folder.name));
      } else {
        setFolders(undefined);
        setFolderError(list.error);
      }
    } catch (error) {
      setFolders(undefined);
      setFolderError(errorText(error));
    } finally {
      setFoldersBusy(false);
    }
  }, [setFoldersBusy]);

  useEffect(() => {
    if (activeSerial === undefined) return;
    let cancelled = false;
    const load = async (): Promise<void> => {
      try {
        const list = await window.ghosthands.rescueListFolders(activeSerial);
        if (cancelled) return;
        if (list.ok) {
          setFolders(list.folders);
          setFolderError(undefined);
          setCheckedFolders(
            list.folders.filter((folder) => !folder.path.includes("/Android/media/")).map((folder) => folder.name),
          );
        } else {
          setFolders(undefined);
          setFolderError(list.error);
        }
      } catch (error) {
        if (cancelled) return;
        setFolders(undefined);
        setFolderError(errorText(error));
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [activeSerial]);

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
    const message = await macros.run(activeSerial, activeMacro.id);
    setRunMessage({ ok: message.ok, text: message.message });
  };

  const previewVoice = async (): Promise<void> => {
    const text = voiceText.trim();
    if (text === "") return;
    setSpeakMessage(undefined);
    const outcome = await window.ghosthands.speak(text);
    setSpeakMessage({ ok: outcome.ok, text: outcome.ok ? outcome.message : outcome.error });
  };

  const toggleFolder = (name: string): void => {
    setCheckedFolders((list) => (list.includes(name) ? list.filter((item) => item !== name) : [...list, name]));
  };

  const chooseDestination = async (): Promise<void> => {
    setDestinationError(undefined);
    const outcome = await window.ghosthands.rescueChooseFolder();
    if (outcome.ok) setDestination(outcome.path);
    else if (outcome.cancelled !== true) setDestinationError(outcome.error);
  };

  const copyFiles = async (): Promise<void> => {
    if (activeSerial === undefined || destination === undefined || checkedFolders.length === 0 || pulling) return;
    setPulling(true);
    setPullResults([]);
    try {
      const total = checkedFolders.length;
      for (const [index, folder] of checkedFolders.entries()) {
        setProgress({ index: index + 1, total, folder });
        const outcome = await window.ghosthands.rescuePullFolder(activeSerial, folder);
        setPullResults((previous) => [...previous, outcome]);
      }
    } finally {
      setProgress(undefined);
      setPulling(false);
    }
  };

  const succeeded = pullResults.filter((item) => item.ok).length;
  const failed = pullResults.length - succeeded;

  return (
    <div className="rescue-page">
      <header className="rescue-head">
        <h1 className="heading">Rescue a phone with a dead screen</h1>
        <p className="body muted">
          The phone's screen and touch don't work. Use an OTG keyboard on the phone, voice commands, TalkBack and Wi-Fi
          pairing to enable Wireless debugging, then copy your files off. This needs the phone's PIN or pattern, and
          nothing here gets around a lock you can't unlock.
        </p>
      </header>

      {result?.ok === false && (
        <p className="small error-text" role="alert">
          {result.error}
        </p>
      )}

      <section className="rescue-card" aria-label="Phone to work on">
        <div className="rescue-section-head">
          <h2 className="tile-title">Phone to work on</h2>
          <span className="small muted">{ready.length} ready</span>
        </div>
        {ready.length === 0 ? (
          <p className="small muted">
            No ready phone yet. Start the emulator twin below, pair a phone over Wi-Fi, or plug in a phone with USB
            debugging on.
          </p>
        ) : (
          <label className="small rescue-field rescue-inline-field">
            Ready phone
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
      </section>

      <div className="rescue-grid">
        <section className="rescue-card" aria-label="Pair over Wi-Fi">
          <h2 className="tile-title">Pair over Wi-Fi</h2>
          <p className="small muted">
            Once Wireless debugging is on, pairing is the authorization. You don't need the USB debugging prompt on the
            screen. Enter the IP address, the pairing port and code, then the connect port from Wireless debugging.
            Paired devices are remembered and reconnect on their own; turn each one on or off under Check connection.
          </p>
          <div className="rescue-actions">
            <button type="button" className="button primary" onClick={() => setPairDialog(true)}>
              Pair over Wi-Fi
            </button>
          </div>
        </section>

        <section className="rescue-card" aria-label="Identify in fastboot">
          <h2 className="tile-title">Identify the phone in fastboot</h2>
          <ol className="rescue-steps small">
            <li>Power the phone off.</li>
            <li>Hold Power and Volume down together until the bootloader screen appears.</li>
            <li>Connect the phone to this PC with a USB cable, then click Identify.</li>
          </ol>
          <div className="rescue-actions">
            <button type="button" className="button" disabled={fastbootBusy} onClick={() => void identify()}>
              {fastbootBusy ? "Checking" : "Identify"}
            </button>
            {fastboot !== undefined && (
              <button type="button" className="button" disabled={fastbootBusy} onClick={() => void rebootFastboot()}>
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
          <p className="small muted">
            To leave the bootloader, run <code className="code">fastboot reboot</code> or use the Reboot phone button.
          </p>
        </section>

        <section className="rescue-card" aria-label="Emulator twin">
          <h2 className="tile-title">Emulator twin</h2>
          <p className="small muted">
            Rehearse the keyboard route on an Android emulator before typing it on the dead phone. Ghosthands uses a
            Pixel hardware profile and a Play Store system image that matches the identified phone's Android version.
          </p>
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
              No Android SDK was found. Install Android Studio, or set ANDROID_HOME to your SDK folder, then reopen this
              mode.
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
                    The Play Store image for Android {emulatorInfo.recommendedApi} is not installed. Run this command in a
                    terminal, then click Refresh:
                  </p>
                  <pre className="snippet">{emulatorInfo.missingImageCommand}</pre>
                </div>
              )}
              <div className="rescue-actions">
                <button type="button" className="button primary" disabled={emulatorBusy} onClick={() => void createTwin()}>
                  {emulatorBusy ? "Starting" : "Create and start twin"}
                </button>
                <button
                  type="button"
                  className="link-button"
                  onClick={() =>
                    void window.ghosthands.emulatorInfo(product).then((info) => setEmulatorInfo(info))
                  }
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
        </section>

        <section className="rescue-card" aria-label="PC text to speech">
          <h2 className="tile-title">PC speech for voice steps</h2>
          {speech === undefined ? (
            <p className="small muted">Checking for PC text-to-speech.</p>
          ) : speech.available ? (
            <p className="small">
              Voice steps can be spoken on this PC through {speech.backend === "sapi" ? "Windows SAPI" : speech.backend}.
            </p>
          ) : (
            <p className="small muted">
              {speech.reason ?? "PC text-to-speech is not available."} Voice steps stay in the exported instructions so
              you can read them out loud yourself.
            </p>
          )}
        </section>
      </div>

      <section className="rescue-card" aria-label="Rehearse and record the keyboard route">
        <div className="rescue-section-head">
          <h2 className="tile-title">Rehearse the keyboard route</h2>
          {activeDevice !== undefined && <span className="small muted">On {displayName(activeDevice)}</span>}
        </div>
        <p className="small muted">
          Use the live screen below with your keyboard or an agent through the hub. Keys go through scrcpy's UHID
          keyboard, which also works on the lock screen. Record the route, add checkpoints for the text you expect to
          see or hear, and add voice steps to speak on the PC.
        </p>
        {activeSerial === undefined ? (
          <p className="small muted">Pick a ready phone or start the emulator twin first.</p>
        ) : (
          <div className="rescue-rehearsal">
            <div className="rescue-screen">
              <ScreenView
                serial={activeSerial}
                name={activeDevice === undefined ? activeSerial : displayName(activeDevice)}
                uhidKeyboard
                record={{ active: recording, onStep: onRecordedStep }}
              />
            </div>
            <aside className="rescue-recorder">
              <div className="rescue-actions">
                {recording ? (
                  <button type="button" className="button compact" onClick={() => setRecording(false)}>
                    Stop recording
                  </button>
                ) : (
                  <button type="button" className="button compact primary" onClick={() => setRecording(true)}>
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
                  className="button compact"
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
                    className="button compact"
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
                    className="button compact"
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
                    className="button compact primary"
                    disabled={saving || macroName.trim() === "" || draftSteps.length === 0}
                    onClick={() => void saveDraft()}
                  >
                    Save macro
                  </button>
                  <button
                    type="button"
                    className="button compact"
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
              <div className="section-head">
                <span className="label">Saved macros</span>
                <span className="small muted">{macros.macros.length}</span>
              </div>
              {macros.macros.length === 0 ? (
                <p className="small muted">No macros saved yet.</p>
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
                      className="button compact"
                      disabled={activeMacro === undefined}
                      onClick={() => void runMacro()}
                    >
                      Run on phone
                    </button>
                    <button
                      type="button"
                      className="button compact"
                      disabled={activeMacro === undefined}
                      onClick={() => setExporting(activeMacro)}
                    >
                      Export instructions
                    </button>
                  </div>
                  {runMessage !== undefined && (
                    <p className={runMessage.ok ? "small rescue-status" : "small error-text"} role="status">
                      {runMessage.text}
                    </p>
                  )}
                </>
              )}
              {macros.error !== undefined && (
                <p className="small error-text" role="alert">
                  {macros.error}
                </p>
              )}
            </aside>
          </div>
        )}
      </section>

      <section className="rescue-card" aria-label="Copy files off the phone">
        <div className="rescue-section-head">
          <h2 className="tile-title">Copy files off</h2>
          {activeDevice !== undefined && <span className="small muted">From {displayName(activeDevice)}</span>}
        </div>
        <p className="small muted">
          Pick folders under /sdcard and a folder on this PC. Ghosthands copies the folders with adb pull. Nothing is
          deleted or changed on the phone.
        </p>
        {activeSerial === undefined ? (
          <p className="small muted">Once a phone or the emulator twin is ready, its folders appear here.</p>
        ) : (
          <>
            {foldersBusy && <p className="small muted">Reading folders under /sdcard.</p>}
            {folderError !== undefined && (
              <p className="small error-text" role="alert">
                {folderError}
              </p>
            )}
            {folders !== undefined && folders.length === 0 && (
              <p className="small muted">No folders were found under /sdcard. The phone may still be locked.</p>
            )}
            {folders !== undefined && folders.length > 0 && (
              <fieldset className="rescue-folders">
                <legend className="label">Folders under /sdcard</legend>
                {folders.map((folder) => (
                  <label key={folder.path} className="rescue-folder small">
                    <input
                      type="checkbox"
                      checked={checkedFolders.includes(folder.name)}
                      disabled={pulling}
                      onChange={() => toggleFolder(folder.name)}
                    />
                    <span>{folder.label}</span>
                    <span className="code muted">{folder.path}</span>
                  </label>
                ))}
              </fieldset>
            )}
            <div className="rescue-actions">
              <button
                type="button"
                className="button"
                disabled={foldersBusy || pulling}
                onClick={() => {
                  setFoldersBusy(true);
                  void loadFolders(activeSerial);
                }}
              >
                Refresh folders
              </button>
              <button type="button" className="button" disabled={pulling} onClick={() => void chooseDestination()}>
                Choose PC folder
              </button>
              <button
                type="button"
                className="button primary"
                disabled={pulling || destination === undefined || checkedFolders.length === 0}
                onClick={() => void copyFiles()}
              >
                {pulling ? "Copying" : "Copy files off"}
              </button>
            </div>
            {destination !== undefined && (
              <p className="small">
                Copy to: <code className="code">{destination}</code>
              </p>
            )}
            {destinationError !== undefined && (
              <p className="small error-text" role="alert">
                {destinationError}
              </p>
            )}
            {progress !== undefined && (
              <p className="small rescue-status" role="status">
                Copying {progress.index} of {progress.total}: /sdcard/{progress.folder}
              </p>
            )}
            {pullResults.length > 0 && (
              <div className="rescue-summary" role="status">
                <p className="small">
                  Copied {succeeded} of {pullResults.length} folder{pullResults.length === 1 ? "" : "s"}.
                  {failed > 0 ? ` ${failed} failed.` : ""}
                </p>
                <ul className="rescue-result-list small">
                  {pullResults.map((item, index) => (
                    <li key={`${index}-${item.folder}`} className={item.ok ? "" : "error-text"}>
                      {item.ok ? item.message : `/sdcard/${item.folder}: ${item.error}`}
                      {item.ok && item.filesSkipped > 0 ? ` ${item.filesSkipped} skipped.` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </section>

      {pairDialog && <PairOverWifiDialog onClose={() => setPairDialog(false)} />}
      {exporting !== undefined && (
        <RescueInstructionsDialog macro={exporting} onClose={() => setExporting(undefined)} />
      )}
    </div>
  );
}
