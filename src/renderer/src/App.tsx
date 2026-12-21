import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { ActivityEntry } from "../../shared/agents.js";
import { connectionKind, displayName, isReady, type Device } from "../../shared/devices.js";
import { AgentsPanel } from "./AgentsPanel";
import mark from "./assets/mark.svg";
import { ConfigureDialog } from "./ConfigureDialog";
import { PermissionDialog } from "./PermissionDialog";
import { ScreenView } from "./ScreenView";
import { useAgents } from "./useAgents";
import { useDevices } from "./useDevices";

const CONNECTION_LABEL = { usb: "USB", wifi: "Wi-Fi", emulator: "Emulator" } as const;
/** How long an agent counts as present on a device after its last action. */
const PRESENCE_MS = 2 * 60_000;

function stateLabel(device: Device): string {
  switch (device.state) {
    case "device":
      return CONNECTION_LABEL[connectionKind(device)];
    case "unauthorized":
      return "Unauthorized";
    case "offline":
      return "Offline";
    default:
      return device.state;
  }
}

function DeviceRow({ device, open, onOpen }: { device: Device; open: boolean; onOpen: () => void }) {
  const ready = isReady(device);
  return (
    <li>
      <button type="button" className="device" aria-current={open} onClick={onOpen}>
        <span className="name">{displayName(device)}</span>
        <span className="chip label">
          <span className={`dot ${ready ? "ready" : "warn"}`} />
          {stateLabel(device)}
        </span>
        <span className="serial code">{device.serial}</span>
      </button>
    </li>
  );
}

function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="empty">
      <img src={mark} alt="" />
      <h2 className="heading">{title}</h2>
      {children}
    </div>
  );
}

/** The current time, refreshed every 15 seconds, for presence badges. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Agents that acted on a device recently, newest first, one entry per agent. */
function presenceOn(serial: string, activity: readonly ActivityEntry[], now: number): ActivityEntry[] {
  const seen = new Set<string>();
  const present: ActivityEntry[] = [];
  for (const entry of activity) {
    if (entry.serial !== serial || seen.has(entry.agentName)) continue;
    if (now - Date.parse(entry.time) > PRESENCE_MS) continue;
    seen.add(entry.agentName);
    present.push(entry);
  }
  return present;
}

function Tile({
  serial,
  device,
  present,
  onClose,
}: {
  serial: string;
  device: Device | undefined;
  present: readonly ActivityEntry[];
  onClose: () => void;
}) {
  const name = device === undefined ? serial : displayName(device);
  return (
    <section className="tile" aria-label={name}>
      <header className="tile-head">
        <h2 className="tile-title">{name}</h2>
        <span className="code muted tile-serial">{serial}</span>
        <span className="presence">
          {present.map((entry) => (
            <span key={entry.agentName} className="presence-badge small" title={`${entry.agentName}: ${entry.summary}`}>
              <span className="swatch" style={{ background: `var(--agent-${entry.slot})` }} />
              {entry.agentName}
            </span>
          ))}
        </span>
        <button type="button" className="link-button" onClick={onClose} aria-label={`Close the screen of ${name}`}>
          Close
        </button>
      </header>
      <div className="tile-body">
        {device === undefined ? (
          <EmptyState title="Device disconnected">
            <p className="body">Ghosthands no longer sees this device. Reconnect it, or close this screen.</p>
          </EmptyState>
        ) : isReady(device) ? (
          <ScreenView serial={serial} name={name} />
        ) : (
          <EmptyState title={device.state === "unauthorized" ? "Allow USB debugging" : "Device not ready"}>
            <p className="body">
              {device.state === "unauthorized"
                ? "Unlock the phone and accept the USB debugging prompt for this computer."
                : `adb reports this device as ${device.state}. Reconnect it and try again.`}
            </p>
          </EmptyState>
        )}
      </div>
    </section>
  );
}

