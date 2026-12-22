import { useCallback, useState } from "react";
import type { ActivityEntry } from "../../shared/agents.js";
import { displayName, isReady, type Device } from "../../shared/devices.js";
import { isHighTemperature, isLowBattery, type DeviceHealth } from "../../shared/health.js";
import type { Room } from "../../shared/rooms.js";
import { MAIN_DISPLAY } from "../../shared/screen.js";
import { EmptyState } from "./EmptyState";
import { stateLabel } from "./DeviceRow";
import type { ScreenGameProps } from "./GameOverlay";
import type { Mode } from "./modes";
import { ScreenView, type ScreenBroadcastControl, type ScreenStatus } from "./ScreenView";
import type { ScreenRecordControl } from "./ScreenView";

function temperatureText(value: number): string {
  return `${Number.isInteger(value) ? String(value) : value.toFixed(1)} °C`;
}

function roomLabel(room: Room): string {
  const match = /^room-(.+)$/.exec(room.id);
  return match?.[1] === undefined ? room.id : `Room ${match[1]}`;
}

function tileStatus(
  device: Device | undefined,
  status: ScreenStatus,
  everRan: boolean,
  paused: boolean,
): { readonly label: string; readonly dot: "ready" | "warn" | "muted" } {
  if (device === undefined) return { label: "Offline", dot: "warn" };
  if (!isReady(device)) {
    return { label: device.state === "offline" ? "Offline" : stateLabel(device), dot: "warn" };
  }
  if (paused) return { label: "Paused", dot: "warn" };
  switch (status.state) {
    case "running":
      return { label: "Running", dot: "ready" };
    case "starting":
      return { label: everRan ? "Reconnecting" : "Connecting", dot: "warn" };
    case "error":
      return { label: "Error", dot: "warn" };
    case "stopped":
      return { label: "Stopped", dot: "muted" };
  }
}

/**
 * One open screen: a phone's main screen or a room. The same component stays mounted across
 * modes and grid focus so switching never stops a session or drops a canvas agent screenshots come from.
 */
