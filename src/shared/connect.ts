/** Phone brands the Connect wizard knows, with setup steps and Windows driver links. */
export type ConnectBrand =
  | "google"
  | "samsung"
  | "xiaomi"
  | "oneplus"
  | "motorola"
  | "sony"
  | "huawei"
  | "nothing"
  | "generic";

export interface BrandGuide {
  readonly id: ConnectBrand;
  readonly label: string;
  readonly vendorIds: readonly string[];
  /** Steps to turn on Developer options and USB debugging, in order. */
  readonly steps: readonly string[];
  readonly driverLabel: string;
  readonly driverUrl: string;
}

const OEM_DRIVER_LIST = "https://developer.android.com/studio/run/oem-usb";

/** Brand guides in the order the wizard shows them. */
export const BRAND_GUIDES: readonly BrandGuide[] = [
  {
    id: "google",
    label: "Pixel",
    vendorIds: ["18d1"],
    steps: [
      "Open Settings, then About phone.",
      "Tap Build number seven times and enter your PIN if asked.",
      "Open System, then Developer options.",
      "Turn on USB debugging, then plug the phone in.",
    ],
    driverLabel: "Google USB Driver",
    driverUrl: "https://developer.android.com/studio/run/win-usb",
  },
  {
    id: "samsung",
    label: "Samsung",
    vendorIds: ["04e8"],
    steps: [
      "Open Settings, then About phone, then Software information.",
      "Tap Build number seven times and enter your PIN if asked.",
      "Go back to Settings, then Developer options.",
      "Turn on USB debugging, then plug the phone in.",
    ],
    driverLabel: "Samsung USB driver",
    driverUrl: "https://developer.samsung.com/android-usb-driver",
  },
  {
    id: "xiaomi",
    label: "Xiaomi / HyperOS",
    vendorIds: ["2717"],
    steps: [
      "Open Settings, then About phone.",
      "Tap OS version seven times. On older MIUI, tap MIUI version.",
      "Open Additional settings, then Developer options.",
      "Turn on USB debugging and Install via USB, then plug the phone in.",
    ],
    driverLabel: "Android OEM USB drivers",
    driverUrl: OEM_DRIVER_LIST,
  },
  {
    id: "oneplus",
    label: "OnePlus / Oppo",
    vendorIds: ["2a70", "22d9"],
    steps: [
      "Open Settings, then About device, then Version.",
      "Tap Build number seven times and enter your PIN if asked.",
      "Open System settings or Additional settings, then Developer options.",
      "Turn on USB debugging, then plug the phone in.",
    ],
    driverLabel: "Android OEM USB drivers",
    driverUrl: OEM_DRIVER_LIST,
  },
  {
    id: "motorola",
    label: "Motorola",
    vendorIds: ["22b8"],
    steps: [
      "Open Settings, then About phone.",
      "Tap Build number seven times and enter your PIN if asked.",
      "Open Developer options.",
      "Turn on USB debugging, then plug the phone in.",
    ],
    driverLabel: "Motorola Device Manager",
    driverUrl: "https://support.motorola.com/us/en/softwaretools/motoroladevice-manager",
  },
  {
    id: "sony",
    label: "Sony",
    vendorIds: ["0fce"],
    steps: [
      "Open Settings, then About phone.",
      "Tap Build number seven times and enter your PIN if asked.",
      "Open System, then Developer options.",
      "Turn on USB debugging, then plug the phone in.",
    ],
    driverLabel: "Sony Xperia drivers",
    driverUrl: "https://developer.sony.com/develop/drivers/",
  },
  {
    id: "huawei",
    label: "Huawei",
    vendorIds: ["12d1"],
    steps: [
      "Open Settings, then About phone.",
      "Tap Build number seven times and enter your PIN if asked.",
      "Open System and updates, then Developer options.",
      "Turn on USB debugging, then plug the phone in.",
    ],
    driverLabel: "Huawei HiSuite",
    driverUrl: "https://consumer.huawei.com/en/support/hisuite/",
  },
  {
    id: "nothing",
    label: "Nothing",
    vendorIds: ["2e04"],
    steps: [
      "Open Settings, then About phone.",
      "Tap Build number seven times and enter your PIN if asked.",
      "Open System, then Developer options.",
      "Turn on USB debugging, then plug the phone in.",
    ],
    driverLabel: "Android OEM USB drivers",
    driverUrl: OEM_DRIVER_LIST,
  },
  {
    id: "generic",
    label: "Generic Android",
    vendorIds: ["0bb4", "1004", "0e8d", "2d95", "0b05", "19d2"],
    steps: [
      "Open Settings, then About phone.",
      "Tap Build number seven times and enter your PIN if asked.",
      "Find Developer options, usually under System or Additional settings.",
      "Turn on USB debugging, then plug the phone in.",
    ],
    driverLabel: "Android OEM USB drivers",
    driverUrl: OEM_DRIVER_LIST,
  },
];

