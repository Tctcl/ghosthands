import { useState, type ReactNode } from "react";
import { connectionKind, displayName, isReady, type Device } from "../../shared/devices.js";
import mark from "./assets/mark.svg";
import { ScreenView } from "./ScreenView";
import { useDevices } from "./useDevices";

const CONNECTION_LABEL = { usb: "USB", wifi: "Wi-Fi", emulator: "Emulator" } as const;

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

function DeviceRow({ device, selected, onSelect }: { device: Device; selected: boolean; onSelect: () => void }) {
  const ready = isReady(device);
  return (
    <li>
      <button type="button" className="device" aria-current={selected} onClick={onSelect}>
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

export function App() {
  const result = useDevices();
  const [selectedSerial, setSelectedSerial] = useState<string>();
  const devices = result?.ok === true ? result.devices : [];
  // Nothing is selected until the user picks a device: a screen never starts on its own.
  const selected = devices.find((d) => d.serial === selectedSerial);

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src={mark} alt="" />
          <span>Ghosthands</span>
        </div>
        <div>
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
                  selected={device.serial === selected?.serial}
                  onSelect={() => setSelectedSerial(device.serial)}
                />
              ))}
            </ul>
          )}
        </div>
      </aside>
      <main className="main">
        <header className="main-head">
          <h1 className="heading">{selected === undefined ? "Devices" : displayName(selected)}</h1>
          {selected !== undefined && <span className="code muted">{selected.serial}</span>}
        </header>
        <div className="main-body">
          {result === undefined ? (
            <p className="muted">Looking for devices.</p>
          ) : selected === undefined && devices.length > 0 ? (
            <EmptyState title="Pick a device">
              <p className="body">Choose a device on the left to see its screen and use it from here.</p>
            </EmptyState>
          ) : selected === undefined ? (
            <EmptyState title="No phone connected">
              <p className="body">
                Plug in an Android phone with USB debugging on, or start an emulator. Ghosthands lists it here as soon
                as adb sees it.
              </p>
            </EmptyState>
          ) : isReady(selected) ? (
            <ScreenView key={selected.serial} serial={selected.serial} name={displayName(selected)} />
          ) : (
            <EmptyState title={selected.state === "unauthorized" ? "Allow USB debugging" : "Device not ready"}>
              <p className="body">
                {selected.state === "unauthorized"
                  ? "Unlock the phone and accept the USB debugging prompt for this computer."
                  : `adb reports this device as ${selected.state}. Reconnect it and try again.`}
              </p>
            </EmptyState>
          )}
        </div>
      </main>
    </div>
  );
}
