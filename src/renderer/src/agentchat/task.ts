import type {
  AcpPlanEntry,
  AcpSessionSnapshot,
  AcpSessionStatus,
} from "../../../shared/acp.js";
import { displayName, type Device } from "../../../shared/devices.js";

export const AGENT_SLOT_NAMES = ["Teal", "Amber", "Pink", "Blue"] as const;

/** Clamps a cursor colour slot to agent-1 .. agent-4. */
export function normalizedSlot(slot: number): number {
  if (!Number.isFinite(slot)) return 1;
  return (((Math.trunc(slot) - 1) % 4) + 4) % 4 + 1;
}

export function slotName(slot: number): string {
  return AGENT_SLOT_NAMES[normalizedSlot(slot) - 1] ?? "Teal";
}

export function slotColor(slot: number): string {
  return `var(--agent-${normalizedSlot(slot)})`;
}

export function isActiveStatus(status: AcpSessionStatus): boolean {
  return status === "starting" || status === "running" || status === "cancelling";
}

export function statusLabel(status: AcpSessionStatus): string {
  switch (status) {
    case "starting":
      return "Starting";
    case "ready":
      return "Ready";
    case "running":
      return "Running";
    case "cancelling":
      return "Stopping";
    case "done":
      return "Done";
    case "cancelled":
      return "Cancelled";
    case "stopped":
      return "Stopped";
    case "error":
      return "Error";
  }
}

export interface TaskProgress {
  /** 1-based current step, or 0 when there is no plan. */
  readonly step: number;
  readonly total: number;
  readonly percent: number;
  readonly statusText: string;
  readonly currentStep: AcpPlanEntry | undefined;
}

/** Derives the task card's step count, progress bar and status line from plan and tool updates. */
export function taskProgress(session: AcpSessionSnapshot): TaskProgress {
  const plan = session.plan;
  const total = plan.length;
  const activeIndex = plan.findIndex((entry) => entry.status === "in_progress");
  const pendingIndex = plan.findIndex((entry) => entry.status === "pending");
  const currentIndex = activeIndex !== -1 ? activeIndex : pendingIndex;
  const currentStep = currentIndex === -1 ? undefined : plan[currentIndex];
  let step = 0;
  if (total > 0) step = currentIndex !== -1 ? currentIndex + 1 : total;
  let percent = 0;
  if (session.status === "done") percent = 100;
  else if (total > 0) percent = Math.round((step / total) * 100);

  let statusText: string;
  switch (session.status) {
    case "starting":
      statusText = "Starting the agent";
      break;
    case "ready":
      statusText = "Waiting for a request";
      break;
    case "error":
      statusText = session.error ?? "The agent stopped with an error.";
      break;
    case "stopped":
      statusText = "Stopped";
      break;
    case "cancelled":
      statusText = "Cancelled";
      break;
    case "done":
      statusText = "Done";
      break;
    case "cancelling":
      statusText = currentStep?.content ?? "Stopping the agent";
      break;
    case "running":
      statusText =
        currentStep?.content ??
        latestToolTitle(session) ??
        "Working on it";
      break;
  }

  return { step, total, percent, statusText, currentStep };
}

function latestToolTitle(session: AcpSessionSnapshot): string | undefined {
  const reversed = session.toolCalls.toReversed();
  const active = reversed.find((call) => call.status === "in_progress" || call.status === "pending");
  const title = (active ?? reversed[0])?.title.trim();
  return title === undefined || title === "" ? undefined : title;
}

function sameText(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** Turns the raw device/display tokens in a session into readable panel chips. */
export function resolvePanels(session: AcpSessionSnapshot, devices: readonly Device[]): readonly string[] {
  const panels: string[] = [];
  const add = (label: string): void => {
    const trimmed = label.trim();
    if (trimmed !== "" && !panels.includes(trimmed)) panels.push(trimmed);
  };
  const raw = session.panels;
  const titleText = session.toolCalls.map((call) => call.title).join("\n").toLowerCase();
  const matchedDevices = new Set<string>();
  for (const device of devices) {
    const name = displayName(device);
    const mentionedByToken = raw.some(
      (token) => sameText(token, device.serial) || sameText(token, name) || token.includes(device.serial),
    );
    const mentionedByTitle =
      titleText.includes(device.serial.toLowerCase()) ||
      (name.length > 1 && titleText.includes(name.toLowerCase()));
    if (mentionedByToken || mentionedByTitle) {
      matchedDevices.add(device.serial);
      add(name);
    }
  }
  for (const token of raw) {
    const trimmed = token.trim();
    const lower = trimmed.toLowerCase();
    if (trimmed === "" || lower === "main" || lower === "pc" || lower === "this pc") continue;
    const device = devices.find((item) => sameText(item.serial, trimmed) || sameText(displayName(item), trimmed));
    if (device !== undefined) {
      add(displayName(device));
      continue;
    }
    const room = /^room-(\d+)$/i.exec(trimmed);
    if (room?.[1] !== undefined) {
      if (matchedDevices.size === 1) {
        const only = [...matchedDevices][0];
        const matched = devices.find((item) => item.serial === only);
        add(matched === undefined ? `Virtual display ${room[1]}` : `${displayName(matched)} virtual display`);
      } else {
        add(`Virtual display ${room[1]}`);
      }
      continue;
    }
    add(trimmed);
  }
  return panels;
}
