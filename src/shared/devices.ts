/** A device as adb reports it in `adb devices -l`. */
export interface Device {
  readonly serial: string;
  /** adb's state: "device" (ready), "unauthorized", "offline", "no permissions", ... */
  readonly state: string;
  readonly model?: string;
  readonly product?: string;
  readonly device?: string;
  readonly transportId?: string;
}

const PROPERTY_KEYS = new Map<string, "model" | "product" | "device" | "transportId">([
  ["model", "model"],
  ["product", "product"],
  ["device", "device"],
  ["transport_id", "transportId"],
]);

/** Parse the output of `adb devices -l`. */
export function parseDevices(output: string): Device[] {
  const devices: Device[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("*") || line.startsWith("List of devices")) {
      continue;
    }
    const match = /^(\S+)\s+(.*)$/.exec(line);
    if (match === null) {
      continue;
    }
    const serial = match[1] ?? "";
    const rest = match[2] ?? "";
    // "no permissions" is the only state with a space in it, and free text follows it.
    const state = rest.startsWith("no permissions") ? "no permissions" : (rest.split(/\s+/)[0] ?? "");
    const device: { -readonly [K in keyof Device]: Device[K] } = { serial, state };
    for (const token of rest.split(/\s+/)) {
      const property = /^([a-z_]+):(\S+)$/.exec(token);
      const key = property === null ? undefined : PROPERTY_KEYS.get(property[1] ?? "");
      const value = property?.[2];
      if (key !== undefined && value !== undefined) {
        device[key] = value;
      }
    }
    devices.push(device);
  }
  return devices;
}

/** A readable name for a device: its model with underscores as spaces, else its serial. */
export function displayName(device: Device): string {
  return device.model === undefined ? device.serial : device.model.replaceAll("_", " ");
}

/** True when adb can talk to the device. */
export function isReady(device: Device): boolean {
  return device.state === "device";
}

/** How a device is connected, from its serial: Wi-Fi serials are host:port, emulators "emulator-NNNN". */
export function connectionKind(device: Device): "usb" | "wifi" | "emulator" {
  if (device.serial.startsWith("emulator-")) {
    return "emulator";
  }
  return /:\d+$/.test(device.serial) || device.serial.includes("._adb-tls-connect._tcp") ? "wifi" : "usb";
}
