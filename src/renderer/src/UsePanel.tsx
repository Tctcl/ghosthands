import { useState, type FormEvent } from "react";
import type { Device } from "../../shared/devices.js";
import type { MacroStep } from "../../shared/macros.js";
import { AndroidKey, type ScreenInput } from "../../shared/screen.js";
import { captureScreenshot } from "./capture";
import { Icon } from "./Icons";
import { MacrosPanel } from "./MacrosPanel";
import type { MacrosView } from "./useMacros";

const WAKE_KEYCODE = 224;
const VOLUME_UP_KEYCODE = 24;
const VOLUME_DOWN_KEYCODE = 25;

export function UsePanel({
  serial,
  display,
  deviceName,
  devices,
  macros,
  recording,
  draftSteps,
  onStartRecording,
  onStopRecording,
  onDraftStepsChange,
  onDiscardDraft,
  onRotate,
  onUserAction,
}: {
  serial: string | undefined;
  display: string | undefined;
  deviceName: string;
  devices: readonly Device[];
  macros: MacrosView;
  recording: boolean;
  draftSteps: readonly MacroStep[];
  onStartRecording: () => void;
  onStopRecording: () => void;
  onDraftStepsChange: (steps: readonly MacroStep[]) => void;
  onDiscardDraft: () => void;
  onRotate: () => void;
  onUserAction: (summary: string, tool?: string) => void;
}) {
  const [tab, setTab] = useState<"actions" | "macros">("actions");
  const [text, setText] = useState("");
  const [status, setStatus] = useState<{ readonly ok: boolean; readonly text: string }>();

  const send = (input: ScreenInput): void => {
    if (serial === undefined) return;
    window.ghosthands.sendInput(serial, input, display);
  };

  const press = (keycode: number, label: string): void => {
    if (serial === undefined) return;
    send({ kind: "key", keycode, ctrl: false });
    onUserAction(`pressed ${label}`, "key");
    setStatus({ ok: true, text: `${label} sent to ${deviceName}.` });
  };

  const sendText = (event: FormEvent): void => {
    event.preventDefault();
    const value = text.trim();
    if (value === "" || serial === undefined) return;
    send({ kind: "text", text: value });
    const count = [...value].length;
    onUserAction(`typed ${count} character${count === 1 ? "" : "s"}`, "type_text");
    setText("");
    setStatus({ ok: true, text: `Typed into ${deviceName}.` });
  };

  const clipboard = (action: "paste" | "copy" | "cut"): void => {
    if (serial === undefined) return;
    send({ kind: "clipboard", action });
    const words =
      action === "paste" ? "pasted text from this PC" : action === "copy" ? "copied the phone selection" : "cut the phone selection";
    onUserAction(words, "clipboard");
    setStatus({ ok: true, text: action === "paste" ? `Pasted on ${deviceName}.` : `Copied from ${deviceName}.` });
  };

  const screenshot = (): void => {
    if (serial === undefined) return;
    void captureScreenshot(serial, display).then(
      ({ data, width, height }) => {
        const buffer = new ArrayBuffer(data.byteLength);
        new Uint8Array(buffer).set(data);
        const blob = new Blob([buffer], { type: "image/jpeg" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        link.download = `ghosthands-${deviceName.replace(/[^A-Za-z0-9._-]+/g, "-")}-${stamp}.jpg`;
        link.click();
        URL.revokeObjectURL(url);
        onUserAction("took a screenshot", "screenshot");
        setStatus({ ok: true, text: `Saved a ${width} x ${height} screenshot.` });
      },
      (error: unknown) => {
        setStatus({ ok: false, text: error instanceof Error ? error.message : String(error) });
      },
    );
  };

  const disabled = serial === undefined;

  return (
    <div className="panel-stack use-panel">
      <header className="panel-head">
        <h2>Use</h2>
        <p>Use the phone directly, with keyboard and clipboard.</p>
      </header>
      <div className="panel-tabs" role="tablist" aria-label="Use sections">
        <button type="button" role="tab" aria-selected={tab === "actions"} onClick={() => setTab("actions")}>
          Actions
        </button>
        <button type="button" role="tab" aria-selected={tab === "macros"} onClick={() => setTab("macros")}>
          Macros
        </button>
      </div>

      {tab === "actions" ? (
        <div className="panel-content" role="tabpanel" aria-label="Quick actions">
          <section className="panel-section">
            <div className="section-label">
              <span>Quick actions</span>
              <span className="label-extra">{serial === undefined ? "No device" : deviceName}</span>
            </div>
            <div className="quick-grid">
              <button type="button" className="qa" disabled={disabled} onClick={() => press(AndroidKey.back, "Back")}>
                <Icon name="back" /> Back
              </button>
              <button type="button" className="qa" disabled={disabled} onClick={() => press(AndroidKey.home, "Home")}>
                <Icon name="home" /> Home
              </button>
              <button type="button" className="qa" disabled={disabled} onClick={() => press(AndroidKey.appSwitch, "Recents")}>
                <Icon name="recents" /> Recents
              </button>
              <button type="button" className="qa" disabled={disabled} onClick={() => press(WAKE_KEYCODE, "Wake")}>
                <Icon name="wake" /> Wake screen
              </button>
              <button
                type="button"
                className="qa"
                disabled={disabled}
                onClick={() => {
                  onRotate();
                  onUserAction("rotated the stage view", "rotate");
                }}
              >
                <Icon name="rotate" /> Rotate view
              </button>
              <button type="button" className="qa" disabled={disabled} onClick={() => press(VOLUME_UP_KEYCODE, "Volume up")}>
                <Icon name="volume" /> Volume up
              </button>
              <button
                type="button"
                className="qa"
                disabled={disabled}
                onClick={() => press(VOLUME_DOWN_KEYCODE, "Volume down")}
              >
                <Icon name="volume" /> Volume down
              </button>
              <button type="button" className="qa" disabled={disabled} onClick={screenshot}>
                <Icon name="camera" /> Screenshot
              </button>
            </div>
          </section>

          <section className="panel-section">
            <div className="section-label">
              <span>Type or paste</span>
              <span className="label-extra">Focused field</span>
            </div>
            <form className="send-row" onSubmit={sendText}>
              <input
                className="input"
                type="text"
                value={text}
                placeholder="Type on the phone"
                aria-label="Text to type on the phone"
                disabled={disabled}
                onChange={(event) => setText(event.target.value)}
              />
              <button type="submit" className="btn primary" disabled={disabled || text.trim() === ""}>
                Send
              </button>
            </form>
            <div className="compact-actions">
              <button type="button" className="btn xs" disabled={disabled} onClick={() => clipboard("paste")}>
                Paste from PC
              </button>
              <button type="button" className="btn xs" disabled={disabled} onClick={() => clipboard("copy")}>
                Copy selection
              </button>
              <button type="button" className="btn xs" disabled={disabled} onClick={() => clipboard("cut")}>
                Cut selection
              </button>
            </div>
          </section>

          <section className="panel-section">
            <div className="section-label">
              <span>Clipboard</span>
            </div>
            <div className="card clip-card">
              <div>
                <div className="card-title">Clipboard is explicit</div>
                <div className="hint">
                  Ctrl+V pastes this PC's clipboard on the phone. Ctrl+C and Ctrl+X copy the phone's selection back.
                </div>
              </div>
            </div>
          </section>

          {status !== undefined && (
            <p className={status.ok ? "small muted" : "small error-text"} role="status">
              {status.text}
            </p>
          )}

          <div className="panel-foot">
            <div className="foot-keys">
              <span>
                <kbd>Esc</kbd> Back
              </span>
              <span>
                <kbd>Home</kbd> Home
              </span>
              <span>
                <kbd>Ctrl</kbd>+<kbd>V</kbd> Paste
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="panel-content macros-tab" role="tabpanel" aria-label="Macros">
          <MacrosPanel
            compact
            serial={serial}
            display={display}
            devices={devices}
            macros={macros}
            recording={recording}
            draftSteps={draftSteps}
            onStartRecording={onStartRecording}
            onStopRecording={onStopRecording}
            onDraftStepsChange={onDraftStepsChange}
            onDiscardDraft={onDiscardDraft}
          />
        </div>
      )}
    </div>
  );
}
