import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { ACTIONS } from "../../shared/actions/registry.js";
import { pictureTokens, textTokens } from "../../shared/tokens.js";

type Action = (typeof ACTIONS)[number];

/**
 * Tools every agent sees from the start. Agents pay for each description with every request, so only
 * what most jobs need is here, in as few words as possible. more_tools has the rest.
 */
const CORE: Readonly<Record<string, string>> = {
  list_devices: "Lists connected phones and their serials.",
  launch_app: "Opens an app by package. Returns what is known about it.",
  ui_tree: "Lists what is on screen: number, text or description, centre x,y. Cheaper than a screenshot. Tap by number with tap_element.",
  screenshot: "A picture of the screen, for games, video and pictures. area [left, top, width, height] as fractions gives only a part, cheaper.",
  tap_element: "Taps an element by its ui_tree number, or by text, resource_id, content_description or class.",
  tap: "Taps a point, in pixels of the latest screenshot or ui_tree.",
  swipe: "Swipes between two points.",
  scroll: "Scrolls a list up, down, left or right.",
  type_text: "Types into the focused field.",
  key: "Presses back, home, enter, recents and other keys.",
  wait_for_element: "Waits until an element shows. Better than looking again and again.",
  read_state: "Reads an app's values and actions as text where an adapter or helper exists. The cheapest look.",
  do_actions: 'Does named actions from read_state, several in one call, such as "play Nf3". Returns the new state.',
  wait_state: 'Waits until a condition over read_state values is true, such as elixir >= 6.',
  achieve: "First try for a routine result: give goal and done_when, a text only on screen once done. Replays a learned way; a new goal is learned by doing it once, then calling again.",
  go_to: "Walks to a known screen of an app by itself.",
  read_text: "Reads the text in the picture, for games and video where ui_tree is empty.",
  read_knowledge: "What earlier agents and the user learned about this app, website or program. search looks through everything.",
  save_knowledge: "Saves one short, checked lesson, note or finding for the next agent. Never anything private.",
  ask_user: "Asks the user a question and waits for the answer.",
  unlock: "Wakes the phone and enters the PIN the user saved. You never see it.",
};

export const MORE_TOOLS: Tool = {
  name: "more_tools",
  description:
    "Lists every other tool by name, or explains the names you give: rooms, macros, files, clipboard, camera, sound, games, adapters, helpers, rescue.",
  inputSchema: { type: "object", properties: { names: { type: "array", items: { type: "string" } } } },
};
export const USE_TOOL: Tool = {
  name: "use_tool",
  description: "Runs a tool from more_tools.",
  inputSchema: { type: "object", properties: { name: { type: "string" }, input: { type: "object" } }, required: ["name"] },
};

export const moreToolsSchema = z.object({ names: z.array(z.string().max(60)).min(1).max(10).optional() }).strict();
export const useToolSchema = z.object({ name: z.string().max(60), input: z.record(z.string(), z.unknown()).default({}) }).strict();

const GROUPS = {
  view: "Look",
  control: "Control",
  clipboard: "Clipboard",
  notifications: "Notifications",
  files: "Files",
  camera: "Camera",
  audio: "Sound",
  rescue: "Connect and rescue",
  admin: "Access",
} as const satisfies Record<Action["permission"], string>;

/** Leaves out what an agent doesn't need to fill in the fields. The full schema still checks every call. */
function compact(value: unknown, isFields = false): unknown {
  if (Array.isArray(value)) return value.map((item) => compact(item));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) => {
      // "device" and "room" are other names for "serial" and "display".
      if (isFields) return (key === "device" && Object.hasOwn(value, "serial")) || (key === "room" && Object.hasOwn(value, "display")) ? [] : [[key, compact(item)]];
      if (key === "$schema" || key === "additionalProperties" || key === "minLength" || key === "maxLength" || key === "format" || key === "pattern") return [];
      if ((key === "maximum" || key === "minimum") && Math.abs(Number(item)) === Number.MAX_SAFE_INTEGER) return [];
      return [[key, compact(item, key === "properties")]];
    }),
  );
}

function schemaOf(action: Action): Tool["inputSchema"] {
  const schema = compact(z.toJSONSchema(action.input, { io: "input" })) as Record<string, unknown>;
  return { ...schema, type: "object" };
}

/** The tools an agent sees when it connects. */
export function listedTools(all: boolean): Tool[] {
  if (all) {
    return ACTIONS.map((action) => ({
      name: action.id,
      title: action.title,
      description: action.description,
      inputSchema: schemaOf(action),
      ...(action.readOnly === true ? { annotations: { readOnlyHint: true } } : {}),
    }));
  }
  const core = Object.entries(CORE).flatMap(([id, description]) => {
    const action = ACTIONS.find((item) => item.id === id);
    if (action === undefined) return [];
    return [{ name: id, description, inputSchema: schemaOf(action), ...(action.readOnly === true ? { annotations: { readOnlyHint: true } } : {}) }];
  });
  return [...core, MORE_TOOLS, USE_TOOL];
}

const MACRO_DEVICES_DOC =
  'devices?: 1 to 6 objects {id (slot such as phone or shop-tab), kind "phone" | "browser" | "desktop", scope? (such as web:example.com or desktop:notepad.exe)}; default [{id:"phone",kind:"phone"}].';

