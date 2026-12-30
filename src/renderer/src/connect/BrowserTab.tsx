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
      <div className="connect-stack">
        <div className="settings-card">
          <p
            className={earlyError === undefined ? "small muted" : "small error-text"}
            role={earlyError === undefined ? "status" : "alert"}
          >
            {earlyError ?? "Reading browser control status."}
          </p>
        </div>
      </div>
    );
  }
  if (!earlyFeatureOn("browser", appSettings.earlyBrowser, earlyStatus)) {
    return (
      <div className="connect-stack">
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
      </div>
    );
  }
  return (
    <div className="connect-stack">
      <p className="small muted connect-intro">
        Agents open browsers themselves. You choose which kind they may use when they ask.
      </p>
      <div className="settings-card connect-choice">
        <div className="connect-choice-head">
          <h3 className="connect-choice-title">Empty browser</h3>
          <span className="connect-choice-state">
            <span className="dot ready" aria-hidden="true" />
            Always ready
          </span>
        </div>
        <p className="small muted">Starts with nobody signed in and forgets everything.</p>
      </div>
      <SavedBrowserSessionsCard />
      <OwnBrowsersCard connect />
    </div>
  );
}
