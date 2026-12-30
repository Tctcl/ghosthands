import { actionById } from "../../../shared/actions/registry.js";
import type { DeviceLook } from "../../../shared/looks.js";
import type { IconName } from "../Icons";
import { lookIcon } from "../lookUtils";
import { SETTINGS_SECTIONS, settingSectionIcon } from "../views/routing";
import type { Searchable } from "./search";

export type CommandGroup = "panel" | "device" | "session" | "screen" | "setting" | "action";

export interface CommandPrompt {
  readonly label: string;
  readonly placeholder: string;
  readonly submit: (text: string) => void;
}

export interface CommandItem extends Searchable {
  readonly id: string;
  readonly group: CommandGroup;
  readonly title: string;
  readonly icon: IconName;
  readonly hint?: string;
  readonly disabled?: boolean;
  readonly run: () => void;
  readonly prompt?: CommandPrompt;
}

export interface CommandQuickInput {
  readonly id: string;
  readonly title: string;
  readonly group: "panel" | "action";
  readonly subtitle?: string;
  readonly icon: IconName;
  readonly registryActionId: string;
  readonly extraKeywords?: readonly string[];
  readonly run: () => void;
  readonly prompt?: CommandPrompt;
}

export interface CommandDeviceInput {
  readonly serial: string;
  readonly name: string;
  readonly subtitle: string;
  readonly look: DeviceLook;
  readonly keywords: readonly string[];
  readonly onOpen: () => void;
}

export interface CommandScreenInput {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly icon: IconName;
  readonly keywords: readonly string[];
  readonly disabled?: boolean;
  readonly onAdd: () => void;
}

export interface CommandSessionInput {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly icon: IconName;
  readonly keywords: readonly string[];
  readonly run: () => void;
}

export interface CommandMacroInput {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly disabled: boolean;
  readonly run: () => void;
}

export interface CommandCatalogInput {
  readonly quick: readonly CommandQuickInput[];
  readonly devices: readonly CommandDeviceInput[];
  readonly sessions?: readonly CommandSessionInput[];
  readonly screens: readonly CommandScreenInput[];
  readonly macros: readonly CommandMacroInput[];
  readonly onOpenSettings: (section: string) => void;
  readonly onOpenAudio: () => void;
  readonly onOpenMacros: () => void;
  readonly onOpenFlows: () => void;
  readonly onOpenAgent: () => void;
  readonly onOpenSetup: () => void;
  readonly onOpenConnect: () => void;
  readonly onOpenConnectBrowser: () => void;
  readonly onOpenConnectComputer: () => void;
  readonly onOpenGames: () => void;
  readonly onOpenMany: () => void;
  readonly onOpenCombined: () => void;
  readonly onOpenRescue: () => void;
  readonly onOpenReport?: (() => void) | undefined;
}

function registryKeywords(registryActionId: string): string[] {
  const action = actionById(registryActionId);
  if (action === undefined) return [registryActionId.replaceAll("_", " ")];
  return [action.id.replaceAll("_", " "), action.title, action.description];
}

function quickItem(input: CommandQuickInput): CommandItem {
  return {
    id: `quick:${input.id}`,
    group: input.group,
    title: input.title,
    ...(input.subtitle === undefined ? {} : { subtitle: input.subtitle }),
    icon: input.icon,
    keywords: [input.registryActionId.replaceAll("_", " "), ...registryKeywords(input.registryActionId), ...(input.extraKeywords ?? [])],
    ...(input.prompt === undefined ? {} : { prompt: input.prompt }),
    run: input.run,
  };
}

