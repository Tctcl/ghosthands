import type { KeyboardEvent } from "react";
import type { SettingsUpdateResult } from "../../../shared/api.js";
import type { AppSettings } from "../../../shared/settings.js";
import { Icon } from "../Icons";
import type { LayoutAction, LayoutState } from "../layout";
import {
  AboutSettings,
  AudioVideoSettings,
  GeneralSettings,
  PrivacySettings,
  ShortcutsSettings,
} from "../SettingsPanels";
import { SETTINGS_PAGES, settingsPageLabel, type SettingsPageId } from "../settingsPages";
import { UpdatesSection } from "../updates/UpdatesSection";
import type { AgentsView } from "../useAgents";
import { AgentsPermissionsSettings } from "./AgentsPermissionsSettings";
import { DevicesSettings } from "./DevicesSettings";
import type { DeviceLooksView } from "./useDeviceLooks";
import "./settings.css";

const SECTION_INTRO: Readonly<Record<SettingsPageId, string>> = {
  general: "Appearance, setup and the action log.",
  devices: "Remembered by hardware id, so each device comes back with its look.",
  av: "Default video for phone screens, audio forwarding and virtual device names.",
  agents: "Control what each agent can see and do. Risky actions always ask.",
  shortcuts: "Keys that work anywhere in Ghosthands.",
  updates: "Ghosthands checks GitHub Releases, downloads updates in the background and restarts only when you click.",
  about: "Version, licences and links.",
};

export interface SettingsPageProps {
  readonly section: SettingsPageId;
  readonly onSection: (section: SettingsPageId) => void;
  readonly agents: AgentsView;
  readonly looks: DeviceLooksView;
  readonly now: number;
  readonly layout: LayoutState;
  readonly onLayoutAction: (action: LayoutAction) => void;
  readonly appSettings: AppSettings;
  readonly onSaveSettings: (settings: AppSettings) => Promise<SettingsUpdateResult>;
  readonly adbError: string | undefined;
  readonly onShowSetup: () => void;
}

/** Full-page settings: left section list, one section at a time on the right. */
export function SettingsPage({
  section,
  onSection,
  agents,
  looks,
  now,
  layout,
  onLayoutAction,
  appSettings,
  onSaveSettings,
  adbError,
  onShowSetup,
}: SettingsPageProps) {
  const onNavKeyDown = (event: KeyboardEvent<HTMLElement>, index: number): void => {
    let next = index;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = (index + 1) % SETTINGS_PAGES.length;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      next = (index - 1 + SETTINGS_PAGES.length) % SETTINGS_PAGES.length;
    } else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = SETTINGS_PAGES.length - 1;
    else return;
    const target = SETTINGS_PAGES[next];
    if (target === undefined) return;
    event.preventDefault();
    onSection(target.id);
    document.getElementById(`settings-tab-${target.id}`)?.focus();
  };

  return (
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="Settings sections">
        <div className="settings-nav-head">
          <h2>Settings</h2>
        </div>
        <div role="tablist" aria-orientation="vertical" aria-label="Settings sections">
          {SETTINGS_PAGES.map((entry, index) => (
            <button
              key={entry.id}
              id={`settings-tab-${entry.id}`}
              type="button"
              role="tab"
              aria-selected={entry.id === section}
              aria-controls={`settings-page-${entry.id}`}
              tabIndex={entry.id === section ? 0 : -1}
              onClick={() => onSection(entry.id)}
              onKeyDown={(event) => onNavKeyDown(event, index)}
            >
              <Icon name={entry.icon} size="sm" />
              {entry.label}
            </button>
          ))}
        </div>
        <p className="settings-nav-foot small muted">Changes save as you go.</p>
      </nav>
      <section
        id={`settings-page-${section}`}
        className="settings-page"
        role="tabpanel"
        aria-labelledby={`settings-tab-${section}`}
        tabIndex={-1}
      >
        <header className="settings-page-head">
          <div>
            <h1 id="settings-page-title" className="heading">
              {settingsPageLabel(section)}
            </h1>
            <p className="body muted">{SECTION_INTRO[section]}</p>
          </div>
        </header>
        {section === "general" && (
          <>
            <GeneralSettings
              layout={layout}
              onLayoutAction={onLayoutAction}
              onShowSetup={onShowSetup}
            />
            <PrivacySettings appSettings={appSettings} onSaveSettings={onSaveSettings} />
          </>
        )}
        {section === "devices" && <DevicesSettings looks={looks} now={now} adbError={adbError} />}
        {section === "av" && <AudioVideoSettings appSettings={appSettings} onSaveSettings={onSaveSettings} />}
        {section === "agents" && <AgentsPermissionsSettings agents={agents} now={now} looks={looks} />}
        {section === "shortcuts" && <ShortcutsSettings />}
        {section === "updates" && <UpdatesSection />}
        {section === "about" && <AboutSettings />}
      </section>
    </div>
  );
}