const MACRO_STEPS_DOC = [
  "target: one or more of name (visible name), role (such as button, link, textbox, listitem), text, desc, resourceId, className. Browsers and programs find things by role and name.",
  "steps: 1 to 200 objects, each with kind and its fields. Common optional fields: on (device slot, default first), retries (0-10), timeoutMs (ms, 1-300000).",
  "Kinds:",
  '- tap: target or position {x,y} (0-1); how? "double" | "right" | "long"; allowPositionFallback?',
  "- swipe: from and to {x,y} (0-1); durationMs? 300 (50-10000); target?; allowPositionFallback?",
  "- type: text (1-2000)",
  "- key: key one of back, home, recents, enter, backspace, delete, tab, escape, up, down, left, right, page_up, page_down, move_home, move_end, search, menu; modifiers? {alt?, ctrl?, shift?}",
  "- wait: ms (1-60000)",
  "- launch_app: package (such as com.example.app)",
  "- checkpoint: text (1-500)",
  "- voice: text (1-500)",
  "- wait_for_element: target",
  "- assert: target or text",
  "- game: package, moves (1-20 of {control, direction? up|down|left|right|up_left|up_right|down_left|down_right|{x,y} (-1 to 1), holdMs? 30-30000, startMs? 0-30000})",
  "- fill: target, text (max 2000)",
  "- select: target, option (1-500)",
  "- press: key (such as Enter, Escape, Ctrl+A)",
  "- scroll: direction up|down|left|right, amount? 1 (0.1-20)",
  "- open: what (app package, website address or program name)",
  "- helper: do, when?",
  "- goal: goal, doneWhen",
  "- go_to: place",
  "- photo: camera? back|front (default back), lens?",
  "- macro: macro (saved macro name or id)",
  'Example: [{"kind":"tap","target":{"role":"button","name":"Save"}},{"kind":"fill","target":{"role":"textbox","name":"Name"},"text":"Ada"},{"kind":"wait","ms":500}]',
  "Phones only: type, key, swipe, voice, game, goal, go_to, photo, launch_app. On phones select is not available; tap the list and then the entry.",
].join("\n");

/** Compact text instead of the huge step schema, so agents can write steps without paying for it. */
const MACRO_TOOL_DOCS: Readonly<Record<string, string>> = {
  save_macro: [
    "last: {device} saves what was just done on that device. last.steps is a number of latest steps to keep, or extra steps to add.",
    "Fields: name (1-100); about? (1-300); devices?; steps? or last? (give one, not both).",
    MACRO_DEVICES_DOC,
    MACRO_STEPS_DOC,
  ].join("\n"),
  update_macro: [
    "Fields: id (required); name?; about?; devices?; steps? (give at least one change).",
    MACRO_DEVICES_DOC,
    MACRO_STEPS_DOC,
  ].join("\n"),
  import_macro: [
    "Fields: id (letters, digits, _ or -); name; createdBy (an agent name); schemaVersion? 1 or 2; about?; changedBy?; devices?; steps.",
    'Example: {"id":"shop","name":"Order","createdBy":"claude-code","steps":[{"kind":"tap","target":{"role":"button","name":"Save"}}]}',
    MACRO_DEVICES_DOC,
    MACRO_STEPS_DOC,
  ].join("\n"),
  rehearsal_record: [
    "Fields: name (1-100), steps (rescue keyboard steps).",
    MACRO_STEPS_DOC,
  ].join("\n"),
};

/** Answers more_tools: every other tool by name, or a few of them in full. */
export function moreToolsText(names: readonly string[] | undefined): string {
  if (names === undefined) {
    const others = ACTIONS.filter((action) => !Object.hasOwn(CORE, action.id));
    const groups = Object.entries(GROUPS).flatMap(([permission, title]) => {
      const ids = others.filter((action) => action.permission === permission).map((action) => action.id);
      return ids.length === 0 ? [] : [`${title}: ${ids.join(", ")}`];
    });
    return [...groups, "Ask for the names you need to see how they work, then run them with use_tool."].join("\n");
  }
  return names
    .map((name) => {
      const action = ACTIONS.find((item) => item.id === name);
      if (action === undefined) return `${name}: there is no such tool.`;
      const doc = MACRO_TOOL_DOCS[name];
      return `${name}: ${action.description}\n${doc ?? JSON.stringify(schemaOf(action))}`;
    })
    .join("\n\n");
}

/** Width and height from a JPEG's own header. */
function jpegSize(data: Buffer): { readonly width: number; readonly height: number } | undefined {
  for (let at = 2; at + 9 < data.length && data[at] === 0xff; at += 2 + data.readUInt16BE(at + 2)) {
    const marker = data[at + 1] ?? 0;
    if (marker >= 0xc0 && marker <= 0xc3) return { width: data.readUInt16BE(at + 7), height: data.readUInt16BE(at + 5) };
  }
  return undefined;
}

/** Estimates what an answer costs the agent. */
export function resultTokens(result: CallToolResult): number {
  return result.content.reduce((sum, part) => {
    if (part.type === "text") return sum + textTokens(part.text.length);
    if (part.type !== "image") return sum;
    const size = jpegSize(Buffer.from(part.data.slice(0, 40_000), "base64"));
    return sum + (size === undefined ? 0 : pictureTokens(size.width, size.height));
  }, 0);
}
