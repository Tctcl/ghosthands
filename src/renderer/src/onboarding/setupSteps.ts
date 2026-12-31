import { SWITCH_ENABLED } from "../../../shared/features.js";

/**
 * Every setup step, in order. The switch step only shows when Switch support is on, and the sharing step
 * only when usage sharing is available on this build (see setupFlowSteps).
 */
export const ALL_SETUP_FLOW_STEPS = ["welcome", "sharing", "adb", "phone", "switch", "media", "agents"] as const;

export type SetupFlowStepId = (typeof ALL_SETUP_FLOW_STEPS)[number];

export interface SetupFlowOptions {
  /** True when the sharing server is online (usageState().available). */
  readonly sharing: boolean;
  /** False when adb was found; the ADB step only appears when it is missing. */
  readonly adbMissing?: boolean;
}

/**
 * The steps shown for these options. Switch is gated out until its release, sharing is gated out
 * while no server is set up, and ADB only appears while adb is missing. Devices, audio and video,
 * Agents and sharing are optional.
 */
export function setupFlowSteps(options: SetupFlowOptions): readonly SetupFlowStepId[] {
  return ALL_SETUP_FLOW_STEPS.filter(
    (step) =>
      (step !== "switch" || SWITCH_ENABLED) &&
      (step !== "sharing" || options.sharing) &&
      (step !== "adb" || options.adbMissing !== false),
  );
}

/** The steps shown in this build without sharing. */
export const SETUP_FLOW_STEPS: readonly SetupFlowStepId[] = setupFlowSteps({ sharing: false });

export interface SetupFlowStepInfo {
  readonly id: SetupFlowStepId;
  readonly label: string;
  readonly title: string;
  readonly subtitle: string;
  readonly optional: boolean;
}

export const SETUP_FLOW_STEP_INFO: Readonly<Record<SetupFlowStepId, SetupFlowStepInfo>> = {
  welcome: {
    id: "welcome",
    label: "Welcome",
    title: "One canvas for all your devices",
    subtitle: "See every screen, send taps and keys, and let agents help only where you can watch.",
    optional: false,
  },
  sharing: {
    id: "sharing",
    label: "Sharing",
    title: "Help improve Ghosthands",
    subtitle: "Optional. Choose what Ghosthands sends its maker about how the app is used.",
    optional: true,
  },
  adb: {
    id: "adb",
    label: "ADB",
    title: "Check for adb",
    subtitle: "Ghosthands uses adb to connect to Android phones.",
    optional: false,
  },
  phone: {
    id: "phone",
    label: "Devices",
    title: "Set up your devices",
    subtitle: "Phones, browsers and this computer. Each is optional.",
    optional: true,
  },
  switch: {
    id: "switch",
    label: "Switch",
    title: "Set up your Nintendo Switch",
    subtitle: "Connect over Wi-Fi. Ghosthands checks what is already on the console.",
    optional: false,
  },
  media: {
    id: "media",
    label: "Audio and video",
    title: "Audio and video",
    subtitle: "Optional. Add virtual devices so other apps can use your phone.",
    optional: true,
  },
  agents: {
    id: "agents",
    label: "Agents",
    title: "Agents",
    subtitle: "Optional. Let agents work on your devices, with your permission each time.",
    optional: true,
  },
};

export function setupFlowStepInfo(step: SetupFlowStepId): SetupFlowStepInfo {
  return SETUP_FLOW_STEP_INFO[step];
}

export function isSetupFlowStepId(value: string): value is SetupFlowStepId {
  return ALL_SETUP_FLOW_STEPS.some((step) => step === value);
}
