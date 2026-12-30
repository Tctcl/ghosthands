import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { SettingsUpdateResult } from "../../../shared/api.js";
import type { EarlyControlsStatus, EarlyFeature } from "../../../shared/early.js";
import type { AppSettings } from "../../../shared/settings.js";
import { Icon } from "../Icons";
import { connectDialogFrame } from "./dialogFrame";
import {
  connectTabsFor,
  nextConnectTab,
  rememberConnectTab,
  rememberedConnectTab,
  type ConnectTabId,
} from "./tabs";
import "./connect.css";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface ConnectDialogProps {
  readonly onClose: () => void;
  readonly initialTab?: ConnectTabId | undefined;
  readonly onOpenAdbSettings?: (() => void) | undefined;
  readonly onOpenRescue?: (() => void) | undefined;
  readonly appSettings: AppSettings;
  readonly onSaveSettings: (settings: AppSettings) => Promise<SettingsUpdateResult>;
}

/** One modal for every kind of device, with a tab from the registry for each. */
export function ConnectDialog({
  onClose,
  initialTab,
  onOpenAdbSettings,
  onOpenRescue,
  appSettings,
  onSaveSettings,
}: ConnectDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<ConnectTabId>(() => {
    const start = initialTab ?? rememberedConnectTab();
    rememberConnectTab(start);
    return start;
  });
  const [earlyStatus, setEarlyStatus] = useState<EarlyControlsStatus>();
  const [earlyError, setEarlyError] = useState<string>();
  const [earlyBusy, setEarlyBusy] = useState(false);
  const [earlyRestarting, setEarlyRestarting] = useState(false);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window === "undefined" ? 1440 : window.innerWidth,
    height: typeof window === "undefined" ? 900 : window.innerHeight,
  }));
  const selectedRef = useRef<ConnectTabId>(selected);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  useEffect(() => {
    const onResize = (): void => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.earlyControlsState().then(
      (next) => {
        if (cancelled) return;
        setEarlyStatus(next);
        const tabsNow = connectTabsFor(next);
        if (!tabsNow.some((tab) => tab.id === selectedRef.current)) {
          const fallback = tabsNow[0];
          if (fallback !== undefined) {
            setSelected(fallback.id);
            rememberConnectTab(fallback.id);
          }
        }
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

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const root = dialogRef.current;
      if (root === null) return;
      const focusables = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button, input, select, textarea, summary, a[href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => !element.hasAttribute("disabled") && element.offsetParent !== null);
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (first === undefined || last === undefined) return;
      const focused = document.activeElement;
      if (event.shiftKey) {
        if (focused === first || !root.contains(focused)) {
          event.preventDefault();
          last.focus();
        }
      } else if (focused === last || !root.contains(focused)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const chooseTab = (id: ConnectTabId): void => {
    selectedRef.current = id;
    setSelected(id);
    rememberConnectTab(id);
  };

  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, current: ConnectTabId): void => {
    const next = nextConnectTab(
      current,
      event.key,
      tabs.map((tab) => tab.id),
    );
    if (next === undefined) return;
    event.preventDefault();
    chooseTab(next);
    dialogRef.current?.querySelector<HTMLButtonElement>(`#connect-tab-${next}`)?.focus();
  };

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

  if (active === undefined) return null;
  const ActiveBody = active.Body;
  const frame = connectDialogFrame(viewport.width, viewport.height);

  return (
    <div
      className="connect-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="connect-wizard connect-dialog"
        style={{ width: frame.width, height: frame.height, left: frame.left, top: frame.top }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-dialog-title"
        aria-describedby="connect-dialog-desc"
        tabIndex={-1}
      >
        <header className="connect-head">
          <div>
            <h2 id="connect-dialog-title" className="heading">
              Connect a device
            </h2>
            <p id="connect-dialog-desc" className="small muted">
              Choose what agents may use.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" title="Close">
            <Icon name="x" />
          </button>
        </header>

        <div className="connect-tabs connect-dialog-tabs" role="tablist" aria-label="Device kind">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`connect-tab-${tab.id}`}
              className="connect-tab"
              aria-selected={active.id === tab.id}
              aria-controls={`connect-panel-${tab.id}`}
              tabIndex={active.id === tab.id ? 0 : -1}
              onClick={() => chooseTab(tab.id)}
              onKeyDown={(event) => onTabKeyDown(event, tab.id)}
            >
              <Icon name={tab.icon} size="sm" />
              {tab.label}
            </button>
          ))}
        </div>

        <div className="connect-dialog-body">
          <section
            id={`connect-panel-${active.id}`}
            className="connect-panel"
            role="tabpanel"
            aria-labelledby={`connect-tab-${active.id}`}
          >
            <ActiveBody
              appSettings={appSettings}
              earlyStatus={earlyStatus}
              earlyBusy={earlyBusy}
              earlyError={earlyError}
              earlyRestarting={earlyRestarting}
              onEarlyToggle={(feature, on) => void saveEarly(feature, on)}
              onEarlyRestart={() => void restartEarly()}
              onOpenAdbSettings={onOpenAdbSettings}
              onOpenRescue={onOpenRescue}
            />
          </section>
        </div>
      </div>
    </div>
  );
}