/** Builds the command bar catalog from devices, actions, sessions and settings sections. */
export function buildCommandCatalog(input: CommandCatalogInput): CommandItem[] {
  const items: CommandItem[] = [];

  for (const quick of input.quick) items.push(quickItem(quick));

  for (const device of input.devices) {
    items.push({
      id: `device:${device.serial}`,
      group: "device",
      title: device.name,
      subtitle: device.subtitle,
      icon: lookIcon(device.look.icon),
      keywords: ["device", "workspace", device.serial, ...device.keywords],
      hint: "Device workspace",
      run: device.onOpen,
    });
  }

  for (const session of input.sessions ?? []) {
    items.push({
      id: `session:${session.id}`,
      group: "session",
      title: session.title,
      subtitle: session.subtitle,
      icon: session.icon,
      keywords: ["open", "session", "browser", "app", ...session.keywords],
      hint: "Show panel",
      run: session.run,
    });
  }

  for (const screen of input.screens) {
    items.push({
      id: `screen:${screen.id}`,
      group: "screen",
      title: screen.title,
      subtitle: screen.subtitle,
      icon: screen.icon,
      keywords: ["screen", "panel", "add panel", ...screen.keywords],
      hint: screen.disabled === true ? "Not ready" : "Add panel",
      ...(screen.disabled === true ? { disabled: true } : {}),
      run: screen.disabled === true ? () => undefined : screen.onAdd,
    });
  }

  for (const macro of input.macros) {
    items.push({
      id: `macro:${macro.id}`,
      group: "action",
      title: macro.name,
      subtitle: macro.subtitle,
      icon: "play",
      keywords: ["macro", "run macro", "play", "automation", macro.name],
      hint: macro.disabled ? "Connect a phone" : "Run macro",
      run: macro.run,
    });
  }

  for (const section of SETTINGS_SECTIONS) {
    items.push({
      id: `setting:${section.id}`,
      group: "setting",
      title: section.label,
      subtitle: "Settings",
      icon: settingSectionIcon(section.id),
      keywords: ["settings", "preferences", section.id],
      hint: "Open settings",
      run: () => input.onOpenSettings(section.id),
    });
  }

  items.push(
    {
      id: "action:audio",
      group: "action",
      title: "Audio routing",
      subtitle: "Link phone and Switch audio to PC devices",
      icon: "volume",
      keywords: ["sound", "microphone", "speaker", "audio routing", "mixer"],
      hint: "Open audio routing",
      run: input.onOpenAudio,
    },
    {
      id: "action:agent",
      group: "action",
      title: "Ask an agent",
      subtitle: "Open the agent sidebar",
      icon: "chat",
      keywords: ["agent", "ask", "chat", "ai", "assistant"],
      hint: "Open agent",
      run: input.onOpenAgent,
    },
    {
      id: "action:macros",
      group: "action",
      title: "Macros",
      subtitle: "Record, edit and schedule steps on any device",
      icon: "macro",
      keywords: ["macro", "automation", "schedule", "run macro"],
      hint: "Open macros",
      run: input.onOpenMacros,
    },
    {
      id: "action:flows",
      group: "action",
      title: "Flow runs",
      subtitle: "Replay recorded runs, see each decision and compare runs",
      icon: "timeline",
      keywords: ["flow", "flows", "run", "runs", "replay", "viewer", "timeline", "tree", "compare", "debug"],
      hint: "Open flow runs",
      run: input.onOpenFlows,
    },
    {
      id: "action:games",
      group: "action",
      title: "Game controls",
      subtitle: "Play on the selected phone with a keyboard, mouse or gamepad",
      icon: "gamepad",
      keywords: ["games", "gamepad", "controller", "key mapping", "profile", "play"],
      hint: "Open game controls",
      run: input.onOpenGames,
    },
    {
      id: "action:many",
      group: "action",
      title: "Many phones",
      subtitle: "Run a macro or send your input to several phones",
      icon: "layers",
      keywords: ["many phones", "grid", "broadcast", "bulk", "all phones", "several"],
      hint: "Open many phones",
      run: input.onOpenMany,
    },
    {
      id: "action:combined",
      group: "action",
      title: "Combined camera",
      subtitle: "Several screens and cameras in one picture for calls and OBS",
      icon: "video",
      keywords: ["combined camera", "webcam", "obs", "picture in picture", "discord", "teams", "stream"],
      hint: "Open combined camera",
      run: input.onOpenCombined,
    },
    {
      id: "action:rescue",
      group: "action",
      title: "Broken screen or touch",
      subtitle: "Rescue a phone you can't see or tap",
      icon: "plug",
      keywords: ["rescue", "broken", "dead screen", "fastboot", "emulator", "twin", "black screen"],
      hint: "Open rescue",
      run: input.onOpenRescue,
    },
    {
      id: "action:connect",
      group: "action",
      title: "Connect a phone",
      subtitle: "Wired or Wi-Fi phone",
      icon: "plug",
      keywords: ["connect", "phone", "wireless", "wifi", "usb", "pair"],
      hint: "Open Connect",
      run: input.onOpenConnect,
    },
    {
      id: "action:connect-browser",
      group: "action",
      title: "Connect a browser",
      subtitle: "Empty browser, saved session or your own browser",
      icon: "globe",
      keywords: ["connect", "browser", "chrome", "edge", "firefox", "session", "extension"],
      hint: "Open Connect",
      run: input.onOpenConnectBrowser,
    },
    {
      id: "action:connect-computer",
      group: "action",
      title: "Connect this computer",
      subtitle: "Let agents use apps on this computer",
      icon: "monitor",
      keywords: ["connect", "computer", "desktop", "apps", "pc", "windows"],
      hint: "Open Connect",
      run: input.onOpenConnectComputer,
    },
    {
      id: "action:setup",
      group: "action",
      title: "Set up Ghosthands",
      subtitle: "Check adb, devices, audio and video, and agents",
      icon: "info",
      keywords: ["setup", "guide", "first run", "welcome"],
      hint: "Open setup",
      run: input.onOpenSetup,
    },
    ...(input.onOpenReport === undefined
      ? []
      : [
          {
            id: "action:report",
            group: "action" as const,
            title: "Report a problem",
            subtitle: "Make a redacted report to open on GitHub or save",
            icon: "shield" as const,
            keywords: ["report", "problem", "bug", "issue", "log", "feedback"],
            hint: "Open report",
            run: input.onOpenReport,
          },
        ]),
  );

  return items;
}
