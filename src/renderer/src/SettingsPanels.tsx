import { useEffect, useState } from "react";
import type { ActionLogInfo, SettingsUpdateResult } from "../../shared/api.js";
import {
  AUDIO_BUFFER_OPTIONS,
  AUDIO_SAMPLE_RATE_OPTIONS,
  CAMERA_GUIDE_URL,
  DEFAULT_CAMERA_BASE_NAME,
  DEFAULT_MIC_BASE_NAME,
  type AudioBufferSize,
  type AudioSampleRate,
} from "../../shared/camera.js";
import {
  VIDEO_BITRATE_OPTIONS,
  VIDEO_CODEC_OPTIONS,
  VIDEO_FPS_OPTIONS,
  VIDEO_MAX_SIZE_OPTIONS,
  type AppSettings,
  type AudioDefaults,
  type VideoDefaults,
} from "../../shared/settings.js";
import packageInfo from "../../../package.json";
import { AdbSetup } from "./AdbSetup";
import { AgentClients } from "./AgentClients";
import {
  ConnectedAgentsSection,
  McpServerSection,
  NamedTokensSection,
  SavedPermissionsSection,
  SharedTokenSection,
} from "./AgentSections";
import { FIRST_RUN_TEXT } from "./disclosure";
import { Icon } from "./Icons";
import type { LayoutAction, LayoutState } from "./layout";
import { MODES, modeLabel } from "./modes";
import { UpdatesSection } from "./updates/UpdatesSection";
import { parseStartMode, type StartOptions } from "./startOptions";
import type { AgentsView } from "./useAgents";

const DOCS_URL = "https://tctcl.de/apps/ghosthands/";
const GITHUB_URL = "https://github.com/Tctcl/ghosthands";
const ISSUES_URL = "https://github.com/Tctcl/ghosthands/issues";
const KOFI_URL = "https://ko-fi.com/tctcl";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function updateVideo(draft: AppSettings, patch: Partial<VideoDefaults>): AppSettings {
  return { ...draft, video: { ...draft.video, ...patch } };
}

function updateAudio(draft: AppSettings, patch: Partial<AudioDefaults>): AppSettings {
  return { ...draft, audio: { ...draft.audio, ...patch } };
}

