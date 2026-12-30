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
  phone_act: "Used the phone",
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

/** A web address as people say it: no scheme, no "www.", no trailing slash. */
export function plainAddress(address: string): string {
  let text = address.trim();
  if (/^https?:\/\//i.test(text)) text = text.replace(/^https?:\/\//i, "");
  text = text.replace(/^www\./i, "");
  text = text.replace(/\/$/, "");
  return text === "" ? address.trim() : text;
}

const ROLE_WORDS: Readonly<Record<string, string>> = {
  button: "button",
  link: "link",
  textbox: "text field",
  searchbox: "search field",
  edit: "text field",
  spinner: "number field",
  spinbutton: "number field",
  combobox: "drop-down list",
  popupbutton: "drop-down list",
  listbox: "list",
  listitem: "list item",
  checkbox: "check box",
  radio: "radio button",
  radiobutton: "radio button",
  switch: "switch",
  slider: "slider",
  tab: "tab",
  tabitem: "tab",
  option: "option",
  menuitem: "menu item",
  menuitemcheckbox: "menu item",
  menuitemradio: "menu item",
  treeitem: "tree item",
  heading: "heading",
  image: "image",
  dialog: "dialog",
  document: "document",
  progressbar: "progress bar",
  meter: "meter",
  togglebutton: "toggle button",
  disclosuretriangle: "disclosure triangle",
  canvas: "canvas",
  iframe: "frame",
  text: "text",
};

/** Plain words for a role the drivers use, such as edit, textbox or listitem. */
function plainRole(raw: string): string {
  const key = raw.toLowerCase();
  const known = ROLE_WORDS[key];
  if (known !== undefined) return known;
  return raw.replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase();
}

/** Removes the element number that the driver puts in front of a role and name. */
function elementText(raw: string): string {
  const text = raw.trim();
  const numbered = /^\d+\s+(.+)$/.exec(text);
  return numbered === null ? text : (numbered[1] ?? "").trim();
}

function plainElement(raw: string): string {
  const element = elementText(raw);
  const named = /^([A-Za-z][\w-]*)\s+(.+)$/.exec(element);
  if (named !== null) return `the ${plainRole(named[1] ?? "")} ${named[2] ?? ""}`;
  if (/^\d+$/.test(element)) return `field ${element}`;
  if (/^[A-Za-z][\w-]*$/.test(element)) return `the ${plainRole(element)}`;
  return element;
}

/** Browser and desktop steps in the words people use, not the driver's command names. */
function plainBrowserAction(summary: string): string | undefined {
  let match = /^goto\s+(.+)$/i.exec(summary);
  if (match !== null) return `Open ${plainAddress(match[1] ?? "")}`;
  match = /^read\s+(.+)$/i.exec(summary);
  if (match !== null) return `Read ${plainAddress(match[1] ?? "")}`;
  if (/^back$/i.test(summary)) return "Go back";
  match = /^click\s+(.+)$/i.exec(summary);
  if (match !== null) return `Click ${plainElement(match[1] ?? "")}`;
  match = /^fill\s+(.+?),\s+(\d+)\s+characters?$/i.exec(summary);
  if (match !== null) {
    const count = Number(match[2]);
    return `Type ${count} character${count === 1 ? "" : "s"} in ${plainElement(match[1] ?? "")}`;
  }
  match = /^select in (.+?),\s+(\d+)\s+characters?$/i.exec(summary);
  if (match !== null) {
    const count = Number(match[2]);
    return `Choose an option in ${plainElement(match[1] ?? "")} (${count} character${count === 1 ? "" : "s"})`;
  }
  match = /^upload\s+(\d+)\s+files?\s+with\s+(.+)$/i.exec(summary);
  if (match !== null) {
    const count = Number(match[1]);
    return `Upload ${count} file${count === 1 ? "" : "s"} in ${plainElement(match[2] ?? "")}`;
  }
  if (/^press a character key$/i.test(summary)) return "Press a key";
  match = /^press\s+(.+)$/i.exec(summary);
  if (match !== null) return `Press ${(match[1] ?? "").trim()}`;
  if (/^wait for \d+ characters? of text$/i.test(summary)) return "Wait for text on the page";
  match = /^answer\s+(alert|confirm|prompt|beforeunload)\s+(.+?)\s+with\s+(OK|Cancel)(?:,\s+(\d+)\s+characters?)?$/i.exec(summary);
  if (match !== null) {
    const choice = match[3] ?? "OK";
    const count = match[4] === undefined ? undefined : Number(match[4]);
    return `Answer the page with ${choice}${count === undefined ? "" : ` (${count} character${count === 1 ? "" : "s"})`}`;
  }
  match = /^switch to tab\s+(\d+)$/i.exec(summary);
  if (match !== null) return `Switch to tab ${match[1]}`;
  match = /^close tab\s+(\d+)$/i.exec(summary);
  if (match !== null) return `Close tab ${match[1]}`;
  match = /^click at\s+([\d.-]+),\s*([\d.-]+)$/i.exec(summary);
  if (match !== null) return `Click at ${match[1]}, ${match[2]}`;
  match = /^drag from\s+([\d.-]+),\s*([\d.-]+)\s+to\s+([\d.-]+),\s*([\d.-]+)$/i.exec(summary);
  if (match !== null) return `Drag from ${match[1]}, ${match[2]} to ${match[3]}, ${match[4]}`;
  if (/^scroll\b/i.test(summary)) return "Scroll the page";
  return undefined;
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
    const browser = plainBrowserAction(summary);
    if (browser !== undefined) return capitalize(browser);
    for (const [pattern, replacement] of SUMMARY_PREFIXES) {
      if (pattern.test(summary)) {
        return capitalize(summary.replace(pattern, replacement));
      }
    }
    return capitalize(summary);
  }
  return TOOL_LABELS[entry.tool] ?? capitalize(entry.tool.replaceAll("_", " "));
}

