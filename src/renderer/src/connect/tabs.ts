import type { ComponentType } from "react";
import type { EarlyControlsStatus, EarlyFeature } from "../../../shared/early.js";
import type { AppSettings } from "../../../shared/settings.js";
import { kindIcon } from "../deviceKind";
import type { IconName } from "../Icons";
import { BrowserTab } from "./BrowserTab";
import { ComputerTab } from "./ComputerTab";
import { PhoneTab } from "./PhoneTab";

export type ConnectTabId = "phone" | "browser" | "computer";

export interface ConnectTabProps {
  readonly appSettings: AppSettings;
  readonly earlyStatus: EarlyControlsStatus | undefined;
  readonly earlyBusy: boolean;
  readonly earlyError: string | undefined;
  readonly earlyRestarting: boolean;
  readonly onEarlyToggle: (feature: EarlyFeature, on: boolean) => void;
  readonly onEarlyRestart: () => void;
  readonly onOpenAdbSettings: (() => void) | undefined;
  readonly onOpenRescue: (() => void) | undefined;
}

export interface ConnectTabDefinition {
  readonly id: ConnectTabId;
  readonly label: string;
  readonly icon: IconName;
  readonly available: (status: EarlyControlsStatus | undefined) => boolean;
  readonly Body: ComponentType<ConnectTabProps>;
}

/** One entry per kind of device the Connect dialog can add. */
export const CONNECT_TABS: readonly ConnectTabDefinition[] = [
  {
    id: "phone",
    label: "Phone",
    icon: kindIcon("phone"),
    available: () => true,
    Body: PhoneTab,
  },
  {
    id: "browser",
    label: "Browser",
    icon: kindIcon("browser"),
    available: () => true,
    Body: BrowserTab,
  },
  {
    id: "computer",
    label: "This computer",
    icon: kindIcon("app"),
    available: (status) => status?.desktopSupported === true,
    Body: ComputerTab,
  },
];

let lastTab: ConnectTabId = "phone";

export function rememberedConnectTab(): ConnectTabId {
  return lastTab;
}

export function rememberConnectTab(id: ConnectTabId): void {
  lastTab = id;
}

export function connectTabsFor(status: EarlyControlsStatus | undefined): readonly ConnectTabDefinition[] {
  return CONNECT_TABS.filter((tab) => tab.available(status));
}

/** The tab that arrow keys, Home and End move to, if the key is one of theirs. */
export function nextConnectTab(
  current: ConnectTabId,
  key: string,
  ids: readonly ConnectTabId[],
): ConnectTabId | undefined {
  if (ids.length === 0) return undefined;
  const index = ids.indexOf(current);
  if (index === -1) {
    if (key === "Home") return ids[0];
    if (key === "End") return ids[ids.length - 1];
    return undefined;
  }
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return ids[(index + 1) % ids.length];
    case "ArrowLeft":
    case "ArrowUp":
      return ids[(index - 1 + ids.length) % ids.length];
    case "Home":
      return ids[0];
    case "End":
      return ids[ids.length - 1];
    default:
      return undefined;
  }
}
