import type { ActivityActor, ActivityEntry } from "../../shared/agents.js";

export const TIMELINE_FILTERS = ["all", "you", "agent", "script"] as const;
export type TimelineFilter = (typeof TIMELINE_FILTERS)[number];

export const TIMELINE_FILTER_LABELS: Readonly<Record<TimelineFilter, string>> = {
  all: "All",
  you: "You",
  agent: "Agents",
  script: "Scripts",
};

/** Older entries only have a nickname, so classify them from that name. */
export function actorOf(entry: ActivityEntry): ActivityActor {
  if (entry.actor !== undefined) return entry.actor;
  if (entry.agentName === "you" || entry.agentName === "user") return "you";
  if (entry.agentName === "script" || entry.agentName.startsWith("script-")) return "script";
  return "agent";
}

export function filterTimeline(entries: readonly ActivityEntry[], filter: TimelineFilter): ActivityEntry[] {
  if (filter === "all") return [...entries];
  return entries.filter((entry) => actorOf(entry) === filter);
}

export function mergeTimeline(
  first: readonly ActivityEntry[],
  second: readonly ActivityEntry[],
  limit = 120,
): ActivityEntry[] {
  const combined = [...first, ...second]
    .map((entry, index) => ({ entry, index }))
    .toSorted((a, b) => {
      const timeA = Date.parse(a.entry.time);
      const timeB = Date.parse(b.entry.time);
      const diff = (Number.isNaN(timeB) ? 0 : timeB) - (Number.isNaN(timeA) ? 0 : timeA);
      return diff !== 0 ? diff : a.index - b.index;
    })
    .map(({ entry }) => entry);
  return combined.slice(0, limit);
}

const TOOL_LABELS: Readonly<Record<string, string>> = {
  screenshot: "Took a screenshot",
  ui_tree: "Read the screen",
  screen_state: "Read the screen state",
  find_element: "Searched the screen",
  wait_for_element: "Waited for an element",
  wait_for_change: "Waited for the screen to change",
  wait_for_idle: "Waited for the screen to be still",
  ask_user: "Asked the user a question",
  list_packages: "Listed installed apps",
  tap: "Tapped the screen",
  tap_element: "Tapped an element",
  long_press: "Long-pressed the screen",
  swipe: "Swiped the screen",
  scroll: "Scrolled the screen",
  type_text: "Typed text",
  clear_text: "Cleared the field",
  key: "Pressed a key",
  launch_app: "Opened an app",
  open_uri: "Opened a link",
  open_settings: "Opened a settings page",
  run_macro: "Ran a macro",
  save_macro: "Saved a macro",
  open_room: "Opened a room",
  close_room: "Closed a room",
  get_clipboard: "Read the phone clipboard",
  set_clipboard: "Changed the phone clipboard",
  list_notifications: "Read phone notifications",
  wait_for_notification: "Waited for a notification",
  list_files: "Listed phone files",
  read_file: "Read a phone file",
  copy_file_to_pc: "Copied a file from the phone",
  copy_file_to_phone: "Copied a file to the phone",
  install_apk: "Installed an app",
  clear_app_data: "Cleared app data",
  logcat: "Read the log",
  broadcast_input: "Sent input to selected screens",
  health: "Checked device health",
  start_camera: "Started the camera",
  stop_camera: "Stopped the camera",
  camera_status: "Checked the camera",
  camera_picture: "Took a camera picture",
  list_game_profiles: "Listed game controls",
};

function capitalize(text: string): string {
  if (text === "") return text;
  const first = text.charAt(0).toUpperCase();
  return `${first}${text.slice(1)}`;
}

