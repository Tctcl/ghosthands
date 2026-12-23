import { SWITCH_ENABLED } from "../../../shared/features.js";

/** Every setup step, in order. The switch step only shows when Switch support is on (see SETUP_FLOW_STEPS). */
export const ALL_SETUP_FLOW_STEPS = ["welcome", "adb", "phone", "switch", "media", "agents"] as const;

export type SetupFlowStepId = (typeof ALL_SETUP_FLOW_STEPS)[number];

/** The steps shown in this build. Switch is gated out until its release. Audio and video and Agents are optional. */
export const SETUP_FLOW_STEPS: readonly SetupFlowStepId[] = ALL_SETUP_FLOW_STEPS.filter(
  (step) => SWITCH_ENABLED || step !== "switch",
);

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
    title: "Welcome",
    subtitle: "First run setup takes about two minutes.",
    optional: false,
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
    label: "Phone",
    title: "Set up your Android phone",
    subtitle: "Turn on USB debugging, then connect the phone to this PC.",
    optional: false,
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
