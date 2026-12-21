import { connectionKind, displayName, isReady, type Device } from "../../shared/devices.js";
import type { ActivityEntry } from "../../shared/agents.js";
import type { DeviceHealth } from "../../shared/health.js";
import { Icon } from "./Icons";
import { performanceLine, type ScreenPerformance } from "./useScreenStats";

const CONNECTION_LABEL = { usb: "USB", wifi: "Wi-Fi", emulator: "Emulator" } as const;

export function stateLabel(device: Device): string {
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

export function connectionLabel(device: Device): string {
  if (isReady(device)) return CONNECTION_LABEL[connectionKind(device)];
  return stateLabel(device);
}

function temperatureText(value: number | undefined): string {
  if (value === undefined) return "—";
  return `${Number.isInteger(value) ? String(value) : value.toFixed(1)} °C`;
}

export function DeviceRow({
  device,
  selected,
  open,
  live = false,
  health,
  performance,
  present,
  onOpen,
}: {
  device: Device;
  selected: boolean;
  open: boolean;
  live?: boolean | undefined;
  health?: DeviceHealth | undefined;
  performance?: ScreenPerformance | undefined;
  present: readonly ActivityEntry[];
  onOpen: () => void;
}) {
  const ready = isReady(device);
  const battery = health?.battery.level;
  const temperature = health?.battery.temperatureCelsius;
  const agentSlots = [...new Set(present.map((entry) => entry.slot))].slice(0, 3);
  const title = `${displayName(device)} · ${connectionLabel(device)} · ${ready ? "ready" : device.state}`;
  return (
    <li>
      <button
        type="button"
        className="device-row"
        aria-pressed={selected}
        aria-current={open ? "true" : undefined}
        title={title}
        onClick={onOpen}
      >
        <span className="dev-icon">
          <Icon name="phone" size="sm" />
        </span>
        <span className="dev-copy">
          <span className="dev-name">
            <span className="name-text">{displayName(device)}</span>
            {live && <span className="live-dot" title="Live camera or audio" />}
            {agentSlots.length > 0 && (
              <span className="mini-dots" aria-label="Agents present">
                {agentSlots.map((slot) => (
                  <span key={slot} className="mini-dot" style={{ background: `var(--agent-${slot})` }} />
                ))}
              </span>
            )}
          </span>
          <span className="dev-sub">
            {connectionLabel(device)}
            {ready ? " · ready" : ""}
            {battery === undefined ? " · —%" : ` · ${battery}%`}
            {` · ${temperatureText(temperature)}`}
          </span>
          <span className="dev-perf">{performanceLine(performance)}</span>
        </span>
        <span className={`dot ${ready ? "ecto" : "warn"}`} aria-hidden="true" />
      </button>
    </li>
  );
}
