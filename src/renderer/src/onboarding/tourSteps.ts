import type { TourMode, TourStepId } from "../../../shared/onboarding.js";
import type { Mode } from "../modes";

export interface TourStep {
  readonly id: string;
  readonly target: string;
  readonly title: string;
  readonly body: string;
}

export interface GeneralTourStep extends TourStep {
  readonly id: TourStepId;
}

export const GENERAL_TOUR_STEPS: readonly GeneralTourStep[] = [
  {
    id: "top-bar",
    target: "top-bar",
    title: "Top bar",
    body: "The top bar holds the mode tabs, the device picker and the main window controls.",
  },
  {
    id: "mode-switcher",
    target: "mode-switcher",
    title: "Modes",
    body: "Modes change the stage and the right panel. Use is the phone screen; the other modes add agents, camera, games, rescue and many phones. The Modes button shows or hides tabs.",
  },
  {
    id: "control-switch",
    target: "control-switch",
    title: "Control",
    body: "Control sets who can act on the selected phone. Shared lets you and allowed agents act. You only holds agents until you release the phone.",
  },
  {
    id: "pause",
    target: "pause",
    title: "Pause",
    body: "Pause stops all agents, macros and scripts on every device at once. Your own input still works. Ctrl+Alt+P does the same.",
  },
  {
    id: "stage-controls",
    target: "stage-controls",
    title: "Stage controls",
    body: "Take over the phone, fit the screen, go fullscreen, pop out a window, rotate the view and show or hide the side panels.",
  },
  {
    id: "mode-panel",
    target: "mode-panel",
    title: "Mode panel",
    body: "The right panel changes with the mode. It holds the actions for the current mode, such as quick actions, agent permissions or game mappings.",
  },
  {
    id: "timeline",
    target: "timeline",
    title: "Activity",
    body: "Activity lists what you, agents and scripts did, newest first. Filters show one actor at a time.",
  },
  {
    id: "settings",
    target: "settings",
    title: "Settings",
    body: "Settings holds agents and MCP, devices and adb, appearance and this guide. Ctrl+, opens it.",
  },
];

export const MODE_TOUR_ORDER: readonly TourMode[] = ["agents", "camera", "games", "rescue", "many"];

export const MODE_TOURS: Readonly<Record<TourMode, readonly TourStep[]>> = {
  agents: [
    {
      id: "agents-permissions",
      target: "mode-panel",
      title: "Permissions and tokens",
      body: "Agents ask before they see or control a phone. Review waiting requests, saved permissions and tokens in this panel.",
    },
    {
      id: "agents-pause",
      target: "pause",
      title: "Pause all agents",
      body: "Pause stops every agent, macro and script at once, even with remembered permissions. Ctrl+Alt+P does the same.",
    },
    {
      id: "agents-cursors",
      target: "stage",
      title: "See every action",
      body: "Agent cursors draw on the phone screen while they work, and the activity timeline lists each step.",
    },
  ],
  camera: [
    {
      id: "camera-settings",
      target: "mode-panel",
      title: "Camera and audio",
      body: "Choose the phone, the front or back camera, resolution and audio here. Start sends the picture to the virtual camera that other programs see.",
    },
    {
      id: "camera-setup",
      target: "mode-panel",
      title: "Drivers and names",
      body: "The Setup tab shows whether the virtual camera and microphone are ready, lists what to install with copyable commands, and lets you re-check.",
    },
    {
      id: "camera-preview",
      target: "stage",
      title: "Preview",
      body: "The preview shows the phone picture that is sent to the virtual camera.",
    },
  ],
  games: [
    {
      id: "games-mapping",
      target: "mode-panel",
      title: "Game mappings",
      body: "Each app has a profile. Pick or edit the bindings for keys, mouse or gamepad in this panel.",
    },
    {
      id: "games-fullscreen",
      target: "stage-fullscreen",
      title: "Fullscreen",
      body: "Fullscreen hides the rest of the window so the mapped controls have more room.",
    },
    {
      id: "games-stage",
      target: "stage",
      title: "Mapped controls",
      body: "Mapped controls draw over the phone screen. Agent cursors stay visible here too.",
    },
  ],
  rescue: [
    {
      id: "rescue-steps",
      target: "mode-panel",
      title: "Rescue steps",
      body: "Follow the steps to identify the phone, rehearse keys on a twin and copy files without changing the phone.",
    },
  ],
  many: [
    {
      id: "many-panel",
      target: "mode-panel",
      title: "Many phones",
      body: "Select screens and a macro to run on several phones at once. Warnings show warm phones and low batteries.",
    },
  ],
};

export function modeTour(mode: Mode): readonly TourStep[] | undefined {
  if (mode === "use") return undefined;
  return MODE_TOURS[mode];
}

export function modeTourTitle(mode: TourMode): string {
  switch (mode) {
    case "agents":
      return "Agents guide";
    case "camera":
      return "Camera and audio guide";
    case "games":
      return "Games guide";
    case "rescue":
      return "Rescue guide";
    case "many":
      return "Many phones guide";
  }
}
