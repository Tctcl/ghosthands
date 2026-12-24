import { connectionKind, type Device } from "../../../shared/devices.js";
import type { MacroBulkOutcome } from "../../../shared/macros.js";
import type { BroadcastOutcome } from "../../../shared/screen.js";
import { MAIN_DISPLAY } from "../../../shared/screen.js";
import type { CanvasPanel } from "./layout";
import { displayForScreenRef } from "./screens";

export const PHONE_GROUPS = [
  { id: "all", label: "All" },
  { id: "usb", label: "USB" },
  { id: "wifi", label: "Wi-Fi" },
  { id: "emulator", label: "Emulator" },
] as const;
export type PhoneGroup = (typeof PHONE_GROUPS)[number]["id"];

/** One phone screen on the canvas that macros and input can go to. */
export interface PhoneScreen {
  /** The panel's screen id, which stays the same when the panel moves. */
  readonly id: string;
  readonly serial: string;
  readonly display: string;
}

/** Phone screens smaller than this many keep full quality; more would load the PC for little gain. */
export const GRID_QUALITY_FROM = 4;

export function phoneScreens(panels: readonly CanvasPanel[]): PhoneScreen[] {
  return panels.flatMap(({ screen }) => {
    const display = displayForScreenRef(screen);
    return display === undefined ? [] : [{ id: screen.id, serial: screen.deviceKey, display }];
  });
}

export function screensInGroup(
  screens: readonly PhoneScreen[],
  devices: readonly Device[],
  group: PhoneGroup,
): PhoneScreen[] {
  if (group === "all") return [...screens];
  return screens.filter(
    ({ serial }) =>
      connectionKind(devices.find((device) => device.serial === serial) ?? { serial, state: "device" }) === group,
  );
}

type NameFor = (serial: string) => string;

/** What to tell the user when input didn't reach every chosen screen. */
export function broadcastProblem(outcome: BroadcastOutcome, nameFor: NameFor): string | undefined {
  const failed = outcome.results.filter((item) => !item.ok);
  const first = failed[0];
  if (first === undefined) return undefined;
  const reached = outcome.results.length - failed.length;
  return `Input reached ${reached} of ${outcome.results.length} screens. ${nameFor(first.serial)}: ${first.error ?? "it failed."}`;
}

export function bulkMacroMessage(
  macroName: string,
  outcome: MacroBulkOutcome,
  nameFor: NameFor,
): { readonly ok: boolean; readonly text: string } {
  if (!outcome.ok) return { ok: false, text: outcome.error };
  const total = outcome.results.length;
  const failed = outcome.results.filter((item) => !item.ok);
  if (failed.length === 0) return { ok: true, text: `Ran ${macroName} on ${total} screen${total === 1 ? "" : "s"}.` };
  const reasons = failed.map((item) => {
    const where = item.display === MAIN_DISPLAY ? nameFor(item.serial) : `${nameFor(item.serial)} (${item.display})`;
    const step = item.result?.failedStep;
    const reason = item.error ?? (step === undefined ? "stopped early" : `step ${step.index} (${step.kind}): ${step.error}`);
    return `${where}: ${reason}`;
  });
  return { ok: false, text: `Ran ${macroName} on ${total - failed.length} of ${total} screens. ${reasons.join("; ")}` };
}
