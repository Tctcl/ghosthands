import { useState, type KeyboardEvent } from "react";
import type { SettingsUpdateResult } from "../../../shared/api.js";
import type { AppSettings } from "../../../shared/settings.js";
import { Icon } from "../Icons";
import type { LayoutAction, LayoutState } from "../layout";
import {
  AboutSettings,
  AudioVideoSettings,
  FlowRunsSettingsCard,
  GeneralSettings,
  PrivacySettings,
} from "../SettingsPanels";
import { settingsPageLabel, settingsPagesFor, type SettingsPageId } from "../settingsPages";
import { useUsage } from "../usage/useUsage";
import { SharingSettings } from "../usage/SharingPage";
import { UpdatesSection } from "../updates/UpdatesSection";
import type { AgentsView } from "../useAgents";
import { AppsSettings } from "./apps/AppsSettings";
import { AgentsPermissionsSettings } from "./AgentsPermissionsSettings";
import { EarlyControlsCard } from "../EarlyControlsCard";
import { ShortcutsSettings } from "../shortcuts/ShortcutsSettings";
import { ChatAgentSettings } from "../agentchat/ChatAgentSettings";
import type { Macro } from "../../../shared/macros.js";
import { DevicesSettings } from "./DevicesSettings";
import { HelpersYoloCard } from "./HelpersYoloSetting";
import type { DeviceLooksView } from "./useDeviceLooks";
import "./settings.css";

const SECTION_INTRO: Readonly<Record<SettingsPageId, string>> = {
  general: "Background, appearance, setup and the action log.",
  devices: "Remembered by hardware id, so each device comes back with its look.",
  av: "Default video for phone screens, audio forwarding and virtual device names.",
  agents: "Control what each agent can see and do. Risky actions always ask.",
  apps: "What Ghosthands can read in each app, what agents learned about it, and the helpers you allow.",
  shortcuts: "Change the keys, or add your own for macros, texts and requests.",
  updates: "Ghosthands checks GitHub Releases, downloads updates in the background and restarts only when you click.",
  sharing: "What Ghosthands sends its maker about how the app is used. Nothing is sent unless you choose it.",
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
  readonly macros: readonly Macro[];
  readonly adbError: string | undefined;
  readonly onShowSetup: () => void;
  readonly onOpenFlows: () => void;
}

/** The title and description over every settings page. */
export function SettingsPageHeader({
  title,
  description,
}: {
  readonly title: string;
  readonly description?: string | undefined;
}) {
  return (
    <header className="settings-page-head">
      <h1 id="settings-page-title">{title}</h1>
      {description !== undefined && <p className="body muted">{description}</p>}
    </header>
  );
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
  macros,
  adbError,
  onShowSetup,
  onOpenFlows,
}: SettingsPageProps) {
  const sharing = useUsage();
  const [appsDetailOpen, setAppsDetailOpen] = useState(false);
  const pages = settingsPagesFor({ sharing: sharing.state?.available === true });
  // A page that is not listed in this build (Sharing while it is unavailable) shows General.
  const current: SettingsPageId = pages.some((page) => page.id === section) ? section : "general";

  const onNavKeyDown = (event: KeyboardEvent<HTMLElement>, index: number): void => {
    let next = index;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = (index + 1) % pages.length;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      next = (index - 1 + pages.length) % pages.length;
    } else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = pages.length - 1;
    else return;
    const target = pages[next];
    if (target === undefined) return;
    event.preventDefault();
    onSection(target.id);
    document.getElementById(`settings-tab-${target.id}`)?.focus();
  };

  return (
    <div className="settings-fullpage">
      <div className="settings-layout">
      <nav className="settings-nav" aria-label="Settings sections">
        <div className="settings-nav-head">
          <h2>Settings</h2>
        </div>
        <div role="tablist" aria-orientation="vertical" aria-label="Settings sections">
          {pages.map((entry, index) => (
            <button
              key={entry.id}
              id={`settings-tab-${entry.id}`}
              type="button"
              role="tab"
              aria-selected={entry.id === current}
              aria-controls={`settings-page-${entry.id}`}
              tabIndex={entry.id === current ? 0 : -1}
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
        id={`settings-page-${current}`}
        className="settings-page"
        role="tabpanel"
        aria-labelledby={`settings-tab-${current}`}
        tabIndex={-1}
      >
        {!(current === "apps" && appsDetailOpen) && (
          <SettingsPageHeader title={settingsPageLabel(current)} description={SECTION_INTRO[current]} />
        )}
        {current === "general" && (
          <>
            <GeneralSettings
              appSettings={appSettings}
              onSaveSettings={onSaveSettings}
              layout={layout}
              onLayoutAction={onLayoutAction}
              onShowSetup={onShowSetup}
            />
            <PrivacySettings appSettings={appSettings} onSaveSettings={onSaveSettings} />
          </>
        )}
        {current === "devices" && <DevicesSettings looks={looks} now={now} adbError={adbError} />}
        {current === "av" && <AudioVideoSettings appSettings={appSettings} onSaveSettings={onSaveSettings} />}
        {current === "agents" && (
          <>
            <ChatAgentSettings
              chosen={appSettings.chatAgent}
              onChoose={(chatAgent) => void onSaveSettings({ ...appSettings, chatAgent })}
            />
            <EarlyControlsCard appSettings={appSettings} onSaveSettings={onSaveSettings} />
            <HelpersYoloCard state={agents.state} />
            <FlowRunsSettingsCard
              appSettings={appSettings}
              onSaveSettings={onSaveSettings}
              onOpenFlows={onOpenFlows}
            />
            <AgentsPermissionsSettings agents={agents} now={now} looks={looks} />
          </>
        )}
        {current === "apps" && <AppsSettings onDetailChange={setAppsDetailOpen} />}
        {current === "shortcuts" && (
          <ShortcutsSettings appSettings={appSettings} macros={macros} onSaveSettings={onSaveSettings} />
        )}
        {current === "updates" && <UpdatesSection />}
        {current === "sharing" && <SharingSettings usage={sharing} />}
        {current === "about" && <AboutSettings />}
      </section>
      </div>
    </div>
  );
}
