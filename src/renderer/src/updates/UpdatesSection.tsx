import { useState } from "react";
import {
  DEFAULT_UPDATE_SETTINGS,
  isStableChannelAvailable,
  canRestartUpdate,
  isCheckingOrDownloading,
  type PackageManagerId,
  type UpdateChannel,
  type UpdateSettings,
  type UpdateState,
} from "../../../shared/updates.js";
import { WHATS_NEW } from "../../../shared/whats-new.js";
import { useUpdateState } from "./useUpdateState";
import { WhatsNewList } from "./WhatsNew";

const MANAGER_LABELS: Readonly<Record<PackageManagerId, string>> = {
  winget: "winget",
  scoop: "Scoop",
  aur: "the AUR package",
  deb: "the deb package",
  rpm: "the rpm package",
};

function statusText(state: UpdateState): string {
  switch (state.phase) {
    case "idle":
      return "Updates are checked automatically in the background.";
    case "checking":
      return "Checking for updates.";
    case "up-to-date":
      return "You have the latest version.";
    case "downloading": {
      const version = state.latestVersion === undefined ? "the update" : `version ${state.latestVersion}`;
      return `Downloading ${version} (${state.progress ?? 0}%).`;
    }
    case "ready":
      return `Version ${state.latestVersion ?? "of Ghosthands"} is ready to install. Ghosthands restarts only when you click Restart to update.`;
    case "available": {
      const manager = state.managedBy === undefined ? "a package manager" : MANAGER_LABELS[state.managedBy];
      return `A new version is available (${state.latestVersion ?? "newer than this one"}). This install is managed by ${manager}, so update it with the command below.`;
    }
    case "error":
      return state.error ?? "The update check failed.";
  }
}

/** Update settings and status for the Settings dialog. */
export function UpdatesSection() {
  const { state, setState } = useUpdateState();
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<string>();

  const settings: UpdateSettings = state?.settings ?? DEFAULT_UPDATE_SETTINGS;
  const stableAvailable = state !== undefined && isStableChannelAvailable(state.currentVersion);
  const busy = state !== undefined && isCheckingOrDownloading(state);

  const save = async (next: UpdateSettings): Promise<void> => {
    setSaving(true);
    setActionError(undefined);
    try {
      setState(await window.ghosthands.updateSettings(next));
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };

  const checkNow = async (): Promise<void> => {
    setActionError(undefined);
    setCopied(false);
    try {
      setState(await window.ghosthands.checkForUpdates());
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const restart = async (): Promise<void> => {
    setActionError(undefined);
    try {
      const result = await window.ghosthands.restartToUpdate();
      if (!result.ok) setActionError(result.error);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const copyCommand = (command: string): void => {
    void window.ghosthands.copyText(command).then(
      () => setCopied(true),
      () => setActionError("Could not copy the update command."),
    );
  };

  const setChannel = (channel: UpdateChannel): void => {
    if (channel === settings.channel) return;
    void save({ ...settings, channel });
  };

  return (
    <div className="settings-section updates-section">
      <div className="settings-card">
        <div className="settings-card-head">
          <h3 className="label">Updates</h3>
          <span className="small muted">Version {state?.currentVersion ?? "unknown"}</span>
        </div>
        {state === undefined ? (
          <p className="small muted">Reading update state.</p>
        ) : (
          <>
            <p className="small">{statusText(state)}</p>
            {state.phase === "available" && state.updateCommand !== undefined && (
              <div className="updates-command">
                <code className="code updates-command-text">{state.updateCommand}</code>
                <button type="button" className="btn xs" onClick={() => copyCommand(state.updateCommand ?? "")}>
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            )}
            {state.phase === "downloading" && (
              <div
                className="updates-progress"
                role="progressbar"
                aria-label="Update download"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={state.progress ?? 0}
              >
                <span style={{ width: `${state.progress ?? 0}%` }} />
              </div>
            )}
            <div className="updates-actions">
              <button
                type="button"
                className="btn sm"
                disabled={busy || state.phase === "ready"}
                data-usage="update-check"
                onClick={() => void checkNow()}
              >
                {state.phase === "checking" ? "Checking" : "Check now"}
              </button>
              {canRestartUpdate(state) && (
                <button type="button" className="btn sm primary" data-usage="update-restart" onClick={() => void restart()}>
                  Restart to update
                </button>
              )}
            </div>
            {actionError !== undefined && <p className="small error-text">{actionError}</p>}
          </>
        )}
      </div>

      <div className="settings-card">
        <h3 className="label">Automatic checks</h3>
        <label className="switch-row">
          <span className="switch-copy">
            <span className="switch-title">Check for updates automatically</span>
            <span className="switch-sub">Checks on start and every 6 hours, then downloads in the background.</span>
          </span>
          <input
            className="switch-input"
            type="checkbox"
            checked={settings.autoCheck}
            disabled={saving}
            onChange={(event) => void save({ ...settings, autoCheck: event.target.checked })}
          />
          <span className="switch" />
        </label>
      </div>

      <div className="settings-card">
        <h3 className="label">Channel</h3>
        <div className="segmented" role="group" aria-label="Update channel">
          <button
            type="button"
            aria-pressed={settings.channel === "stable"}
            disabled={saving || !stableAvailable}
            onClick={() => setChannel("stable")}
          >
            Stable
          </button>
          <button
            type="button"
            aria-pressed={settings.channel === "preview"}
            disabled={saving}
            onClick={() => setChannel("preview")}
          >
            Preview
          </button>
        </div>
        <p className="small muted">
          {stableAvailable
            ? "Stable gets final releases. Preview also gets prerelease versions. A channel change takes effect on the next check."
            : "Preview gets every alpha and beta. Stable opens with version 1.0."}
        </p>
      </div>

      <details className="settings-card">
        <summary className="label">{WHATS_NEW.title}</summary>
        <WhatsNewList />
      </details>

      <p className="small muted">
        Installed with winget, Scoop, AUR, deb or rpm? Ghosthands shows the package manager's update command instead of
        replacing its files.
      </p>
    </div>
  );
}
