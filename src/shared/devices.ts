/** Device kinds Ghosthands can drive. Android is the built-in adb + scrcpy path. */
export type DeviceKind = "android" | "switch";

/** One entry in a device's file list. */
export interface DeviceFileEntry {
  readonly name: string;
  readonly path: string;
  readonly kind: "file" | "directory";
  readonly size?: number;
  /** Modification time from Android's listing, as YYYY-MM-DD HH:MM when known. */
  readonly modified?: string;
}

/** One decoded or raw frame from a device video source. */
export interface DeviceVideoFrame {
  readonly kind: "video" | "audio";
  readonly data: Uint8Array;
  readonly timestampMs?: number;
}

/** A device video source, such as scrcpy or SysDVR. */
export interface DeviceVideoSource {
  readonly kind: string;
  readonly running: boolean;
  start(onFrame?: (frame: DeviceVideoFrame) => void): Promise<void>;
  stop(): void;
}

/** A device input sink, such as scrcpy control or sys-botbase. */
export interface DeviceInputSink {
  tap(x: number, y: number): Promise<void>;
  pressButton?(button: string): Promise<void>;
  releaseButton?(button: string): Promise<void>;
  setStick?(stick: "left" | "right", x: number, y: number): Promise<void>;
  touch?(x: number, y: number): Promise<void>;
}

/** Optional file access for a device, such as an FTP client against ftpd. */
export interface DeviceFiles {
  list(path: string): Promise<DeviceFileEntry[]>;
  download(remotePath: string, onChunk: (chunk: Uint8Array) => void | Promise<void>): Promise<number>;
  upload(remotePath: string, data: Uint8Array): Promise<void>;
}

/** One doctor check: a plain-language answer with an optional fix the user can approve. */
export type DoctorStatus = "ok" | "warn" | "fail";

export interface DoctorCheck {
  readonly id: string;
  readonly title: string;
  readonly status: DoctorStatus;
  readonly explanation: string;
  /** Fix id passed to doctor_fix. Fixes that write files or settings ask the user first. */
  readonly fixActionId?: string;
}

export interface DoctorTarget {
  readonly kind: DeviceKind;
  /** Android serial, or a Switch IPv4 address. */
  readonly id: string;
}

export interface DoctorFixOutcome {
  readonly ok: boolean;
  readonly message: string;
  readonly checks?: readonly DoctorCheck[];
}

/** The doctor every device driver can expose: list checks, run one, apply one fix. */
export interface DeviceDoctor {
  readonly kind: DeviceKind;
  checks(target: DoctorTarget): Promise<readonly DoctorCheck[]>;
  runCheck(target: DoctorTarget, checkId: string): Promise<DoctorCheck>;
  applyFix(target: DoctorTarget, fixActionId: string): Promise<DoctorFixOutcome>;
}

/** The common shape every device driver provides. Android will implement this later. */
export interface DeviceDriver {
  readonly kind: DeviceKind;
  readonly id: string;
  readonly video: DeviceVideoSource;
  readonly input: DeviceInputSink;
  readonly files?: DeviceFiles;
  readonly doctor?: DeviceDoctor;
}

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