const GUIDE_BY_ID = new Map<ConnectBrand, BrandGuide>(BRAND_GUIDES.map((guide) => [guide.id, guide]));
const BRAND_BY_VENDOR = new Map<string, ConnectBrand>();
for (const guide of BRAND_GUIDES) {
  for (const vendorId of guide.vendorIds) BRAND_BY_VENDOR.set(vendorId.toLowerCase(), guide.id);
}

/** True when a USB vendor id belongs to a known Android phone maker. */
export function isKnownAndroidVendor(vendorId: string): boolean {
  return BRAND_BY_VENDOR.has(vendorId.toLowerCase());
}

/** Maps a USB vendor id such as 18d1 to a brand. Unknown vendors fall back to generic. */
export function brandForVendorId(vendorId: string): ConnectBrand {
  return BRAND_BY_VENDOR.get(vendorId.toLowerCase()) ?? "generic";
}

/** The guide for a brand id, with the generic guide as a fallback. */
export function brandGuide(brand: ConnectBrand): BrandGuide {
  return GUIDE_BY_ID.get(brand) ?? (BRAND_GUIDES[BRAND_GUIDES.length - 1] ?? BRAND_GUIDES[0] ?? {
    id: "generic",
    label: "Generic Android",
    vendorIds: [],
    steps: [],
    driverLabel: "Android OEM USB drivers",
    driverUrl: OEM_DRIVER_LIST,
  });
}

/** A phone-like USB device found before adb sees it. */
export interface UsbDeviceInfo {
  readonly vendorId: string;
  readonly productId?: string;
  readonly name?: string;
  readonly brand: ConnectBrand;
}

export type UsbDetectResult =
  | { readonly ok: true; readonly devices: readonly UsbDeviceInfo[]; readonly raw: string }
  | { readonly ok: false; readonly error: string; readonly raw?: string };

/** One service from `adb mdns services`. */
export interface MdnsService {
  readonly name: string;
  /** Service type without a trailing dot, such as _adb-tls-pairing._tcp. */
  readonly type: string;
  readonly host: string;
  readonly port: number;
  /** host:port, ready for `adb pair` or `adb connect`. */
  readonly address: string;
}

export type MdnsServicesResult =
  | { readonly ok: true; readonly services: readonly MdnsService[]; readonly raw: string }
  | { readonly ok: false; readonly error: string; readonly raw: string };

/** adb information for the Advanced disclosure. */
export interface ConnectAdbInfo {
  readonly adbPath: string;
  readonly platform: string;
  readonly version?: string;
  readonly error?: string;
}

/** A QR wireless pairing request with the service name and password shown in the QR code. */
export interface QrPairInput {
  readonly name: string;
  readonly password: string;
}

export type QrPairResult =
  | { readonly status: "waiting"; readonly message: string; readonly raw?: string }
  | { readonly status: "paired"; readonly message: string; readonly serial: string; readonly raw?: string }
  | { readonly status: "error"; readonly error: string; readonly raw?: string };

export interface ManualConnectInput {
  readonly address: string;
}

export interface ConnectActionOutcome {
  readonly ok: boolean;
  readonly message?: string;
  readonly error?: string;
  readonly serial?: string;
  readonly raw?: string;
}

/** The Wi-Fi QR payload Android's pairing scanner expects. */
export function wifiQrPayload(name: string, password: string): string {
  return `WIFI:T:ADB;S:${name};P:${password};;`;
}

/** True when a value looks like a Wi-Fi QR service name or password (no QR delimiters). */
export function isSafeQrCredential(value: string): boolean {
  return value.length > 0 && value.length <= 64 && !/[;:"\\\s]/.test(value);
}
