import type { ActivityEntry } from "../../shared/agents.js";
import { displayName, isReady, type Device } from "../../shared/devices.js";
import { EmptyState } from "./EmptyState";
import { stateLabel } from "./DeviceRow";
import type { Mode } from "./modes";
import { ScreenView, type ScreenRecordControl } from "./ScreenView";

/**
 * One open device screen. The same component stays mounted across modes so switching modes
 * never stops a session or drops the canvas agents take screenshots from.
 */
export function DeviceScreen({
  serial,
  device,
  mode,
  visible,
  present,
  onClose,
  record,
}: {
  serial: string;
  device: Device | undefined;
  mode: Mode;
  visible: boolean;
  present: readonly ActivityEntry[];
  onClose: () => void;
  record?: ScreenRecordControl;
}) {
  const name = device === undefined ? serial : displayName(device);
  const isUse = mode === "use";
  return (
    <section className={isUse ? "tile use-screen" : "tile"} aria-label={name} hidden={!visible}>
      <header className={isUse ? "tile-head use-strip" : "tile-head"}>
        <h2 className="tile-title">{name}</h2>
        {isUse && device !== undefined && (
          <span className="chip label">
            <span className={`dot ${isReady(device) ? "ready" : "warn"}`} />
            {stateLabel(device)}
          </span>
        )}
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
          <ScreenView serial={serial} name={name} {...(record === undefined ? {} : { record })} />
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
