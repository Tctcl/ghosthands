import { useCallback, useEffect, useRef, useState } from "react";
import type { ActionLogInfo, SettingsUpdateResult } from "../../shared/api.js";
import type { SavedSession } from "../../shared/browsers.js";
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
  FLOW_RUN_KEEP_DAYS,
  VIDEO_BITRATE_OPTIONS,
  VIDEO_CODEC_OPTIONS,
  VIDEO_FPS_OPTIONS,
  VIDEO_MAX_SIZE_OPTIONS,
  type AppSettings,
  type AudioDefaults,
  type FlowRunSettings,
  type VideoDefaults,
} from "../../shared/settings.js";
import packageInfo from "../../../package.json";
import { AdbSetup, adbSetupMissing, platformLabel } from "./AdbSetup";
import { AgentClients } from "./AgentClients";
import {
  ConnectedAgentsSection,
  McpServerSection,
  NamedTokensSection,
  SavedPermissionsSection,
  SharedTokenSection,
} from "./AgentSections";
import { FIRST_RUN_TEXT } from "./disclosure";
import { openProblemReport } from "./diagnostics/report";
import { Icon } from "./Icons";
import { OwnBrowsersCard } from "./OwnBrowsersCard";
import type { LayoutAction, LayoutState } from "./layout";
import type { AgentsView } from "./useAgents";

const DOCS_URL = "https://tctcl.de/apps/ghosthands/";
const GITHUB_URL = "https://github.com/Tctcl/ghosthands";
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
  appSettings,
  onSaveSettings,
  onLayoutAction,
  onShowSetup,
}: {
  appSettings: AppSettings;
  onSaveSettings: (settings: AppSettings) => Promise<SettingsUpdateResult>;
  layout: LayoutState;
  onLayoutAction: (action: LayoutAction) => void;
  onShowSetup: () => void;
}) {
  return (
    <div className="settings-section">
      <BackgroundCard appSettings={appSettings} onSaveSettings={onSaveSettings} />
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
        <h3 className="label">Setup</h3>
        <p className="small muted">Setup checks adb, connects a device, and covers audio, video and agents.</p>
        <div className="settings-links">
          <button type="button" className="btn sm" onClick={onShowSetup}>
            Show setup again
          </button>
        </div>
      </div>
    </div>
  );
}