export function DeviceScreen({
  serial,
  display = MAIN_DISPLAY,
  room,
  device,
  mode,
  visible,
  compact = false,
  focused = false,
  paused = false,
  selectable = false,
  selected = false,
  present,
  health,
  broadcast,
  onClose,
  onFocus,
  onToggleSelect,
  record,
  live,
  game,
  rotated = false,
  onUserInput,
}: {
  serial: string;
  display?: string;
  room?: Room;
  device: Device | undefined;
  mode: Mode;
  visible: boolean;
  rotated?: boolean;
  compact?: boolean;
  focused?: boolean;
  paused?: boolean;
  selectable?: boolean;
  selected?: boolean;
  present: readonly ActivityEntry[];
  health?: DeviceHealth;
  broadcast?: ScreenBroadcastControl;
  onClose: () => void;
  onFocus?: () => void;
  onToggleSelect?: () => void;
  record?: ScreenRecordControl;
  live?:
    | { readonly mic: boolean; readonly audioOnly?: boolean; readonly startedBy?: string | undefined }
    | undefined;
  game?: ScreenGameProps;
  onUserInput?: () => void;
}) {
  const [screenStatus, setScreenStatus] = useState<ScreenStatus>({ state: "starting" });
  const [everRan, setEverRan] = useState(false);
  const handleStatus = useCallback((status: ScreenStatus) => {
    setScreenStatus(status);
    if (status.state === "running") setEverRan(true);
  }, []);
  const name = device === undefined ? serial : displayName(device);
  const title = room === undefined ? name : `${roomLabel(room)} · ${name}`;
  const status = tileStatus(device, screenStatus, everRan, paused);
  const isUse = mode === "use" || mode === "games";
  const broadcasting = broadcast?.active === true;
  const sectionClass = [
    "tile",
    isUse ? "use-screen" : "",
    compact ? "compact" : "",
    focused ? "focused" : "",
    selected ? "selected" : "",
    broadcasting && selected ? "broadcast-target" : "",
  ]
    .filter((part) => part !== "")
    .join(" ");
  const focusOverlay = compact && !focused && onFocus !== undefined && !broadcasting;
  return (
    <section
      className={sectionClass}
      aria-label={title}
      hidden={!visible}
      onClick={() => {
        if (compact && !focused && !broadcasting) onFocus?.();
      }}
    >
      <header className={isUse ? "tile-head use-strip" : "tile-head"}>
        <h2 className="tile-title">{title}</h2>
        <span className="chip tile-status">
          <span className={`dot ${status.dot}`} />
          {status.label}
        </span>
        {health !== undefined && health.battery.level !== undefined && (
          <span className={`chip tile-battery${isLowBattery(health) ? " tile-warning" : ""}`} title="Battery level">
            <span className={`dot ${isLowBattery(health) ? "warn" : "ready"}`} />
            {health.battery.level}%
          </span>
        )}
        {health !== undefined && health.battery.temperatureCelsius !== undefined && (
          <span className={`chip tile-temp${isHighTemperature(health) ? " tile-warning" : ""}`} title="Battery temperature">
            {temperatureText(health.battery.temperatureCelsius)}
          </span>
        )}
        <span className="code muted tile-serial" title={serial}>
          {room === undefined ? serial : `${room.app} · ${serial}`}
        </span>
        <span className="presence">
          {live !== undefined && (
            <span
              className="presence-badge live-badge"
              title={
                live.audioOnly === true
                  ? live.mic
                    ? "Phone microphone in use"
                    : "Phone audio in use"
                  : live.mic
                    ? "Camera and microphone in use"
                    : "Camera in use"
              }
            >
              <span className="dot live" />
              {live.audioOnly === true
                ? live.mic
                  ? "Microphone"
                  : "Phone audio"
                : live.mic
                  ? "Camera and mic"
                  : "Camera"}
              {live.startedBy === undefined ? "" : ` by ${live.startedBy}`}
            </span>
          )}
          {present.map((entry) => (
            <span key={entry.agentName} className="presence-badge small" title={`${entry.agentName}: ${entry.summary}`}>
              <span className="swatch" style={{ background: `var(--agent-${entry.slot})` }} />
              {entry.agentName}
            </span>
          ))}
        </span>
        {selectable && (
          <label className="tile-select" onClick={(event) => event.stopPropagation()}>
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggleSelect?.()}
              aria-label={`Select ${title}`}
            />
          </label>
        )}
        <button
          type="button"
          className="link-button"
          onClick={(event) => {
            event.stopPropagation();
            onClose();
          }}
          aria-label={`${mode === "many" ? "Stop the screen of" : "Close the screen of"} ${title}`}
        >
          {mode === "many" ? "Stop" : "Close"}
        </button>
      </header>
      <div className="tile-body">
        {device === undefined ? (
          <EmptyState title="Device disconnected">
            <p className="body">Ghosthands no longer sees this device. Reconnect it, or close this screen.</p>
          </EmptyState>
        ) : isReady(device) ? (
          <div className={focusOverlay ? "tile-screen-wrap compact" : "tile-screen-wrap"}>
            <ScreenView
              serial={serial}
              display={display}
              name={title}
              onStatus={handleStatus}
              {...(record === undefined ? {} : { record })}
              {...(game === undefined ? {} : { game })}
              rotated={rotated}
              {...(broadcast === undefined ? {} : { broadcast })}
              {...(onUserInput === undefined ? {} : { onUserInput })}
            />
            {focusOverlay && onFocus !== undefined && (
              <button
                type="button"
                className="tile-focus"
                onClick={(event) => {
                  event.stopPropagation();
                  onFocus();
                }}
                aria-label={`Focus ${title} full size`}
              >
                <span className="small">Focus</span>
              </button>
            )}
          </div>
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
