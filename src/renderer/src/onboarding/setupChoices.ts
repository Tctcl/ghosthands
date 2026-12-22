import type { SetupChoice } from "../../../shared/onboarding.js";
import type { Mode } from "../modes";

export interface SetupChoiceOption {
  readonly id: SetupChoice;
  readonly label: string;
  readonly body: string;
  readonly mode: Mode;
  readonly modes: readonly Mode[];
}

export const SETUP_CHOICE_OPTIONS: readonly SetupChoiceOption[] = [
  {
    id: "use",
    label: "Use the phone",
    body: "Mirror the screen and use mouse, keyboard and clipboard.",
    mode: "use",
    modes: ["use"],
  },
  {
    id: "agents",
    label: "Let an AI agent help",
    body: "Connect an MCP agent with permissions and visible cursors.",
    mode: "agents",
    modes: ["use", "agents"],
  },
  {
    id: "automate",
    label: "Automate",
    body: "Record macros and run them on one or more phones.",
    mode: "use",
    modes: ["use"],
  },
  {
    id: "games",
    label: "Play games",
    body: "Map keyboard, mouse or gamepad controls onto the screen.",
    mode: "games",
    modes: ["use", "games"],
  },
  {
    id: "camera",
    label: "Camera and mic",
    body: "Use the phone camera and microphone on the PC.",
    mode: "camera",
    modes: ["use", "camera"],
  },
  {
    id: "rescue",
    label: "Rescue a dead-screen phone",
    body: "Set up Wi-Fi debugging and copy files without the screen.",
    mode: "rescue",
    modes: ["use", "rescue"],
  },
];

export function setupChoiceOption(choice: SetupChoice): SetupChoiceOption {
  const found = SETUP_CHOICE_OPTIONS.find((option) => option.id === choice);
  return found ?? (SETUP_CHOICE_OPTIONS[0] ?? {
    id: "use",
    label: "Use the phone",
    body: "Mirror the screen and use mouse, keyboard and clipboard.",
    mode: "use",
    modes: ["use"],
  });
}
