import { useEffect, useState } from "react";
import type { SettingsUpdateResult } from "../../../shared/api.js";
import type { EarlyControlsStatus, EarlyFeature } from "../../../shared/early.js";
import type { AppSettings } from "../../../shared/settings.js";
import { Icon } from "../Icons";
import {
  connectTabsFor,
  nextConnectTab,
  rememberedConnectTab,
  type ConnectTabId,
} from "../connect/tabs";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The Devices setup step: the same Phone, Browser and This computer tabs as Connect. */
export function DevicesStep({
  appSettings,
  onSaveSettings,
}: {
  readonly appSettings: AppSettings;
  readonly onSaveSettings: (settings: AppSettings) => Promise<SettingsUpdateResult>;
}) {
  const [selected, setSelected] = useState<ConnectTabId>(() => rememberedConnectTab());
  const [earlyStatus, setEarlyStatus] = useState<EarlyControlsStatus>();
  const [earlyError, setEarlyError] = useState<string>();
  const [earlyBusy, setEarlyBusy] = useState(false);
  const [earlyRestarting, setEarlyRestarting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.earlyControlsState().then(
      (next) => {
        if (!cancelled) setEarlyStatus(next);
      },
      (cause: unknown) => {
        if (!cancelled) setEarlyError(errorText(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const tabs = connectTabsFor(earlyStatus);
  const active = tabs.find((tab) => tab.id === selected) ?? tabs[0];

  const saveEarly = async (feature: EarlyFeature, on: boolean): Promise<void> => {
    setEarlyBusy(true);
    setEarlyError(undefined);
    const next =
      feature === "browser" ? { ...appSettings, earlyBrowser: on } : { ...appSettings, earlyDesktop: on };
    try {
      const result = await onSaveSettings(next);
      if (!result.ok) setEarlyError(result.error);
    } catch (cause) {
      setEarlyError(errorText(cause));
    } finally {
      setEarlyBusy(false);
    }
  };

  const restartEarly = async (): Promise<void> => {
    setEarlyRestarting(true);
    setEarlyError(undefined);
    try {
      const result = await window.ghosthands.restartApp();
      if (!result.ok) {
        setEarlyError(result.error);
        setEarlyRestarting(false);
      }
    } catch (cause) {
      setEarlyError(errorText(cause));
      setEarlyRestarting(false);
    }
  };

  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, current: ConnectTabId): void => {
    const next = nextConnectTab(
      current,
      event.key,
      tabs.map((tab) => tab.id),
    );
    if (next === undefined) return;
    event.preventDefault();
    setSelected(next);
    const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    const index = tabs.findIndex((tab) => tab.id === next);
    buttons?.[index]?.focus();
  };

  if (active === undefined) {
    return (
      <div className="setup-card">
        <p className="setup-card-text">Checking which devices this computer can use.</p>
      </div>
    );
  }
  const ActiveBody = active.Body;

  return (
    <div className="setup-devices">
      <div className="connect-tabs" role="tablist" aria-label="Device kind">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            className="connect-tab"
            aria-selected={active.id === tab.id}
            aria-controls={`setup-device-${tab.id}`}
            tabIndex={active.id === tab.id ? 0 : -1}
            onClick={() => setSelected(tab.id)}
            onKeyDown={(event) => onTabKeyDown(event, tab.id)}
          >
            <Icon name={tab.icon} size="sm" />
            {tab.label}
          </button>
        ))}
      </div>
      <section
        id={`setup-device-${active.id}`}
        className="setup-device-panel"
        role="tabpanel"
        aria-label={active.label}
      >
        <ActiveBody
          appSettings={appSettings}
          earlyStatus={earlyStatus}
          earlyBusy={earlyBusy}
          earlyError={earlyError}
          earlyRestarting={earlyRestarting}
          onEarlyToggle={(feature, on) => void saveEarly(feature, on)}
          onEarlyRestart={() => void restartEarly()}
          onOpenAdbSettings={undefined}
          onOpenRescue={undefined}
        />
      </section>
    </div>
  );
}