/** The full detail behind a timeline row, such as the whole address it opened, for its tooltip. */
export function activityTooltip(entry: ActivityEntry): string {
  const summary = entry.summary.trim();
  if (summary === "") return readableAction(entry);
  let match = /^goto\s+(.+)$/i.exec(summary);
  if (match !== null) return match[1] ?? summary;
  match = /^read\s+(.+)$/i.exec(summary);
  if (match !== null) return match[1] ?? summary;
  return summary;
}

/** The address a browser page read points at, or undefined for every other action. */
export function pageReadAddress(entry: ActivityEntry): string | undefined {
  if (entry.tool !== "browser_act") return undefined;
  const match = /^read\s+(.+)$/i.exec(entry.summary.trim());
  if (match === null) return undefined;
  const address = (match[1] ?? "").trim();
  return address === "" ? undefined : address;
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

export type TimelineRowGroup =
  | { readonly kind: "row"; readonly row: TimelineRow }
  | {
      readonly kind: "reads";
      readonly rows: readonly TimelineRow[];
      readonly addresses: readonly string[];
      readonly fullAddresses: readonly string[];
      readonly pages: number;
    };

/** Groups page reads done in one go into one row, with every address kept for opening and the tooltip. */
export function groupTimelineReads(rows: readonly TimelineRow[]): TimelineRowGroup[] {
  const groups: TimelineRowGroup[] = [];
  let buffer: TimelineRow[] = [];
  const flush = (): void => {
    if (buffer.length === 0) return;
    if (buffer.length === 1) {
      const only = buffer[0];
      if (only !== undefined) groups.push({ kind: "row", row: only });
    } else {
      groups.push({
        kind: "reads",
        rows: buffer,
        addresses: buffer.map((row) => plainAddress(pageReadAddress(row.entry) ?? readableAction(row.entry))),
        fullAddresses: buffer.map((row) => pageReadAddress(row.entry) ?? activityTooltip(row.entry)),
        pages: buffer.reduce((total, row) => total + row.times, 0),
      });
    }
    buffer = [];
  };
  for (const row of rows) {
    if (pageReadAddress(row.entry) === undefined) {
      flush();
      groups.push({ kind: "row", row });
      continue;
    }
    const previous = buffer.at(-1);
    if (previous !== undefined && !sameReadGroup(previous.entry, row.entry)) flush();
    buffer.push(row);
  }
  flush();
  return groups;
}

function sameReadGroup(a: ActivityEntry, b: ActivityEntry): boolean {
  return (
    a.agentName === b.agentName &&
    a.slot === b.slot &&
    a.serial === b.serial &&
    a.deviceName === b.deviceName &&
    a.ok === b.ok &&
    a.held === b.held &&
    a.paused === b.paused
  );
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
