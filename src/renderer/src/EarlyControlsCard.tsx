import { useEffect, useState } from "react";
import type { SettingsUpdateResult } from "../../shared/api.js";
import { needsEarlyRestart, type EarlyControlsStatus, type EarlyFeature } from "../../shared/early.js";
import type { AppSettings } from "../../shared/settings.js";

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** What a switch fixed at startup says; the variable itself stays in the tooltip. */
export const FIXED_BY_START = "Set by how Ghosthands was started.";

export const EARLY_RESTART_NOTE = "Changes apply after a restart. Your choice is saved right away.";

export function fixedByStartTitle(reason: string | undefined): string | undefined {
  return reason === undefined || reason === "" ? undefined : reason;
}

export interface EarlyControlsViewProps {
  readonly earlyBrowser: boolean;
  readonly earlyDesktop: boolean;
  readonly status: EarlyControlsStatus;
  readonly busy: boolean;
  readonly error: string | undefined;
  readonly restarting: boolean;
  readonly onBrowser: (on: boolean) => void;
  readonly onDesktop: (on: boolean) => void;
  readonly onRestart: () => void;
}

export function EarlyControlsView({
  earlyBrowser,
  earlyDesktop,
  status,
  busy,
  error,
  restarting,
  onBrowser,
  onDesktop,
  onRestart,
}: EarlyControlsViewProps) {
  const browserChecked = status.browser.fixed ? status.browser.running : earlyBrowser;
  const desktopChecked = status.desktop.fixed ? status.desktop.running : earlyDesktop;
  const restartBrowser = needsEarlyRestart(earlyBrowser, status.browser);
  const restartDesktop = status.desktopSupported && needsEarlyRestart(earlyDesktop, status.desktop);
  const showRestart = restartBrowser || restartDesktop;

  return (
    <div className="settings-card">
      <h3 className="label">Browser and desktop control (early)</h3>
      <p className="small muted">{EARLY_RESTART_NOTE}</p>
      <label className="switch-row">
        <span className="switch-copy">
          <span className="switch-title">Browsers</span>
          <span className="switch-sub">
            Agents can open browsers and use tabs you hand over from your own. Each website is asked about first.
          </span>
          {status.browser.fixed && (
            <span className="switch-sub" role="note" title={fixedByStartTitle(status.browser.reason)}>
              {FIXED_BY_START}
            </span>
          )}
        </span>
        <input
          className="switch-input"
          type="checkbox"
          checked={browserChecked}
          disabled={status.browser.fixed || busy || restarting}
          onChange={(event) => onBrowser(event.target.checked)}
        />
        <span className="switch" />
      </label>
      {status.desktopSupported && (
        <label className="switch-row">
          <span className="switch-copy">
            <span className="switch-title">Apps on this computer</span>
            <span className="switch-sub">
              Agents can use apps with your mouse and keyboard. Each app is asked about first, and they stop when you move
              the mouse.
            </span>
            {status.desktop.fixed && (
              <span className="switch-sub" role="note" title={fixedByStartTitle(status.desktop.reason)}>
                {FIXED_BY_START}
              </span>
            )}
          </span>
          <input
            className="switch-input"
            type="checkbox"
            checked={desktopChecked}
            disabled={status.desktop.fixed || busy || restarting}
            onChange={(event) => onDesktop(event.target.checked)}
          />
          <span className="switch" />
        </label>
      )}
      {showRestart && (
        <div className="settings-inline-actions">
          <button type="button" className="btn sm primary" disabled={restarting} onClick={onRestart}>
            {restarting ? "Restarting Ghosthands" : "Restart Ghosthands"}
          </button>
        </div>
      )}
      {error !== undefined && (
        <p className="small error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export interface EarlyControlSwitchViewProps {
  readonly feature: EarlyFeature;
  readonly saved: boolean;
  readonly status: EarlyControlsStatus;
  readonly busy: boolean;
  readonly error: string | undefined;
  readonly restarting: boolean;
  readonly onToggle: (on: boolean) => void;
  readonly onRestart: () => void;
}

/** One switch from the early controls card, for the Connect tabs. */
export function EarlyControlSwitchView({
  feature,
  saved,
  status,
  busy,
  error,
  restarting,
  onToggle,
  onRestart,
}: EarlyControlSwitchViewProps) {
  const control = status[feature];
  const checked = control.fixed ? control.running : saved;
  const showRestart = needsEarlyRestart(saved, control) && (feature !== "desktop" || status.desktopSupported);
  const isBrowser = feature === "browser";
  return (
    <div className="settings-card">
      <h3 className="label">{isBrowser ? "Browser control (early)" : "Computer control (early)"}</h3>
      <p className="small muted">{EARLY_RESTART_NOTE}</p>
      <label className="switch-row">
        <span className="switch-copy">
          <span className="switch-title">{isBrowser ? "Browsers" : "Apps on this computer"}</span>
          <span className="switch-sub">
            {isBrowser
              ? "Agents can open browsers and use tabs you hand over from your own. Each website is asked about first."
              : "Agents can use apps with your mouse and keyboard. Each app is asked about first, and they stop when you move the mouse."}
          </span>
          {control.fixed && (
            <span className="switch-sub" role="note" title={fixedByStartTitle(control.reason)}>
              {FIXED_BY_START}
            </span>
          )}
        </span>
        <input
          className="switch-input"
          type="checkbox"
          checked={checked}
          disabled={control.fixed || busy || restarting}
          onChange={(event) => onToggle(event.target.checked)}
        />
        <span className="switch" />
      </label>
      {showRestart && (
        <div className="settings-inline-actions">
          <button type="button" className="btn sm primary" disabled={restarting} onClick={onRestart}>
            {restarting ? "Restarting Ghosthands" : "Restart Ghosthands"}
          </button>
        </div>
      )}
      {error !== undefined && (
        <p className="small error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function EarlyControlsCard({
  appSettings,
  onSaveSettings,
}: {
  readonly appSettings: AppSettings;
  readonly onSaveSettings: (settings: AppSettings) => Promise<SettingsUpdateResult>;
}) {
  const [status, setStatus] = useState<EarlyControlsStatus>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [restarting, setRestarting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.earlyControlsState().then(
      (next) => {
        if (!cancelled) setStatus(next);
      },
      (cause: unknown) => {
        if (!cancelled) setError(errorText(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async (next: AppSettings): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      const result = await onSaveSettings(next);
      if (!result.ok) setError(result.error);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const restart = async (): Promise<void> => {
    setRestarting(true);
    setError(undefined);
    try {
      const result = await window.ghosthands.restartApp();
      if (!result.ok) {
        setError(result.error);
        setRestarting(false);
      }
    } catch (cause) {
      setError(errorText(cause));
      setRestarting(false);
    }
  };

  if (status === undefined) {
    return (
      <div className="settings-card">
        <h3 className="label">Browser and desktop control (early)</h3>
        {error === undefined ? (
          <p className="small muted">Reading browser and desktop control status.</p>
        ) : (
          <p className="small error-text" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <EarlyControlsView
      earlyBrowser={appSettings.earlyBrowser}
      earlyDesktop={appSettings.earlyDesktop}
      status={status}
      busy={busy}
      error={error}
      restarting={restarting}
      onBrowser={(on) => void save({ ...appSettings, earlyBrowser: on })}
      onDesktop={(on) => void save({ ...appSettings, earlyDesktop: on })}
      onRestart={() => void restart()}
    />
  );
}
