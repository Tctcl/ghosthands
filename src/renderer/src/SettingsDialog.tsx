import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import type { SettingsUpdateResult } from "../../shared/api.js";
import type { AppSettings } from "../../shared/settings.js";
import { SETTINGS_PAGES, type SettingsPageId } from "./settingsPages";
import {
  AboutSettings,
  AgentsSettings,
  GeneralSettings,
  PhoneSettings,
  PrivacySettings,
  ScriptApiSettings,
} from "./SettingsPanels";
import { Icon } from "./Icons";
import type { LayoutAction, LayoutState } from "./layout";
import type { StartOptions } from "./startOptions";
import type { AgentsView } from "./useAgents";

function TrapDialog({
  children,
  titleId,
  initialFocusId,
  onClose,
}: {
  children: ReactNode;
  titleId: string;
  initialFocusId: string;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    const focusable = () =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(
          "button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])",
        ),
      ).filter((element) => element.offsetParent !== null);
    const target = document.getElementById(initialFocusId);
    const first = target ?? focusable()[0];
    if (first !== undefined) first.focus();
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) return;
      const current = document.activeElement;
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (firstItem === undefined || lastItem === undefined) return;
      if (event.shiftKey && current === firstItem) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && current === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    };
    dialog.addEventListener("keydown", onKeyDown);
    return () => dialog.removeEventListener("keydown", onKeyDown);
  }, [initialFocusId]);

  return (
    <div className="dialog-backdrop" role="presentation">
      <div ref={dialogRef} className="settings-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        {children}
      </div>
    </div>
  );
}

export function SettingsDialog({
  page,
  onPageChange,
  onClose,
  agents,
  now,
  layout,
  onLayoutAction,
  startOptions,
  onStartOptionsChange,
  appSettings,
  onSaveSettings,
  adbError,
  onShowGuide,
  onShowSetup,
}: {
  page: SettingsPageId;
  onPageChange: (page: SettingsPageId) => void;
  onClose: () => void;
  agents: AgentsView;
  now: number;
  layout: LayoutState;
  onLayoutAction: (action: LayoutAction) => void;
  startOptions: StartOptions;
  onStartOptionsChange: (options: StartOptions) => void;
  appSettings: AppSettings;
  onSaveSettings: (settings: AppSettings) => Promise<SettingsUpdateResult>;
  adbError: string | undefined;
  onShowGuide: () => void;
  onShowSetup: () => void;
}) {
  const close = (): void => {
    onClose();
    requestAnimationFrame(() => {
      document.querySelector<HTMLButtonElement>('button[aria-controls="settings-menu"]')?.focus();
    });
  };

  const onNavKeyDown = (event: KeyboardEvent<HTMLElement>, index: number) => {
    let next = index;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = (index + 1) % SETTINGS_PAGES.length;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = (index - 1 + SETTINGS_PAGES.length) % SETTINGS_PAGES.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = SETTINGS_PAGES.length - 1;
    else return;
    const target = SETTINGS_PAGES[next];
    if (target === undefined) return;
    event.preventDefault();
    onPageChange(target.id);
    document.getElementById(`settings-tab-${target.id}`)?.focus();
  };

  const pageLabel = SETTINGS_PAGES.find((entry) => entry.id === page)?.label ?? "Settings";

  return (
    <TrapDialog titleId="settings-dialog-title" initialFocusId={`settings-tab-${page}`} onClose={close}>
      <header className="settings-head">
        <div>
          <span className="label">Settings</span>
          <h2 id="settings-dialog-title" className="heading">
            {pageLabel}
          </h2>
        </div>
        <button type="button" className="icon-btn" aria-label="Close settings" onClick={close}>
          <Icon name="x" />
        </button>
      </header>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          <div role="tablist" aria-orientation="vertical" aria-label="Settings sections">
            {SETTINGS_PAGES.map((entry, index) => (
              <button
                key={entry.id}
                id={`settings-tab-${entry.id}`}
                type="button"
                role="tab"
                aria-selected={entry.id === page}
                aria-controls={`settings-page-${entry.id}`}
                tabIndex={entry.id === page ? 0 : -1}
                onClick={() => onPageChange(entry.id)}
                onKeyDown={(event) => onNavKeyDown(event, index)}
              >
                <Icon name={entry.icon} size="sm" />
                {entry.label}
              </button>
            ))}
          </div>
        </nav>
        <section
          id={`settings-page-${page}`}
          className="settings-page"
          role="tabpanel"
          aria-labelledby={`settings-tab-${page}`}
          tabIndex={-1}
        >
          {page === "general" && (
            <GeneralSettings
              layout={layout}
              onLayoutAction={onLayoutAction}
              startOptions={startOptions}
              onStartOptionsChange={onStartOptionsChange}
              onShowGuide={onShowGuide}
              onShowSetup={onShowSetup}
            />
          )}
          {page === "phone" && (
            <PhoneSettings appSettings={appSettings} adbError={adbError} onSaveSettings={onSaveSettings} />
          )}
          {page === "agents" && <AgentsSettings agents={agents} now={now} />}
          {page === "scripts" && <ScriptApiSettings port={agents.state?.port} />}
          {page === "privacy" && <PrivacySettings />}
          {page === "about" && <AboutSettings />}
        </section>
      </div>
    </TrapDialog>
  );
}
