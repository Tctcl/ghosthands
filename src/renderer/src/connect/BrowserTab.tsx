import { earlyFeatureOn } from "../../../shared/early.js";
import { EarlyControlSwitchView } from "../EarlyControlsCard";
import { OwnBrowsersCard } from "../OwnBrowsersCard";
import { SavedBrowserSessionsCard } from "../SettingsPanels";
import type { ConnectTabProps } from "./tabs";

export function BrowserTab({
  appSettings,
  earlyStatus,
  earlyBusy,
  earlyError,
  earlyRestarting,
  onEarlyToggle,
  onEarlyRestart,
}: ConnectTabProps) {
  if (earlyStatus === undefined) {
    return (
      <div className="settings-card">
        <p
          className={earlyError === undefined ? "small muted" : "small error-text"}
          role={earlyError === undefined ? "status" : "alert"}
        >
          {earlyError ?? "Reading browser control status."}
        </p>
      </div>
    );
  }
  if (!earlyFeatureOn("browser", appSettings.earlyBrowser, earlyStatus)) {
    return (
      <EarlyControlSwitchView
        feature="browser"
        saved={appSettings.earlyBrowser}
        status={earlyStatus}
        busy={earlyBusy}
        error={earlyError}
        restarting={earlyRestarting}
        onToggle={(on) => onEarlyToggle("browser", on)}
        onRestart={onEarlyRestart}
      />
    );
  }
  return (
    <div className="connect-stack">
      <p className="small muted connect-intro">
        Agents open browsers themselves. You choose which kind they may use when they ask.
      </p>
      <div className="settings-card">
        <h3 className="label">Empty browser</h3>
        <p className="small muted">Starts with nobody signed in and forgets everything.</p>
      </div>
      <SavedBrowserSessionsCard />
      <OwnBrowsersCard />
    </div>
  );
}
