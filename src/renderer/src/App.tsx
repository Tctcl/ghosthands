import { useCallback, useEffect, useState, type CSSProperties } from "react";
import type { ActivityEntry } from "../../shared/agents.js";
import { DeviceScreen } from "./DeviceScreen";
import { EmptyState } from "./EmptyState";
import { loadMode, saveMode, type Mode } from "./modes";
import { panelId } from "./ModeSwitch";
import { PlaceholderPage } from "./PlaceholderPage";
import { PermissionDialog } from "./PermissionDialog";
import { ConfigureDialog } from "./ConfigureDialog";
import { presenceOn } from "./presence";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { useAgents } from "./useAgents";
import { useDevices } from "./useDevices";

/** The current time, refreshed every 15 seconds, for presence badges. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function initialMode(): Mode {
  try {
    return loadMode(window.localStorage);
  } catch {
    return "agents";
  }
}

export function App() {
  const result = useDevices();
  const devices = result?.ok === true ? result.devices : [];
  // Screens open only when the user clicks a device or an agent with permission needs one.
  const [openSerials, setOpenSerials] = useState<readonly string[]>([]);
  const [selectedSerial, setSelectedSerial] = useState<string>();
  const openScreen = useCallback((serial: string) => {
    setOpenSerials((list) => (list.includes(serial) ? list : [...list, serial]));
    setSelectedSerial(serial);
  }, []);
  const closeScreen = (serial: string) => {
    setOpenSerials((list) => list.filter((s) => s !== serial));
    setSelectedSerial((selected) => (selected === serial ? undefined : selected));
  };
  const selectForAgent = useCallback((serial: string) => setSelectedSerial(serial), []);
  const agents = useAgents(openScreen, selectForAgent);
  const paused = agents.state?.paused === true;
  const [mode, setMode] = useState<Mode>(initialMode);
  useEffect(() => {
    try {
      saveMode(window.localStorage, mode);
    } catch {
      // Storage can be unavailable; the mode still works for this window.
    }
  }, [mode]);
  const [configureClients, setConfigureClients] = useState<Awaited<ReturnType<typeof window.ghosthands.listClients>>>();
  const now = useNow();

  const openConfigureAgents = (): void => {
    void window.ghosthands.listClients().then((list) => setConfigureClients(list));
  };

  const selected =
    selectedSerial !== undefined && openSerials.includes(selectedSerial) ? selectedSerial : openSerials[0];
  const columns = openSerials.length <= 3 ? Math.max(1, openSerials.length) : Math.ceil(Math.sqrt(openSerials.length));
  const rows = Math.max(1, Math.ceil(openSerials.length / columns));
  const prompt = agents.prompts[0];
  const placeholder = mode === "camera" || mode === "games";

  const gridStyle: CSSProperties | undefined =
    mode === "agents" && openSerials.length > 0
      ? {
          display: "grid",
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
          gap: "var(--space-4)",
        }
      : undefined;
  const bodyClass =
    mode === "agents" ? "main-body agents-body" : mode === "use" ? "main-body use-body" : "main-body placeholder-body";

  return (
    <div className="app">
      <TopBar
        mode={mode}
        onModeChange={setMode}
        paused={paused}
        onTogglePause={() => void window.ghosthands.setPaused(!paused)}
      />
      {paused && (
        <p className="paused-banner body" role="status">
          All agents are paused. Their tool calls are refused until you resume.
        </p>
      )}
      <div
        className="workspace"
        role="tabpanel"
        id={panelId(mode)}
        aria-labelledby={`mode-tab-${mode}`}
      >
        <Sidebar
          result={result}
          devices={devices}
          openSerials={openSerials}
          onOpen={openScreen}
          agents={agents}
          onConfigureAgents={openConfigureAgents}
        />
        <main className="main">
          {mode === "agents" && (
            <header className="main-head">
              <h1 className="heading">Screens</h1>
              <span className="muted small">
                {openSerials.length === 0 ? "none open" : `${openSerials.length} open`}
              </span>
            </header>
          )}
          <div className={bodyClass} style={gridStyle}>
            {mode === "camera" && <PlaceholderPage mode="camera" />}
            {mode === "games" && <PlaceholderPage mode="games" />}
            {!placeholder && result === undefined && <p className="muted">Looking for devices.</p>}
            {!placeholder &&
              result !== undefined &&
              ((mode === "agents" && openSerials.length === 0) || (mode === "use" && selected === undefined)) &&
              (devices.length > 0 ? (
                <EmptyState title="Pick a device">
                  <p className="body">
                    {mode === "use"
                      ? "Choose a device on the left to open its screen. When an agent you allowed starts working on a device, its screen opens here and its cursor stays visible."
                      : "Choose a device on the left to see its screen. When an agent you allowed starts working on a device, its screen opens here by itself."}
                  </p>
                </EmptyState>
              ) : (
                <EmptyState title="No phone connected">
                  <p className="body">
                    Plug in an Android phone with USB debugging on, or start an emulator. Ghosthands lists it here as
                    soon as adb sees it.
                  </p>
                </EmptyState>
              ))}
            {openSerials.map((serial) => {
              const device = devices.find((d) => d.serial === serial);
              const present: readonly ActivityEntry[] = presenceOn(serial, agents.activity, now);
              return (
                <DeviceScreen
                  key={serial}
                  serial={serial}
                  device={device}
                  mode={mode}
                  visible={mode === "agents" || (mode === "use" && serial === selected)}
                  present={present}
                  onClose={() => closeScreen(serial)}
                />
              );
            })}
          </div>
        </main>
      </div>
      {prompt !== undefined && <PermissionDialog prompt={prompt} onAnswer={(allow) => agents.answer(prompt.id, allow)} />}
      {configureClients !== undefined && (
        <ConfigureDialog
          clients={configureClients}
          onApply={(ids) => window.ghosthands.configureClients(ids)}
          onClose={() => setConfigureClients(undefined)}
        />
      )}
    </div>
  );
}
