import type { ActivityEntry } from "../../../shared/agents.js";
import { displayName, isReady, type Device } from "../../../shared/devices.js";
import type { Macro } from "../../../shared/macros.js";
import { describeSchedule, type Schedule } from "../../../shared/schedules.js";
import { PRESENCE_MS } from "../presence";

function schedulesFor(macroId: string, schedules: readonly Schedule[]): Schedule[] {
  return schedules.filter((schedule) => schedule.macroId === macroId);
}

/** Plain-words summary of when a macro runs, or "No schedule". */
export function macroScheduleText(macroId: string, schedules: readonly Schedule[]): string {
  const matching = schedulesFor(macroId, schedules);
  const first = matching[0];
  if (first === undefined) return "No schedule";
  const text = describeSchedule(first);
  return matching.length === 1 ? text : `${text} +${matching.length - 1} more`;
}

export interface MacroDeviceInfo {
  readonly serial: string | undefined;
  readonly label: string;
}

/** The device chip on a macro card: the first scheduled device, or Any device. */
export function macroDeviceInfo(
  macroId: string,
  schedules: readonly Schedule[],
  devices: readonly Device[],
): MacroDeviceInfo {
  const schedule = schedulesFor(macroId, schedules).find((entry) => entry.serials.length > 0);
  const serial = schedule?.serials[0];
  if (serial === undefined) return { serial: undefined, label: "Any device" };
  const device = devices.find((item) => item.serial === serial);
  return { serial, label: device === undefined ? serial : displayName(device) };
}

/** The ready serial a Run button should use: a ready scheduled device, else any ready device. */
export function runSerialForMacro(
  macroId: string,
  schedules: readonly Schedule[],
  devices: readonly Device[],
): string | undefined {
  const ready = devices.filter(isReady);
  for (const schedule of schedulesFor(macroId, schedules)) {
    for (const serial of schedule.serials) {
      if (ready.some((device) => device.serial === serial)) return serial;
    }
  }
  return ready[0]?.serial;
}

/** The newest recorded run of this macro in the window's activity, if any. */
export function lastMacroRun(macro: Pick<Macro, "name">, activity: readonly ActivityEntry[]): ActivityEntry | undefined {
  const wanted = `ran macro ${macro.name}`.toLowerCase();
  return activity.find(
    (entry) => entry.tool === "run_macro" && entry.summary.trim().toLowerCase() === wanted,
  );
}

/** Short relative time and result for a last-run line. */
export function describeLastRun(entry: Pick<ActivityEntry, "time" | "ok">, now: number): string {
  const at = Date.parse(entry.time);
  const result = entry.ok ? "ok" : "failed";
  if (Number.isNaN(at)) return result;
  const diff = Math.max(0, now - at);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return `just now · ${result}`;
  if (minutes < 60) return `${minutes} min ago · ${result}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago · ${result}`;
  return `${Math.floor(hours / 24)} d ago · ${result}`;
}

export interface AgentTaskStatus {
  readonly running: boolean;
  readonly status: "Running" | "Idle";
  readonly task: string;
}

function capitalizeFirst(text: string): string {
  if (text === "") return text;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

/** Whether a connected agent acted in the presence window, and the plain words of its latest task. */
export function agentTaskStatus(
  agentName: string,
  activity: readonly ActivityEntry[],
  now: number,
): AgentTaskStatus {
  const recent = activity.find(
    (entry) =>
      entry.agentName === agentName &&
      entry.actor !== "you" &&
      now - Date.parse(entry.time) <= PRESENCE_MS,
  );
  if (recent === undefined) {
    return { running: false, status: "Idle", task: "No task running" };
  }
  const summary = recent.summary.trim();
  const task =
    summary === ""
      ? `Active on ${recent.deviceName}`
      : `${capitalizeFirst(summary)} on ${recent.deviceName}`;
  return { running: true, status: "Running", task };
}