export function GeneralSettings({
  layout,
  onLayoutAction,
  startOptions,
  onStartOptionsChange,
  onShowGuide,
  onShowSetup,
}: {
  layout: LayoutState;
  onLayoutAction: (action: LayoutAction) => void;
  startOptions: StartOptions;
  onStartOptionsChange: (options: StartOptions) => void;
  onShowGuide: () => void;
  onShowSetup: () => void;
}) {
  return (
    <div className="settings-section">
      <p className="body muted">Appearance, what opens at start, and the keyboard shortcuts that work anywhere in Ghosthands.</p>
      <div className="settings-card">
        <h3 className="label">Theme</h3>
        <div className="segmented" role="group" aria-label="Theme">
          <button
            type="button"
            aria-pressed={layout.theme === "dark"}
            onClick={() => onLayoutAction({ type: "set-theme", theme: "dark" })}
          >
            <Icon name="moon" size="sm" /> Dark
          </button>
          <button
            type="button"
            aria-pressed={layout.theme === "light"}
            onClick={() => onLayoutAction({ type: "set-theme", theme: "light" })}
          >
            <Icon name="sun" size="sm" /> Light
          </button>
        </div>
        <p className="small muted">Night is the default. Light uses the same tokens with darker ink on a warm paper ground.</p>
      </div>
      <div className="settings-card">
        <h3 className="label">Motion</h3>
        <div className="segmented" role="group" aria-label="Motion">
          <button
            type="button"
            aria-pressed={layout.motion === "system"}
            onClick={() => onLayoutAction({ type: "set-motion", motion: "system" })}
          >
            Follow system
          </button>
          <button
            type="button"
            aria-pressed={layout.motion === "reduced"}
            onClick={() => onLayoutAction({ type: "set-motion", motion: "reduced" })}
          >
            Reduce motion
          </button>
        </div>
        <p className="small muted">
          Reduced motion keeps cursors in place and removes trails, ripples and non-essential transitions. Your system
          setting is always respected.
        </p>
      </div>
      <div className="settings-card">
        <h3 className="label">Start options</h3>
        <label className="field settings-field">
          <span className="small muted">Start in mode</span>
          <select
            className="input"
            value={startOptions.startMode}
            onChange={(event) =>
              onStartOptionsChange({ ...startOptions, startMode: parseStartMode(event.target.value) })
            }
          >
            <option value="last">Last used mode</option>
            {MODES.map((mode) => (
              <option key={mode.id} value={mode.id}>
                {modeLabel(mode.id)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="settings-card">
        <h3 className="label">Guide and setup</h3>
        <p className="small muted">
          The guide points out the top bar, modes, control, pause, stage controls, right panel, activity timeline and
          settings. Setup checks adb, connects a phone, and covers camera and audio if you want them.
        </p>
        <div className="settings-links">
          <button type="button" className="btn sm primary" onClick={onShowGuide}>
            Show the guide again
          </button>
          <button type="button" className="btn sm" onClick={onShowSetup}>
            Show setup again
          </button>
        </div>
      </div>
      <div className="settings-card">
        <h3 className="label">Keyboard shortcuts</h3>
        <table className="shortcut-table">
          <tbody>
            <tr>
              <th scope="row">
                <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>P</kbd>
              </th>
              <td>Pause or resume agents, macros and scripts.</td>
            </tr>
            <tr>
              <th scope="row">
                <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>T</kbd>
              </th>
              <td>Take over the selected device, or release it.</td>
            </tr>
            <tr>
              <th scope="row">
                <kbd>Ctrl</kbd>+<kbd>1</kbd> to <kbd>6</kbd>
              </th>
              <td>Switch mode in tab order.</td>
            </tr>
            <tr>
              <th scope="row">
                <kbd>Ctrl</kbd>+<kbd>B</kbd>
              </th>
              <td>Collapse or expand the sidebar.</td>
            </tr>
            <tr>
              <th scope="row">
                <kbd>Ctrl</kbd>+<kbd>,</kbd>
              </th>
              <td>Open settings.</td>
            </tr>
            <tr>
              <th scope="row">
                <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>N</kbd>
              </th>
              <td>Open the Connect wizard.</td>
            </tr>
            <tr>
              <th scope="row">
                <kbd>Esc</kbd>
              </th>
              <td>Close a menu or dialog; otherwise it goes to the phone.</td>
            </tr>
          </tbody>
        </table>
        <p className="small muted">
          Arrow keys move within tabs, filters, menus and settings sections. Pause and Take over work while typing; other
          shortcuts wait for focus to leave a field.
        </p>
      </div>
    </div>
  );
}

function SavedPinCard() {
  const [devices, setDevices] = useState<readonly { readonly serial: string; readonly label: string }[]>([]);
  const [saved, setSaved] = useState<readonly string[]>([]);
  const [serial, setSerial] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    void Promise.all([window.ghosthands.listDevices(), window.ghosthands.savedDevicePins()]).then(
      ([result, pins]) => {
        if (cancelled) return;
        setSaved(pins);
        if (result.ok) {
          const choices = result.devices.map((device) => ({
            serial: device.serial,
            label: device.model === undefined ? device.serial : `${device.model} (${device.serial})`,
          }));
          setDevices(choices);
          setSerial((current) => (current === "" ? (choices[0]?.serial ?? "") : current));
        }
      },
      (cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshSaved = async (): Promise<void> => {
    setSaved(await window.ghosthands.savedDevicePins());
  };

  const savePin = async (): Promise<void> => {
    if (serial === "") return;
    setBusy(true);
    setError(undefined);
    setMessage(undefined);
    const result = await window.ghosthands.saveDevicePin({ serial, pin });
    setBusy(false);
    if (result.ok) {
      setPin("");
      setMessage("Saved the PIN for this device.");
      await refreshSaved();
    } else {
      setError(result.error);
    }
  };

  const clearPin = async (): Promise<void> => {
    if (serial === "") return;
    setBusy(true);
    setError(undefined);
    setMessage(undefined);
    const result = await window.ghosthands.clearDevicePin(serial);
    setBusy(false);
    if (result.ok) {
      setMessage("Removed the saved PIN.");
      await refreshSaved();
    } else {
      setError(result.error);
    }
  };

  const savedLabel = (value: string): string => devices.find((device) => device.serial === value)?.label ?? value;
  const hasSaved = saved.includes(serial);

  return (
    <div className="settings-card">
      <h3 className="label">Saved lock screen PIN</h3>
      <p className="small muted">
        Ghosthands encrypts each PIN with your operating system's secure storage and never shows it to agents or
        scripts. Agents can use unlock only with control permission, and the activity list says Unlocked with saved
        PIN.
      </p>
      {devices.length === 0 ? (
        <p className="small muted">Connect a phone to save a PIN for it.</p>
      ) : (
        <>
          <div className="field-grid settings-field-grid">
            <label className="field">
              <span className="small muted">Device</span>
              <select
                className="input"
                value={serial}
                onChange={(event) => {
                  setSerial(event.target.value);
                  setMessage(undefined);
                  setError(undefined);
                }}
              >
                {devices.map((device) => (
                  <option key={device.serial} value={device.serial}>
                    {device.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="small muted">PIN</span>
              <input
                className="input"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={12}
                value={pin}
                onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
              />
            </label>
          </div>
          <div className="settings-links">
            <button type="button" className="btn sm primary" disabled={busy || pin.length < 4} onClick={() => void savePin()}>
              Save PIN
            </button>
            <button type="button" className="btn sm" disabled={busy || !hasSaved} onClick={() => void clearPin()}>
              Remove PIN
            </button>
          </div>
          {saved.length > 0 && (
            <p className="small muted">Saved for: {saved.map(savedLabel).join(", ")}.</p>
          )}
          {message !== undefined && <p className="small">{message}</p>}
          {error !== undefined && <p className="small" role="alert">{error}</p>}
        </>
      )}
    </div>
  );
}

export function PhoneSettings({
  appSettings,
  adbError,
  onSaveSettings,
}: {
  appSettings: AppSettings;
  adbError: string | undefined;
  onSaveSettings: (settings: AppSettings) => Promise<SettingsUpdateResult>;
}) {
  const [draft, setDraft] = useState<AppSettings>(appSettings);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const [adbInfo, setAdbInfo] = useState<{ adbPath: string; platform: string; version?: string; error?: string }>();
  const [adbLoading, setAdbLoading] = useState(true);

  const loadAdbInfo = async (): Promise<void> => {
    setAdbLoading(true);
    try {
      setAdbInfo(await window.ghosthands.connectAdbInfo());
    } catch (cause) {
      setAdbInfo({
        adbPath: "",
        platform: "unknown",
        error: cause instanceof Error ? cause.message : String(cause),
      });
    } finally {
      setAdbLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.connectAdbInfo().then(
      (info) => {
        if (cancelled) return;
        setAdbInfo(info);
        setAdbLoading(false);
      },
      (cause: unknown) => {
        if (cancelled) return;
        setAdbInfo({
          adbPath: "",
          platform: "unknown",
          error: cause instanceof Error ? cause.message : String(cause),
        });
        setAdbLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const dirty = JSON.stringify(draft) !== JSON.stringify(appSettings);
  const namesMissing = draft.audio.cameraName.trim() === "" || draft.audio.micName.trim() === "";

  const save = async (): Promise<void> => {
    if (namesMissing) {
      setSaveError("Enter a name for both the virtual camera and the virtual microphone.");
      return;
    }
    setSaving(true);
    setSaved(false);
    setSaveError(undefined);
    const result = await onSaveSettings(draft);
    setSaving(false);
    if (result.ok) {
      setDraft(result.settings);
      setSaved(true);
    } else {
      setSaveError(result.error);
    }
  };

  return (
    <div className="settings-section">
      <p className="body muted">
        adb, the default video for phone screens, and the default audio and virtual device names for camera and audio
        mode.
      </p>

      <div className="settings-card">
        <div className="settings-card-head">
          <h3 className="label">adb</h3>
          <button type="button" className="btn xs" onClick={() => void loadAdbInfo()} disabled={adbLoading}>
            {adbLoading ? "Checking" : "Check again"}
          </button>
        </div>
        <dl className="settings-facts">
          <dt>Path</dt>
          <dd className="code">{adbLoading && adbInfo === undefined ? "Checking..." : adbInfo?.adbPath ?? "Not found"}</dd>
          <dt>Version</dt>
          <dd className="code">
            {adbInfo?.version === undefined
              ? adbLoading && adbInfo === undefined
                ? "Checking..."
                : "Not reported"
              : adbInfo.version.split("\n")[0]}
          </dd>
          <dt>Platform</dt>
          <dd className="code">{adbInfo?.platform ?? "unknown"}</dd>
        </dl>
        <AdbSetup error={adbError ?? adbInfo?.error} onDownloaded={() => void loadAdbInfo()} />
        <p className="small muted">
          Connecting phones lives in the Connect wizard. It has the wired steps, Wi-Fi pairing and a link back to these
          adb details under Advanced options.
        </p>
      </div>

      <SavedPinCard />

      <div className="settings-card">
        <h3 className="label">Default video for phone screens</h3>
        <div className="field-grid settings-field-grid">
          <label className="field">
            <span className="small muted">Max size</span>
            <select
              className="input"
              value={String(draft.video.maxSize)}
              onChange={(event) => {
                setSaved(false);
                setDraft((current) => updateVideo(current, { maxSize: Number(event.target.value) }));
              }}
            >
              {VIDEO_MAX_SIZE_OPTIONS.map((option) => (
                <option key={option.value} value={String(option.value)}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="small muted">Frame rate</span>
            <select
              className="input"
              value={String(draft.video.maxFps)}
              onChange={(event) => {
                setSaved(false);
                setDraft((current) => updateVideo(current, { maxFps: Number(event.target.value) }));
              }}
            >
              {VIDEO_FPS_OPTIONS.map((value) => (
                <option key={value} value={String(value)}>
                  {value} fps
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="small muted">Bitrate</span>
            <select
              className="input"
              value={String(draft.video.bitRate)}
              onChange={(event) => {
                setSaved(false);
                setDraft((current) => updateVideo(current, { bitRate: Number(event.target.value) }));
              }}
            >
              {VIDEO_BITRATE_OPTIONS.map((option) => (
                <option key={option.value} value={String(option.value)}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="small muted">Codec</span>
            <select
              className="input"
              value={draft.video.codec}
              onChange={() => {
                setSaved(false);
                setDraft((current) => updateVideo(current, { codec: "h264" }));
              }}
            >
              {VIDEO_CODEC_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="small muted">
          H.264 is the only video codec Ghosthands decodes. New screen sessions use these values; open screens keep their
          current stream until closed and opened again.
        </p>
      </div>

      <div className="settings-card">
        <h3 className="label">Audio and virtual devices</h3>
        <label className="switch-row">
          <span className="switch-copy">
            <span className="switch-title">Audio forwarding</span>
            <span className="switch-sub">Start camera and audio sessions with phone audio sent to this computer.</span>
          </span>
          <input
            className="switch-input"
            type="checkbox"
            checked={draft.audio.forwarding}
            onChange={(event) => {
              setSaved(false);
              setDraft((current) => updateAudio(current, { forwarding: event.target.checked }));
            }}
          />
          <span className="switch" />
        </label>
        <div className="field-grid settings-field-grid">
          <label className="field">
            <span className="small muted">Sample rate</span>
            <select
              className="input"
              value={String(draft.audio.sampleRate)}
              onChange={(event) => {
                const next = AUDIO_SAMPLE_RATE_OPTIONS.find((option) => String(option.value) === event.target.value);
                if (next === undefined) return;
                setSaved(false);
                setDraft((current) =>
                  updateAudio(current, { sampleRate: next.value as AudioSampleRate }),
                );
              }}
            >
              {AUDIO_SAMPLE_RATE_OPTIONS.map((option) => (
                <option key={option.value} value={String(option.value)}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="small muted">Buffer</span>
            <select
              className="input"
              value={String(draft.audio.bufferMs)}
              onChange={(event) => {
                const next = AUDIO_BUFFER_OPTIONS.find((option) => String(option.value) === event.target.value);
                if (next === undefined) return;
                setSaved(false);
                setDraft((current) => updateAudio(current, { bufferMs: next.value as AudioBufferSize }));
              }}
            >
              {AUDIO_BUFFER_OPTIONS.map((option) => (
                <option key={option.value} value={String(option.value)}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="field-grid settings-field-grid">
          <label className="field">
            <span className="small muted">Virtual camera name</span>
            <input
              className="input"
              type="text"
              maxLength={48}
              value={draft.audio.cameraName}
              placeholder={DEFAULT_CAMERA_BASE_NAME}
              onChange={(event) => {
                setSaved(false);
                setDraft((current) => updateAudio(current, { cameraName: event.target.value }));
              }}
            />
          </label>
          <label className="field">
            <span className="small muted">Virtual microphone name</span>
            <input
              className="input"
              type="text"
              maxLength={48}
              value={draft.audio.micName}
              placeholder={DEFAULT_MIC_BASE_NAME}
              onChange={(event) => {
                setSaved(false);
                setDraft((current) => updateAudio(current, { micName: event.target.value }));
              }}
            />
          </label>
        </div>
        <p className="small muted">
          Other programs see the name followed by the phone model in parentheses, such as {`${draft.audio.cameraName || DEFAULT_CAMERA_BASE_NAME} (Pixel 7 Pro)`}.
          Letters, digits, spaces and . _ ( ) + - are allowed.
        </p>
      </div>

      <div className="settings-save-row">
        <button
          type="button"
          className="btn primary"
          disabled={!dirty || saving || namesMissing}
          onClick={() => void save()}
        >
          {saving ? "Saving" : "Save video and audio settings"}
        </button>
        {saved && !dirty && (
          <span className="small muted" role="status">
            Saved. New sessions use these settings.
          </span>
        )}
        {saveError !== undefined && (
          <span className="small error-text" role="alert">
            {saveError}
          </span>
        )}
      </div>
    </div>
  );
}

export function AgentsSettings({ agents, now }: { agents: AgentsView; now: number }) {
  return (
    <div className="settings-section">
      <p className="body muted">
        Connect an AI client to Ghosthands over MCP, manage tokens and always-allow permissions, and see who is
        connected.
      </p>
      <div className="settings-card">
        <AgentClients />
      </div>
      <div className="settings-card">
        <McpServerSection state={agents.state} />
      </div>
      <div className="settings-card">
        <SharedTokenSection state={agents.state} />
      </div>
      <div className="settings-card">
        <ConnectedAgentsSection state={agents.state} activity={agents.activity} now={now} />
      </div>
      <div className="settings-card">
        <NamedTokensSection tokens={agents.state?.namedTokens ?? []} />
      </div>
      <div className="settings-card">
        <SavedPermissionsSection permissions={agents.state?.permissions ?? []} />
      </div>
    </div>
  );
}

export function ScriptApiSettings({ port }: { port: number | undefined }) {
  const endpoint = `http://127.0.0.1:${port ?? 47110}/api/v1`;
  const example = `curl -H "Authorization: Bearer $GHOSTHANDS_TOKEN" \\
  -H "X-Ghosthands-Agent: nightly-check" \\
  ${endpoint}/devices`;
  const [copied, setCopied] = useState(false);
  return (
    <div className="settings-section">
      <p className="body muted">
        A plain HTTP API next to MCP for scripts written by you or an agent. Scripts use the same token and get their own
        name, colour, cursor, permission prompts and activity rows.
      </p>
      <div className="settings-card">
        <h3 className="label">Endpoint</h3>
        <div className="token-row">
          <code className="code token-value">{endpoint}</code>
          <button
            type="button"
            className="btn xs"
            onClick={() => {
              void window.ghosthands.copyText(endpoint).then(() => setCopied(true));
            }}
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <p className="small muted">
          Send a bearer token and an <code className="code">X-Ghosthands-Agent</code> header. The OpenAPI file is in{" "}
          <code className="code">docs/api/openapi.yaml</code>.
        </p>
        <pre className="snippet code settings-snippet">{example}</pre>
      </div>
      <div className="settings-card">
        <h3 className="label">SDKs</h3>
        <p className="small">
          TypeScript and Python SDKs live in <code className="code">packages/sdk-ts</code> and{" "}
          <code className="code">packages/sdk-python</code>. They are not published yet. Both take a token as an argument
          or from <code className="code">GHOSTHANDS_TOKEN</code>.
        </p>
      </div>
    </div>
  );
}

export function PrivacySettings() {
  const [info, setInfo] = useState<ActionLogInfo>();
  const [error, setError] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string>();

  const loadInfo = async (): Promise<void> => {
    try {
      const next = await window.ghosthands.logsInfo();
      if (next === undefined) {
        setError("Could not read the action log location. Close settings and try again.");
        return;
      }
      setInfo(next);
      setError(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.logsInfo().then(
      (next) => {
        if (cancelled) return;
        if (next === undefined) {
          setError("Could not read the action log location. Close settings and try again.");
          return;
        }
        setInfo(next);
        setError(undefined);
      },
      (cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const clear = async (): Promise<void> => {
    setBusy(true);
    setStatus(undefined);
    try {
      const result = await window.ghosthands.clearActionLog();
      if (result.ok) {
        setInfo(result.info);
        setStatus("Action log cleared. New actions are logged again from here.");
      } else {
        setError(result.error);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <div className="settings-section">
      <p className="body muted">
        Everything runs on this computer. Ghosthands has no account, no telemetry and no cloud service.
      </p>
      <div className="settings-card">
        <h3 className="label">Action log location</h3>
        {error !== undefined && (
          <p className="small error-text" role="alert">
            {error}
          </p>
        )}
        {info === undefined && error === undefined ? (
          <p className="small muted">Reading the action log location.</p>
        ) : (
          info !== undefined && (
            <>
              <div className="token-row">
                <code className="code token-value">{info.path}</code>
              </div>
              <p className="small muted">
                {info.exists
                  ? `The log file is ${formatBytes(info.sizeBytes)}. It is plain JSON lines, one action per line.`
                  : "No action log file yet. Ghosthands creates it when the first agent or script action is logged."}
              </p>
            </>
          )
        )}
        {confirming ? (
          <div className="confirm-row">
            <p className="small muted">
              Clear the action log? The file is deleted, so earlier entries cannot be recovered. Activity already in the
              window stays on screen for this run.
            </p>
            <div className="confirm-actions">
              <button type="button" className="btn xs" disabled={busy} onClick={() => setConfirming(false)}>
                Cancel
              </button>
              <button type="button" className="btn xs danger" disabled={busy} onClick={() => void clear()}>
                {busy ? "Clearing" : "Clear log"}
              </button>
            </div>
          </div>
        ) : (
          <div className="settings-inline-actions">
            <button type="button" className="btn xs" disabled={busy} onClick={() => void loadInfo()}>
              Refresh
            </button>
            <button type="button" className="btn xs danger" disabled={busy} onClick={() => setConfirming(true)}>
              Clear log
            </button>
          </div>
        )}
        {status !== undefined && (
          <p className="small muted" role="status">
            {status}
          </p>
        )}
      </div>
      <div className="settings-card">
        <h3 className="label">What is logged</h3>
        <ul className="settings-list small">
          <li>Every agent, script and macro tool call, including refused and failed calls and pauses.</li>
          <li>Time, agent or script name, colour slot, device serial and name, tool, a plain-words summary and the result.</li>
          <li>Typed text is never written to the log, only its length, such as typed 12 characters.</li>
          <li>Clipboard contents are never written to the log. The PC clipboard is never exposed to agents.</li>
          <li>The Activity timeline in the window shows recent entries from this run; the file on disk stays until cleared.</li>
        </ul>
      </div>
      <div className="settings-card">
        <h3 className="label">Data and privacy</h3>
        <p className="small muted">
          {FIRST_RUN_TEXT} Ghosthands keeps settings, tokens, remembered Wi-Fi devices and the action log in its app data
          folder. Nothing leaves this computer.
        </p>
      </div>
    </div>
  );
}

export function AboutSettings() {
  return (
    <div className="settings-section">
      <UpdatesSection />
      <div className="settings-card about-card">
        <h3 className="heading">Ghosthands</h3>
        <p className="body">Use, automate and play your Android phone from your PC. See every touch.</p>
        <p className="body">{FIRST_RUN_TEXT}</p>
        <p className="small muted">
          Version {packageInfo.version}. Licensed under the MIT License. Fonts: Bricolage Grotesque, Geist and Geist Mono
          under the SIL Open Font License. scrcpy-server is Apache-2.0. See NOTICE for details.
        </p>
        <div className="settings-links">
          <a className="btn sm" href={DOCS_URL} target="_blank" rel="noreferrer">
            Docs <Icon name="external" size="xs" />
          </a>
          <a className="btn sm" href={CAMERA_GUIDE_URL} target="_blank" rel="noreferrer">
            Camera and audio guide <Icon name="external" size="xs" />
          </a>
          <a className="btn sm" href={GITHUB_URL} target="_blank" rel="noreferrer">
            GitHub <Icon name="external" size="xs" />
          </a>
          <a className="btn sm" href={ISSUES_URL} target="_blank" rel="noreferrer">
            Report an issue <Icon name="external" size="xs" />
          </a>
          <a className="btn sm" href={KOFI_URL} target="_blank" rel="noreferrer">
            Support Ghosthands on Ko-fi <Icon name="external" size="xs" />
          </a>
        </div>
      </div>
    </div>
  );
}
