import type { DeviceListResult } from "../../shared/api.js";
import type { ActivityEntry } from "../../shared/agents.js";
import type { CameraModeState } from "../../shared/camera.js";
import type { Device } from "../../shared/devices.js";
import { displayName, connectionKind } from "../../shared/devices.js";
import type { DeviceHealth } from "../../shared/health.js";
import type { Room } from "../../shared/rooms.js";
import { MAIN_DISPLAY } from "../../shared/screen.js";
import { FIRST_RUN_TEXT } from "./disclosure";
import { DeviceRow, connectionLabel } from "./DeviceRow";
import { Icon } from "./Icons";
import { presenceOn } from "./presence";
import { formatBitrate, type ScreenPerformance } from "./useScreenStats";

function temperatureText(value: number | undefined): string {
  if (value === undefined) return "—";
  return `${Number.isInteger(value) ? String(value) : value.toFixed(1)}`;
}

export function Sidebar({
  result,
  devices,
  openScreens,
  rooms,
  selectedSerial,
  health,
  stats,
  activity,
  now,
  camera,
  collapsed,
  onOpen,
  onToggleCollapse,
  onOpenDevicesSettings,
}: {
  result: DeviceListResult | undefined;
  devices: readonly Device[];
  openScreens: readonly { readonly serial: string; readonly display: string }[];
  rooms: readonly Room[];
  selectedSerial: string | undefined;
  health: readonly DeviceHealth[];
  stats: Readonly<Record<string, ScreenPerformance>>;
  activity: readonly ActivityEntry[];
  now: number;
  camera: CameraModeState | undefined;
  collapsed: boolean;
  onOpen: (serial: string, display?: string, room?: Room) => void;
  onToggleCollapse: () => void;
  onOpenDevicesSettings: () => void;
}) {
  const hasOpen = (serial: string, display: string) =>
    openScreens.some((screen) => screen.serial === serial && screen.display === display);
  const selectedDevice = devices.find((device) => device.serial === selectedSerial) ?? devices[0];
  const selectedHealth = health.find((item) => item.serial === selectedDevice?.serial);
  const selectedStats = selectedDevice === undefined ? undefined : stats[selectedDevice.serial];

  if (collapsed) {
    return (
      <aside className="shell-sidebar" aria-label="Devices">
        <div className="side-rail">
          <button
            type="button"
            className="icon-btn outline"
            aria-label="Expand sidebar"
            aria-expanded="false"
            title="Expand sidebar (Ctrl+B)"
            onClick={onToggleCollapse}
          >
            <Icon name="collapse" className="flip" />
          </button>
          <div className="rail-devices" role="group" aria-label="Devices">
            {devices.map((device) => {
              const ready = device.state === "device";
              const present = presenceOn(device.serial, activity, now);
              const slot = present[0]?.slot;
              return (
                <button
                  key={device.serial}
                  type="button"
                  className="rail-btn"
                  aria-pressed={device.serial === selectedDevice?.serial}
                  aria-label={`${displayName(device)}, ${connectionLabel(device)}${ready ? ", ready" : ""}`}
                  title={`${displayName(device)} · ${connectionLabel(device)} · ${connectionKind(device)}`}
                  onClick={() => onOpen(device.serial)}
                >
                  <Icon name="phone" size="sm" />
                  {slot !== undefined && (
                    <span className="rail-agents" style={{ background: `var(--agent-${slot})` }} />
                  )}
                  <span className={`rail-state ${ready ? "" : "warn"}`} />
                </button>
              );
            })}
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside className="shell-sidebar" aria-label="Devices and live stats">
      <div className="side-full">
        <div className="side-head">
          <div className="side-head-title">
            <span className="label">Devices</span>
            <span className="count">{devices.length}</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Collapse sidebar"
            aria-expanded="true"
            title="Collapse sidebar (Ctrl+B)"
            onClick={onToggleCollapse}
          >
            <Icon name="collapse" />
          </button>
        </div>

        {result?.ok === false ? (
          <div className="side-adb-note">
            <p className="small">adb isn't working.</p>
            <button type="button" className="btn sm" onClick={onOpenDevicesSettings}>
              Fix in Phone, video and audio
            </button>
          </div>
        ) : devices.length === 0 ? (
          <p className="side-empty small muted">No devices yet. Plug in a phone with USB debugging on.</p>
        ) : (
          <div className="devices" role="group" aria-label="Devices">
            <ul className="device-list">
              {devices.map((device) => (
                <DeviceRow
                  key={device.serial}
                  device={device}
                  selected={device.serial === selectedDevice?.serial}
                  open={hasOpen(device.serial, MAIN_DISPLAY)}
                  live={camera?.running === true && camera.serial === device.serial}
                  health={health.find((item) => item.serial === device.serial)}
                  performance={stats[device.serial]}
                  present={presenceOn(device.serial, activity, now)}
                  onOpen={() => onOpen(device.serial)}
                />
              ))}
            </ul>
          </div>
        )}

        {rooms.length > 0 && (
          <div className="side-rooms">
            <div className="section-label">
              <span>Rooms</span>
              <span className="label-extra">{rooms.length}</span>
            </div>
            <ul className="room-list">
              {rooms.map((room) => {
                const display = room.fallback ? MAIN_DISPLAY : room.display;
                const current = hasOpen(room.serial, display);
                return (
                  <li key={room.id}>
                    <button
                      type="button"
                      className="room-row"
                      aria-current={current}
                      onClick={() => onOpen(room.serial, display, room.fallback ? undefined : room)}
                    >
                      <span className="name">{room.id}</span>
                      <span className="chip">
                        <span className={`dot ${room.fallback ? "warn" : "ready"}`} />
                        {room.fallback ? "Main screen" : "Virtual"}
                      </span>
                      <span className="serial code">{room.app}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="side-stats">
          <div className="section-label">
            <span>Live stats</span>
            <span className="label-extra">
              <span className="pulse-dot" />
              now
            </span>
          </div>
          {selectedDevice === undefined ? (
            <p className="small muted">Stats show when a device is selected.</p>
          ) : (
            <>
              <div className="stats-grid" aria-live="off">
                <div className="stat">
                  <div className="stat-label">FPS</div>
                  <div className="stat-value">{selectedStats?.fps === undefined ? "—" : selectedStats.fps}</div>
                </div>
                <div className="stat">
                  <div className="stat-label">Latency</div>
                  <div className="stat-value">
                    {selectedStats?.latencyMs === undefined ? "—" : selectedStats.latencyMs}
                    <small>ms</small>
                  </div>
                </div>
                <div className="stat">
                  <div className="stat-label">Bitrate</div>
                  <div className="stat-value stat-value-sm">{formatBitrate(selectedStats?.bitrateKbps)}</div>
                </div>
                <div className="stat">
                  <div className="stat-label">Battery</div>
                  <div className="stat-value">
                    {selectedHealth?.battery.level === undefined ? "—" : selectedHealth.battery.level}
                    <small>%</small>
                  </div>
                </div>
                <div className="stat">
                  <div className="stat-label">Temp</div>
                  <div className="stat-value">
                    {temperatureText(selectedHealth?.battery.temperatureCelsius)}
                    <small>°C</small>
                  </div>
                </div>
              </div>
              <p className="side-note">
                <span className="pulse-dot" />
                <span>
                  Live stats for <strong>{displayName(selectedDevice)}</strong>. {FIRST_RUN_TEXT}
                </span>
              </p>
            </>
          )}
        </div>
      </div>
    </aside>
  );
}
