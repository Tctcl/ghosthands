/** Browser and desktop control are early features the user turns on, and only from Settings. */

export type EarlyEnvSetting = "on" | "off" | undefined;

export interface EarlyControlStatus {
  readonly running: boolean;
  /** True when GHOSTHANDS_BROWSER or GHOSTHANDS_DESKTOP decides, not the saved setting. */
  readonly fixed: boolean;
  /** Why the switch is fixed, when it is. */
  readonly reason: string | undefined;
}

export interface EarlyControlsStatus {
  readonly desktopSupported: boolean;
  readonly browser: EarlyControlStatus;
  readonly desktop: EarlyControlStatus;
}

export type RestartAppResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

export type EarlyFeature = "browser" | "desktop";

export const EARLY_VARIABLES = {
  browser: "GHOSTHANDS_BROWSER",
  desktop: "GHOSTHANDS_DESKTOP",
} as const;

/** Only "1" and "0" decide. Other values leave the choice to the saved setting. */
export function earlyEnvSetting(value: string | undefined): EarlyEnvSetting {
  if (value === "1") return "on";
  if (value === "0") return "off";
  return undefined;
}

/** The effective switch, before the desktop support check in the caller. */
export function earlySettingEnabled(variable: EarlyEnvSetting, setting: boolean): boolean {
  if (variable === "off") return false;
  if (variable === "on") return true;
  return setting;
}

/** A sentence that says the switch is fixed and why. */
export function earlyVariableReason(variable: string, setting: EarlyEnvSetting): string | undefined {
  if (setting === undefined) return undefined;
  const value = setting === "on" ? "1" : "0";
  return `Fixed ${setting} by ${variable}=${value}. Unset it to use the switch.`;
}

/** Saved choices count after a restart. A fixed variable wins, so a restart cannot help. */
export function needsEarlyRestart(saved: boolean, status: EarlyControlStatus): boolean {
  return !status.fixed && saved !== status.running;
}

/** True while an early feature is on and running. A saved change needs a restart first. */
export function earlyFeatureOn(
  feature: EarlyFeature,
  saved: boolean,
  status: EarlyControlsStatus,
): boolean {
  if (feature === "desktop" && !status.desktopSupported) return false;
  const control = status[feature];
  const checked = control.fixed ? control.running : saved;
  return checked && control.running;
}
