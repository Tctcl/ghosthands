import { useEffect, useState } from "react";
import type { EarlyControlsStatus } from "../../../shared/early.js";
import type { AppsEvent, OpenApp } from "../../../shared/desktops.js";
import { FIXED_BY_START, fixedByStartTitle } from "../EarlyControlsCard";
import type { ConnectTabProps } from "./tabs";

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function applyAppsEvent(list: readonly OpenApp[], event: AppsEvent): readonly OpenApp[] {
  switch (event.kind) {
    case "open":
      return [...list.filter((item) => item.id !== event.app.id), event.app];
    case "changed":
      if (!list.some((item) => item.id === event.app.id)) return [...list, event.app];
      return list.map((item) => (item.id === event.app.id ? event.app : item));
    case "closed":
      return list.filter((item) => item.id !== event.id);
    case "picture":
      return list;
  }
}

export interface ComputerControlState {
  readonly checked: boolean;
  readonly stateLabel: string;
  readonly stateTone: "ready" | "warn" | "muted";
  readonly restartNeeded: boolean;
  readonly switchDisabled: boolean;
  readonly fixedReason: string | undefined;
  /** The variable and value for the tooltip. */
  readonly fixedDetail: string | undefined;
}

/** What the computer control switch and its state say right now. */
export function computerControlState(
  saved: boolean,
  control: EarlyControlsStatus["desktop"],
  busy: boolean,
  restarting: boolean,
): ComputerControlState {
  const checked = control.fixed ? control.running : saved;
  const restartNeeded = !control.fixed && saved !== control.running;
  const stateLabel = control.fixed
    ? control.running
      ? "On, fixed"
      : "Off, fixed"
    : restartNeeded
      ? saved
        ? "On after restart"
        : "Off after restart"
      : control.running
        ? "On"
        : "Off";
  const stateTone = control.running && !restartNeeded ? "ready" : control.fixed || restartNeeded ? "warn" : "muted";
  const fixedReason = control.fixed ? FIXED_BY_START : undefined;
  const fixedDetail = control.fixed ? fixedByStartTitle(control.reason) : undefined;
  return {
    checked,
    stateLabel,
    stateTone,
    restartNeeded,
    switchDisabled: control.fixed || busy || restarting,
    fixedReason,
    fixedDetail,
  };
}

export function ComputerAppsView({
  apps,
  error,
}: {
  readonly apps: readonly OpenApp[] | undefined;
  readonly error: string | undefined;
}) {
  return (
    <div className="settings-card">
      <div className="connect-choice-head">
        <h3 className="label">Apps agents use right now</h3>
        {apps !== undefined && apps.length > 0 && (
          <span className="connect-choice-state">
            <span className="dot ready" aria-hidden="true" />
            {apps.length} in use
          </span>
        )}
      </div>
      {error !== undefined && (
        <p className="small error-text" role="alert">
          {error}
        </p>
      )}
      {apps === undefined ? (
        error === undefined ? (
          <p className="small muted" role="status">
            Checking apps.
          </p>
        ) : null
      ) : apps.length === 0 ? (
        <p className="small muted">No apps in use right now.</p>
      ) : (
        <ul className="permission-list">
          {apps.map((app) => (
            <li key={app.id} className="permission-row">
              <div className="permission-text">
                <span className="agent-name">{app.name}</span>
                <span className="small muted">
                  {app.title === "" ? `${app.agentName} is using it` : `${app.agentName}, ${app.title}`}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ComputerAppsCard() {
  const [apps, setApps] = useState<readonly OpenApp[]>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.appsList().then(
      (list) => {
        if (!cancelled) setApps(list);
      },
      (cause: unknown) => {
        if (!cancelled) setError(errorText(cause));
      },
    );
    const unsubscribe = window.ghosthands.onAppsEvent((event) => {
      setApps((current) => applyAppsEvent(current ?? [], event));
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return <ComputerAppsView apps={apps} error={error} />;
}

export function ComputerTab({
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
            {earlyError ?? "Reading computer control status."}
          </p>
        </div>
      </div>
    );
  }
  if (!earlyStatus.desktopSupported) {
    return (
      <div className="connect-stack">
        <div className="settings-card">
          <p className="small muted">Apps on this computer can only be used on Windows.</p>
        </div>
      </div>
    );
  }
  const control = computerControlState(
    appSettings.earlyDesktop,
    earlyStatus.desktop,
    earlyBusy,
    earlyRestarting,
  );
  const disabledReason =
    control.fixedDetail ??
    control.fixedReason ??
    (earlyBusy ? "Saving the choice." : earlyRestarting ? "Restarting Ghosthands." : undefined);
  return (
    <div className="connect-stack">
      <div className="settings-card connect-choice">
        <div className="connect-choice-head">
          <h3 className="label">Computer control (early)</h3>
          <span className={`connect-choice-state tone-${control.stateTone}`}>
            <span className={control.stateTone === "ready" ? "dot ready" : control.stateTone === "warn" ? "dot warn" : "dot"} aria-hidden="true" />
            {control.stateLabel}
          </span>
        </div>
        <p className="small muted">
          Agents can see and use apps on this computer with your mouse and keyboard. Every app is asked about first.
          They let go when you move the mouse or type.
        </p>
        <label className="switch-row connect-switch-row">
          <span className="switch-copy">
            <span className="switch-title">Apps on this computer</span>
            <span className="switch-sub">
              {control.checked
                ? "Agents may ask to use an app. Each app is asked about first."
                : "Agents cannot use apps on this computer."}
            </span>
          </span>
          <input
            className="switch-input"
            type="checkbox"
            checked={control.checked}
            disabled={control.switchDisabled}
            title={disabledReason}
            onChange={(event) => onEarlyToggle("desktop", event.target.checked)}
          />
          <span className="switch" />
        </label>
        {control.fixedReason !== undefined && (
          <p className="small muted" role="note" title={control.fixedDetail}>
            {control.fixedReason}
          </p>
        )}
        {control.restartNeeded && (
          <div className="connect-restart-row">
            <p className="small">Saved. Restart Ghosthands to apply this change.</p>
            <button type="button" className="btn sm primary" disabled={earlyRestarting} onClick={onEarlyRestart}>
              {earlyRestarting ? "Restarting Ghosthands" : "Restart Ghosthands"}
            </button>
          </div>
        )}
        {earlyError !== undefined && (
          <p className="small error-text" role="alert">
            {earlyError}
          </p>
        )}
      </div>
      <ComputerAppsCard />
    </div>
  );
}