const SUMMARY_PREFIXES: readonly (readonly [RegExp, string])[] = [
  [/^tapped at /i, "Tapped the screen at "],
  // The number only means something to the agent.
  [/^tapped element \d+$/i, "Tapped an element"],
  [/^long-pressed at /i, "Long-pressed the screen at "],
  [/^swiped from /i, "Swiped from "],
  [/^pressed /i, "Pressed "],
  [/^typed /i, "Typed "],
  [/^ran macro /i, "Ran macro "],
  [/^took a screenshot/i, "Took a screenshot"],
  [/^read the screen/i, "Read the screen"],
  [/^opened /i, "Opened "],
  [/^closed /i, "Closed "],
  [/^checked /i, "Checked "],
];

/** One plain, readable line for a timeline row. No raw tool ids or coordinates jargon. */
export function readableAction(entry: ActivityEntry): string {
  const summary = entry.summary.trim();
  if (summary !== "") {
    for (const [pattern, replacement] of SUMMARY_PREFIXES) {
      if (pattern.test(summary)) {
        return capitalize(summary.replace(pattern, replacement));
      }
    }
    return capitalize(summary);
  }
  return TOOL_LABELS[entry.tool] ?? capitalize(entry.tool.replaceAll("_", " "));
}

export interface TimelineRow {
  /** The newest of the folded entries. */
  readonly entry: ActivityEntry;
  readonly times: number;
}

/** Folds the same action done several times in a row into one row. Pictures keep a row of their own. */
export function foldRepeats(entries: readonly ActivityEntry[]): TimelineRow[] {
  const rows: TimelineRow[] = [];
  for (const entry of entries) {
    const last = rows.at(-1);
    if (last !== undefined && sameAction(last.entry, entry)) rows[rows.length - 1] = { entry: last.entry, times: last.times + 1 };
    else rows.push({ entry, times: 1 });
  }
  return rows;
}

function sameAction(a: ActivityEntry, b: ActivityEntry): boolean {
  return (
    a.hasPicture !== true &&
    b.hasPicture !== true &&
    a.agentName === b.agentName &&
    a.slot === b.slot &&
    a.serial === b.serial &&
    a.display === b.display &&
    a.ok === b.ok &&
    a.held === b.held &&
    a.paused === b.paused &&
    readableAction(a) === readableAction(b)
  );
}

export function timelineResult(entry: ActivityEntry): string {
  if (entry.paused === true) return "Paused";
  if (entry.held === true) return "Held by you";
  if (!entry.ok) return "Refused or failed";
  return "Done";
}

export function timelineActorLabel(entry: ActivityEntry): string {
  const actor = actorOf(entry);
  if (actor === "you") return "You";
  if (actor === "script") return entry.agentName.startsWith("script") ? `script · ${entry.agentName}` : entry.agentName;
  return entry.agentName;
}

export function timelineEmptyMessage(filter: TimelineFilter): string {
  switch (filter) {
    case "all":
      return "No activity yet. Agent, script and quick actions show up here.";
    case "you":
      return "No actions from you yet.";
    case "agent":
      return "No agent actions yet.";
    case "script":
      return "No script actions yet.";
  }
}

export function formatTimelineTime(time: string): string {
  const date = new Date(time);
  if (Number.isNaN(date.getTime())) return time;
  return date.toLocaleTimeString([], { hour12: false });
}

export interface UserActionInput {
  readonly time: string;
  readonly serial: string;
  readonly deviceName: string;
  readonly summary: string;
  readonly tool: string;
  readonly display?: string;
  readonly ok?: boolean;
  readonly held?: boolean;
  readonly paused?: boolean;
}

export function userActivityEntry(input: UserActionInput): ActivityEntry {
  return {
    time: input.time,
    agentName: "you",
    slot: 1,
    actor: "you",
    serial: input.serial,
    ...(input.display === undefined ? {} : { display: input.display }),
    deviceName: input.deviceName,
    tool: input.tool,
    summary: input.summary,
    ok: input.ok ?? true,
    ...(input.held === undefined ? {} : { held: input.held }),
    ...(input.paused === undefined ? {} : { paused: input.paused }),
  };
}
