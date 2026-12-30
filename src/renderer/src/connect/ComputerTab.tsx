import { useEffect, useState } from "react";
import type { AppsEvent, OpenApp } from "../../../shared/desktops.js";
import { earlyFeatureOn } from "../../../shared/early.js";
import { EarlyControlSwitchView } from "../EarlyControlsCard";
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

export function ComputerAppsView({
  apps,
  error,
}: {
  readonly apps: readonly OpenApp[] | undefined;
  readonly error: string | undefined;
}) {
  return (
    <div className="settings-card">
      <div className="section-label">
        <span>Apps agents use right now</span>
        {apps !== undefined && apps.length > 0 && <span className="label-extra">{apps.length}</span>}
      </div>
      {error !== undefined && (
        <p className="small error-text" role="alert">
          {error}
        </p>
      )}
      {apps === undefined ? (
        error === undefined ? (
          <p className="small muted">Checking apps.</p>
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

function ComputerOn() {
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

  return (
    <div className="connect-stack">
      <div className="settings-card">
        <h3 className="label">What agents can do</h3>
        <p className="small muted">
          Agents can see and use apps on this computer with your mouse and keyboard. Every app is asked about first.
          They let go when you move the mouse or type.
        </p>
      </div>
      <ComputerAppsView apps={apps} error={error} />
    </div>
  );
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
      <div className="settings-card">
        <p
          className={earlyError === undefined ? "small muted" : "small error-text"}
          role={earlyError === undefined ? "status" : "alert"}
        >
          {earlyError ?? "Reading computer control status."}
        </p>
      </div>
    );
  }
  if (!earlyStatus.desktopSupported) return null;
  if (!earlyFeatureOn("desktop", appSettings.earlyDesktop, earlyStatus)) {
    return (
      <EarlyControlSwitchView
        feature="desktop"
        saved={appSettings.earlyDesktop}
        status={earlyStatus}
        busy={earlyBusy}
        error={earlyError}
        restarting={earlyRestarting}
        onToggle={(on) => onEarlyToggle("desktop", on)}
        onRestart={onEarlyRestart}
      />
    );
  }
  return <ComputerOn />;
}
