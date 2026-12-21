import { connectionKind, displayName, isReady, type Device } from "../../shared/devices.js";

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

export function DeviceRow({ device, open, onOpen }: { device: Device; open: boolean; onOpen: () => void }) {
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