function BackgroundCard({
  appSettings,
  onSaveSettings,
}: {
  readonly appSettings: AppSettings;
  readonly onSaveSettings: (settings: AppSettings) => Promise<SettingsUpdateResult>;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  const save = async (keepInTray: boolean): Promise<void> => {
    setSaving(true);
    setError(undefined);
    try {
      const result = await onSaveSettings({ ...appSettings, keepInTray });
      if (!result.ok) setError(result.error);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="settings-card">
      <h3 className="label">Background</h3>
      <label className="switch-row">
        <span className="switch-copy">
          <span className="switch-title">Keep running in the tray</span>
          <span className="switch-sub">
            Closing the window leaves Ghosthands running, so agents can go on. A small window shows what they do. To end
            it, right-click the tray icon and choose Quit.
          </span>
        </span>
        <input
          className="switch-input"
          type="checkbox"
          checked={appSettings.keepInTray}
          disabled={saving}
          onChange={(event) => void save(event.target.checked)}
        />
        <span className="switch" />
      </label>
      {error !== undefined && (
        <p className="small error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function AdbSettingsCard({ adbError }: { adbError: string | undefined }) {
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

  return (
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
        <dd className="code">{platformLabel(adbInfo?.platform)}</dd>
      </dl>
      {adbSetupMissing(adbInfo, adbError) && (
        <AdbSetup error={adbError ?? adbInfo?.error} onDownloaded={() => void loadAdbInfo()} />
      )}
      <p className="small muted">To connect another phone, press Connect.</p>
    </div>
  );
}

export function AudioVideoSettings({
  appSettings,
  onSaveSettings,
}: {
  appSettings: AppSettings;
  onSaveSettings: (settings: AppSettings) => Promise<SettingsUpdateResult>;
}) {
  const [draft, setDraft] = useState<AppSettings>(appSettings);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string>();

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
          title={namesMissing ? "Enter a name for the virtual camera and microphone first." : undefined}
          onClick={() => void save()}
        >
          {saving ? "Saving" : "Save video and audio settings"}
        </button>
        {namesMissing && (
          <span className="small error-text" role="alert">
            Enter a name for both the virtual camera and the virtual microphone.
          </span>
        )}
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

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function SavedBrowserSessionsView({
  enabled,
  sessions,
  confirming,
  busy,
  error,
  onConfirm,
  onDelete,
}: {
  readonly enabled: boolean;
  readonly sessions: readonly SavedSession[];
  readonly confirming: string | undefined;
  readonly busy: string | undefined;
  readonly error: string | undefined;
  readonly onConfirm: (name: string | undefined) => void;
  readonly onDelete: (name: string) => void;
}) {
  if (!enabled && error === undefined) return null;
  return (
    <div className="settings-card">
      <section className="panel-section">
        <div className="connect-choice-head">
          <h3 className="label">Saved browser sessions</h3>
          {enabled && (
            <span className="connect-choice-state">
              <span className={sessions.length > 0 ? "dot ready" : "dot"} aria-hidden="true" />
              {sessions.length} {sessions.length === 1 ? "session" : "sessions"}
            </span>
          )}
        </div>
        <p className="small muted">
          Browsers that keep their sign-ins for agents. They are separate from your own browser.
        </p>
        {error !== undefined && (
          <p className="small error-text" role="alert">
            {error}
          </p>
        )}
        {sessions.length === 0 ? (
          <p className="small muted">
            No saved sessions yet. An agent creates one when it asks for it by name and you allow it.
          </p>
        ) : (
          <ul className="permission-list">
            {sessions.map((session) => (
              <li key={session.name} className="permission-row">
                {confirming === session.name ? (
                  <div className="confirm-row">
                    <p className="small muted">
                      {`Delete ${session.name}? Everything signed in there is signed out on this PC.`}
                    </p>
                    <div className="confirm-actions">
                      <button
                        type="button"
                        className="btn xs"
                        disabled={busy === session.name}
                        onClick={() => onConfirm(undefined)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn xs danger"
                        disabled={busy === session.name}
                        onClick={() => onDelete(session.name)}
                      >
                        {busy === session.name ? "Deleting" : "Delete"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="permission-text">
                      <span className="code agent-name">{session.name}</span>
                      {session.usedBy !== undefined && (
                        <span className="small muted">{`In use by ${session.usedBy}`}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn xs"
                      disabled={session.usedBy !== undefined || busy === session.name}
                      title={
                        session.usedBy !== undefined
                          ? `In use by ${session.usedBy}. It can be deleted when it closes.`
                          : busy === session.name
                            ? "Deleting the session."
                            : undefined
                      }
                      onClick={() => onConfirm(session.name)}
                    >
                      Delete
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function SavedBrowserSessionsCard() {
  const [loaded, setLoaded] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [sessions, setSessions] = useState<readonly SavedSession[]>([]);
  const [confirming, setConfirming] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const mounted = useRef(false);

  const load = useCallback(
    (): Promise<void> =>
      window.ghosthands.browserSessions().then(
        (result) => {
          if (!mounted.current) return;
          setLoaded(true);
          setEnabled(result.enabled);
          setSessions(result.sessions);
          setError(undefined);
        },
        (cause: unknown) => {
          if (mounted.current) {
            setLoaded(true);
            setError(errorText(cause));
          }
        },
      ),
    [],
  );

  useEffect(() => {
    mounted.current = true;
    void load();
    const unsubscribe = window.ghosthands.onBrowsersEvent((event) => {
      if (event.kind === "open" || event.kind === "closed") void load();
    });
    return () => {
      mounted.current = false;
      unsubscribe();
    };
  }, [load]);

  const forget = async (name: string): Promise<void> => {
    setBusy(name);
    setError(undefined);
    try {
      const result = await window.ghosthands.browserSessionForget(name);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setConfirming(undefined);
      await load();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(undefined);
    }
  };

  if (!loaded && !enabled && error === undefined) {
    return (
      <div className="settings-card">
        <div className="connect-choice-head">
          <h3 className="label">Saved browser sessions</h3>
          <span className="connect-choice-state">
            <span className="dot" aria-hidden="true" />
            Checking
          </span>
        </div>
        <p className="small muted" role="status">
          Checking saved sessions.
        </p>
      </div>
    );
  }
  return (
    <SavedBrowserSessionsView
      enabled={enabled}
      sessions={sessions}
      confirming={confirming}
      busy={busy}
      error={error}
      onConfirm={setConfirming}
      onDelete={(name) => void forget(name)}
    />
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
      <OwnBrowsersCard />
      <SavedBrowserSessionsCard />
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

export function PrivacySettings({
  appSettings,
  onSaveSettings,
}: {
  appSettings: AppSettings;
  onSaveSettings: (settings: AppSettings) => Promise<SettingsUpdateResult>;
}) {
  const [info, setInfo] = useState<ActionLogInfo>();
  const [error, setError] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string>();
  const [savingKeep, setSavingKeep] = useState(false);
  const [keepError, setKeepError] = useState<string>();
  const [logFolderError, setLogFolderError] = useState<string>();
  const [logFolderOpened, setLogFolderOpened] = useState(false);

  const openLogFolder = async (): Promise<void> => {
    setLogFolderError(undefined);
    setLogFolderOpened(false);
    try {
      const result = await window.ghosthands.openLogFolder();
      if (result.ok) setLogFolderOpened(true);
      else setLogFolderError(result.error);
    } catch (cause) {
      setLogFolderError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const setKeep = async (keep: boolean): Promise<void> => {
    setSavingKeep(true);
    setKeepError(undefined);
    const result = await onSaveSettings({ ...appSettings, evidence: { ...appSettings.evidence, keep } });
    setSavingKeep(false);
    if (!result.ok) setKeepError(result.error);
  };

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
        Everything runs on this computer. Ghosthands has no account and no cloud service. It only shares how the app is used if you choose that under Sharing.
      </p>
      <div className="settings-card">
        <h3 className="label">What agents saw</h3>
        <label className="switch-row">
          <span className="switch-copy">
            <span className="switch-title">Keep what agents saw</span>
            <span className="switch-sub">
              Keep the exact pictures agents and scripts saw in memory for this run, never on disk. The newest 60
              pictures, at most 40 MB, stay until Ghosthands quits. Turning this off clears them now.
            </span>
          </span>
          <input
            className="switch-input"
            type="checkbox"
            checked={appSettings.evidence.keep}
            disabled={savingKeep}
            onChange={(event) => void setKeep(event.target.checked)}
          />
          <span className="switch" />
        </label>
        {keepError !== undefined && (
          <p className="small error-text" role="alert">
            {keepError}
          </p>
        )}
      </div>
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
          <li>Clipboard and notification contents are never written to the log. The PC clipboard is never exposed to agents.</li>
          <li>File contents are never written to the log, only the file name and direction.</li>
          <li>The activity list in the window shows recent entries from this run; the file on disk stays until cleared.</li>
        </ul>
      </div>
      <div className="settings-card">
        <h3 className="label">Data and privacy</h3>
        <p className="small muted">
          {FIRST_RUN_TEXT} Ghosthands keeps settings, tokens, remembered Wi-Fi devices, the action log and the app log in
          its app data folder. Nothing leaves this computer. The app log is in <code className="code">logs/app.log</code>{" "}
          and is redacted before each line is written.
        </p>
        <div className="settings-inline-actions">
          <button type="button" className="btn xs" onClick={() => void openLogFolder()}>
            Open log folder
          </button>
        </div>
        {logFolderOpened && (
          <p className="small muted" role="status">
            Opened the log folder.
          </p>
        )}
        {logFolderError !== undefined && (
          <p className="small error-text" role="alert">
            {logFolderError}
          </p>
        )}
      </div>
    </div>
  );
}

export function FlowRunsSettingsCard({
  onOpenFlows,
  appSettings,
  onSaveSettings,
}: {
  readonly onOpenFlows: () => void;
  readonly appSettings: AppSettings;
  readonly onSaveSettings: (settings: AppSettings) => Promise<SettingsUpdateResult>;
}) {
  const [savingFlowRuns, setSavingFlowRuns] = useState(false);
  const [flowRunError, setFlowRunError] = useState<string>();

  const setFlowRuns = async (patch: Partial<FlowRunSettings>): Promise<void> => {
    setSavingFlowRuns(true);
    setFlowRunError(undefined);
    try {
      const result = await onSaveSettings({
        ...appSettings,
        flowRuns: { ...appSettings.flowRuns, ...patch },
      });
      if (!result.ok) setFlowRunError(result.error);
    } catch (cause) {
      setFlowRunError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSavingFlowRuns(false);
    }
  };

  return (
    <div className="settings-card">
      <div className="settings-card-head">
        <h3 className="label">Flow runs</h3>
        <button type="button" className="btn xs" onClick={onOpenFlows}>
          Open
        </button>
      </div>
      <p className="small muted">Replay recorded runs, see each decision and compare two runs with the same goal.</p>
      <label className="switch-row">
        <span className="switch-copy">
          <span className="switch-title">Record runs</span>
          <span className="switch-sub">
            Saves what an agent did when it repeats a way it knows: the steps and the text on the screen. Text in input
            fields is left out. Recordings stay on this PC.
          </span>
        </span>
        <input
          className="switch-input"
          type="checkbox"
          checked={appSettings.flowRuns.record}
          disabled={savingFlowRuns}
          onChange={(event) => void setFlowRuns({ record: event.target.checked })}
        />
        <span className="switch" />
      </label>
      <div className="field-grid settings-field-grid">
        <label className="field">
          <span className="small muted">Delete after</span>
          <select
            className="input"
            value={String(appSettings.flowRuns.keepDays)}
            disabled={savingFlowRuns}
            onChange={(event) => {
              const next = FLOW_RUN_KEEP_DAYS.find((value) => String(value) === event.target.value);
              if (next !== undefined) void setFlowRuns({ keepDays: next });
            }}
          >
            {FLOW_RUN_KEEP_DAYS.map((days) => (
              <option key={days} value={String(days)}>
                {days} {days === 1 ? "day" : "days"}
              </option>
            ))}
          </select>
        </label>
      </div>
      {flowRunError !== undefined && (
        <p className="small error-text" role="alert">
          {flowRunError}
        </p>
      )}
    </div>
  );
}

export function AboutSettings() {
  return (
    <div className="settings-section">
      <div className="settings-card about-card">
        <h3 className="heading">Ghosthands</h3>
        <p className="body">Hands for AI agents on your phone, browser and PC. You see every touch.</p>
        <p className="body">{FIRST_RUN_TEXT}</p>
        <p className="small muted">
          Version {packageInfo.version}. Licensed under the MIT License. Fonts: Bricolage Grotesque, Geist and Geist Mono
          under the SIL Open Font License. scrcpy-server is Apache-2.0. See NOTICE for details.
        </p>
        <div className="settings-links">
          <button type="button" className="btn sm primary" onClick={() => openProblemReport()}>
            Report a problem
          </button>
          <a className="btn sm" href={DOCS_URL} target="_blank" rel="noreferrer">
            Docs <Icon name="external" size="xs" />
          </a>
          <a className="btn sm" href={CAMERA_GUIDE_URL} target="_blank" rel="noreferrer">
            Camera and audio guide <Icon name="external" size="xs" />
          </a>
          <a className="btn sm" href={GITHUB_URL} target="_blank" rel="noreferrer">
            GitHub <Icon name="external" size="xs" />
          </a>
          <a className="btn sm" href={KOFI_URL} target="_blank" rel="noreferrer">
            Support Ghosthands on Ko-fi <Icon name="external" size="xs" />
          </a>
        </div>
      </div>
    </div>
  );
}