function ActivityList({ activity }: { activity: readonly ActivityEntry[] }) {
  if (activity.length === 0) {
    return <p className="small muted">Nothing yet. Agent actions show up here.</p>;
  }
  return (
    <ol className="activity">
      {activity.slice(0, 30).map((entry, i) => (
        <li key={`${entry.time}-${i}`} className={entry.ok ? "small" : "small failed"}>
          <span className="swatch" style={{ background: `var(--agent-${entry.slot})` }} />
          <span>
            <span className="code">{entry.agentName}</span> {entry.summary}
            {entry.ok ? "" : " (refused or failed)"}
            <span className="muted">
              {" "}
              · {entry.deviceName} · {new Date(entry.time).toLocaleTimeString()}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

export function App() {
  const result = useDevices();
  const devices = result?.ok === true ? result.devices : [];
  // Screens open only when the user clicks a device or an agent with permission needs one.
  const [openSerials, setOpenSerials] = useState<readonly string[]>([]);
  const openScreen = useCallback((serial: string) => {
    setOpenSerials((list) => (list.includes(serial) ? list : [...list, serial]));
  }, []);
  const closeScreen = (serial: string) => setOpenSerials((list) => list.filter((s) => s !== serial));
  const agents = useAgents(openScreen);
  const paused = agents.state?.paused === true;
  const [configureClients, setConfigureClients] = useState<Awaited<ReturnType<typeof window.ghosthands.listClients>>>();
  const now = useNow();

  const openConfigureAgents = (): void => {
    void window.ghosthands.listClients().then((list) => setConfigureClients(list));
  };

  const columns = openSerials.length <= 3 ? Math.max(1, openSerials.length) : Math.ceil(Math.sqrt(openSerials.length));
  const rows = Math.max(1, Math.ceil(openSerials.length / columns));
  const prompt = agents.prompts[0];

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src={mark} alt="" />
          <span>Ghosthands</span>
        </div>
        <div className="panel-section">
          <div className="section-head">
            <span className="label">Devices</span>
            <span className="small">{devices.length}</span>
          </div>
          {result?.ok === false ? (
            <p className="notice small">
              <strong>adb isn't working.</strong> {result.error}
            </p>
          ) : (
            <ul className="device-list">
              {devices.map((device) => (
                <DeviceRow
                  key={device.serial}
                  device={device}
                  open={openSerials.includes(device.serial)}
                  onOpen={() => openScreen(device.serial)}
                />
              ))}
            </ul>
          )}
        </div>
        <AgentsPanel state={agents.state} onConfigureAgents={openConfigureAgents} />
        <div className="panel-section activity-section">
          <div className="section-head">
            <span className="label">Activity</span>
          </div>
          <ActivityList activity={agents.activity} />
        </div>
      </aside>
      <main className="main">
        <header className="main-head">
          <h1 className="heading">Screens</h1>
          <span className="muted small">{openSerials.length === 0 ? "none open" : `${openSerials.length} open`}</span>
          <button
            type="button"
            className={paused ? "button pause active" : "button pause"}
            aria-pressed={paused}
            onClick={() => void window.ghosthands.setPaused(!paused)}
          >
            {paused ? "Resume agents" : "Pause agents"} <span className="code muted">Ctrl+Alt+P</span>
          </button>
        </header>
        {paused && (
          <p className="paused-banner body" role="status">
            All agents are paused. Their tool calls are refused until you resume.
          </p>
        )}
        <div className="main-body">
          {result === undefined ? (
            <p className="muted">Looking for devices.</p>
          ) : openSerials.length === 0 ? (
            devices.length > 0 ? (
              <EmptyState title="Pick a device">
                <p className="body">
                  Choose a device on the left to see its screen. When an agent you allowed starts working on a device,
                  its screen opens here by itself.
                </p>
              </EmptyState>
            ) : (
              <EmptyState title="No phone connected">
                <p className="body">
                  Plug in an Android phone with USB debugging on, or start an emulator. Ghosthands lists it here as soon
                  as adb sees it.
                </p>
              </EmptyState>
            )
          ) : (
            <div
              className="tiles"
              style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
            >
              {openSerials.map((serial) => (
                <Tile
                  key={serial}
                  serial={serial}
                  device={devices.find((d) => d.serial === serial)}
                  present={presenceOn(serial, agents.activity, now)}
                  onClose={() => closeScreen(serial)}
                />
              ))}
            </div>
          )}
        </div>
      </main>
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
