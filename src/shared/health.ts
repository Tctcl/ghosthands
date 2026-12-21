/** Wakefulness reported in `dumpsys power`, as far as device health needs it. */
export type HealthWakefulness = "Awake" | "Asleep" | "Dozing";

/** How adb reaches the phone. */
export type HealthTransport = "usb" | "wifi" | "emulator";

export interface BatteryHealth {
  /** Charge level as a percentage from 0 to 100. */
  readonly level?: number;
  /** Battery temperature in degrees Celsius, from `dumpsys battery`'s tenths of a degree. */
  readonly temperatureCelsius?: number;
  /** True while charging or full. */
  readonly charging?: boolean;
}

export interface ScreenHealth {
  readonly wakefulness?: HealthWakefulness;
  readonly locked?: boolean;
}

/** A device's connection and condition, for the window and the script API. */
export interface DeviceHealth {
  readonly serial: string;
  /** adb's state: "device" (ready), "unauthorized", "offline", ... */
  readonly state: string;
  readonly connected: boolean;
  readonly transport: HealthTransport;
  readonly screen: ScreenHealth;
  readonly battery: BatteryHealth;
  /** The last error Ghosthands saw for this device, if any. */
  readonly lastError?: string;
}

/** Grid tiles warn when the battery is at or below this level. */
export const LOW_BATTERY_PERCENT = 20;
/** Grid tiles warn when the battery temperature is at or above this value in Celsius. */
export const HIGH_TEMPERATURE_CELSIUS = 40;

export function isLowBattery(health: Pick<DeviceHealth, "battery">): boolean {
  const level = health.battery.level;
  return level !== undefined && level <= LOW_BATTERY_PERCENT;
}

export function isHighTemperature(health: Pick<DeviceHealth, "battery">): boolean {
  const temperature = health.battery.temperatureCelsius;
  return temperature !== undefined && temperature >= HIGH_TEMPERATURE_CELSIUS;
}
