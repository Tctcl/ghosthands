import type { Element } from "../contract.js";

/** A node of Accessibility.getFullAXTree, as far as it is used. */
export interface AxNode {
  readonly nodeId: string;
  readonly ignored?: boolean;
  readonly role?: { readonly value?: unknown };
  readonly name?: { readonly value?: unknown };
  readonly value?: { readonly value?: unknown };
  readonly properties?: readonly { readonly name: string; readonly value?: { readonly value?: unknown } }[];
  readonly childIds?: readonly string[];
  readonly backendDOMNodeId?: number;
}

/** One thing on the page that can be read or used. */
export interface Item {
  readonly ref: number;
  readonly role: string;
  readonly name: string;
  readonly value?: string;
  /** How long the value really is, when it was cut. Never for a secret field. */
  readonly length?: number;
  readonly secret?: boolean;
  /** A secret field that shows what is in it, such as a card number. */
  readonly exposed?: boolean;
  /** Where a link leads, when known. */
  readonly address?: string;
  readonly states: readonly string[];
  readonly frameId: string;
  readonly loaderId: string;
  readonly node: number;
}

export interface Found {
  readonly role: string;
  readonly name: string;
  readonly value?: string;
  readonly length?: number;
  readonly address?: string;
  readonly states: readonly string[];
  readonly node: number;
  /** Set for a frame, whose own content belongs here. */
  readonly frame?: true;
}

/** Things with a name of their own. What is inside them is already part of that name. */
const WHOLE = new Set([
  "button", "link", "textbox", "searchbox", "combobox", "checkbox", "radio", "switch", "slider", "spinbutton", "tab", "menuitem",
  "menuitemcheckbox", "menuitemradio", "option", "treeitem", "heading", "image", "progressbar", "meter", "DisclosureTriangle",
  "PopUpButton", "ToggleButton", "Date", "DateTime", "InputTime", "ColorWell",
]);
/** What a user types into or picks from, where a value can be secret. */
export const FIELDS: ReadonlySet<string> = new Set(["textbox", "searchbox", "combobox", "spinbutton"]);
/** They can be used even without a name. */
const NAMELESS = new Set([...FIELDS, "button", "link", "checkbox", "radio", "switch", "slider", "canvas", "Canvas"]);
const STATES = ["disabled", "checked", "pressed", "selected", "expanded", "readonly", "required", "invalid"] as const;
const MAX_NAME = 200;

const oneLine = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value).replaceAll(/\s+/gu, " ").trim() : "");

export const tidy = (value: unknown): string => oneLine(value).slice(0, MAX_NAME);

/** What a field holds, cut like a name, with its real length when something is missing. */
export function valueOf(value: unknown): { readonly value?: string; readonly length?: number } {
  const whole = oneLine(value);
  if (whole === "") return {};
  return whole.length <= MAX_NAME ? { value: whole } : { value: whole.slice(0, MAX_NAME), length: whole.length };
}

export function describeAx(node: AxNode): Omit<Found, "node" | "frame"> {
  const role = tidy(node.role?.value);
  const states = STATES.filter((name) => {
    const value = node.properties?.find((property) => property.name === name)?.value?.value;
    return value === true || value === "true" || value === "mixed";
  });
  const rawAddress = node.properties?.find((property) => property.name === "url")?.value?.value;
  const address = typeof rawAddress === "string" && rawAddress !== "" ? rawAddress.slice(0, 4_000) : undefined;
  return { role: role === "StaticText" ? "text" : role, name: tidy(node.name?.value), states, ...valueOf(node.value?.value), ...(address === undefined ? {} : { address }) };
}

/** The tree in reading order, with only what can be read or used. */
export function flatten(nodes: readonly AxNode[]): Found[] {
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const found: Found[] = [];
  const labels = new Set<Found>();
  const inLabel = new Set<string>();
  // A stack instead of recursion: some pages are nested thousands of levels deep.
  const children = new Set(nodes.flatMap((node) => node.childIds ?? []));
  const stack = nodes.filter((node) => !children.has(node.nodeId)).toReversed();
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) break;
    const { role, name, ...rest } = describeAx(node);
    const whole = WHOLE.has(role) && (name !== "" || NAMELESS.has(role));
    const shown = node.ignored !== true && node.backendDOMNodeId !== undefined;
    if (shown && node.backendDOMNodeId !== undefined) {
      if (role === "Iframe") found.push({ role, name, ...rest, node: node.backendDOMNodeId, frame: true });
      else if (whole || (role === "text" && name !== "") || role === "Canvas") {
        const item = { role: role.charAt(0).toLowerCase() + role.slice(1), name, ...rest, node: node.backendDOMNodeId };
        found.push(item);
        if (role === "text" && inLabel.has(node.nodeId)) labels.add(item);
      }
    }
    // The options of a list are worth knowing, the text inside a field is its value.
    if (shown && whole && role !== "combobox" && role !== "PopUpButton") continue;
    for (const id of (node.childIds ?? []).toReversed()) {
      const child = byId.get(id);
      if (child === undefined) continue;
      if (role === "combobox" && tidy(child.role?.value) === "StaticText") continue;
      if (role === "LabelText" || inLabel.has(node.nodeId)) inLabel.add(id);
      stack.push(child);
    }
  }
  // A field already has the words of its label as its name.
  const names = new Set(found.filter((item) => item.role !== "text").map((item) => item.name));
  return found.filter((item) => !labels.has(item) || !names.has(item.name));
}

const SECRET_COMPLETE = /(?:^|\s)(?:cc-|current-password|new-password|one-time-code)/;
const SECRET_NAME = /passw|passcode|passphrase|kennwort|\bpin\b|card.?(?:number|no\b)|cardnum|kartennummer|cvc|cvv|security.?code|prüfnummer|\biban\b/iu;

/** Whether a field holds a password, a code or a card number. The browser itself only hides passwords. */
export function isSecretField(attributes: Readonly<Record<string, string>>, name: string): boolean {
  if (attributes["type"]?.toLowerCase() === "password") return true;
  if (SECRET_COMPLETE.test(attributes["autocomplete"]?.toLowerCase() ?? "")) return true;
  return [name, attributes["name"], attributes["id"], attributes["placeholder"]].some((text) => text !== undefined && SECRET_NAME.test(text));
}

/** Everything from the page is quoted, so no text on it can look like a line of its own. */
export function lineOf(item: Item): string {
  const states = [...(item.secret === true ? ["secret"] : []), ...item.states];
  return [
    `${item.ref} ${item.role}`,
    ...(item.name === "" ? [] : [JSON.stringify(item.name)]),
    ...(item.value === undefined || item.secret === true ? [] : [`= ${JSON.stringify(item.value)}${item.length === undefined ? "" : ` (cut, ${item.length} characters)`}`]),
    ...(states.length === 0 ? [] : [`(${states.join(", ")})`]),
  ].join(" ");
}

export function elementOf(item: Item): Element {
  return {
    ref: item.ref,
    role: item.role,
    name: item.name,
    ...(item.secret === true ? { secret: true } : item.value === undefined ? {} : { value: item.value }),
    ...(item.address === undefined ? {} : { address: item.address }),
  };
}

/** What an answer may hold. About 600 tokens are enough to see what kind of page it is. */
const SHORT = { lines: 60, text: 2_200 } as const;
const WHOLE_PAGE = { lines: Infinity, text: 40_000 } as const;
/** One more than a helper gets, so it can say that something is missing. */
const FOR_HELPER = { lines: 5_001, text: Infinity } as const;

export type Whole = boolean | "helper";

/** The first lines that fit. */
export function cut(items: readonly Item[], whole: Whole = false): { readonly shown: readonly Item[]; readonly missing: number } {
  const limit = whole === "helper" ? FOR_HELPER : whole ? WHOLE_PAGE : SHORT;
  let length = 0;
  let count = 0;
  for (const item of items) {
    length += lineOf(item).length + 1;
    if (count === limit.lines || length > limit.text) break;
    count += 1;
  }
  return { shown: items.slice(0, count), missing: items.length - count };
}

const more = (missing: number, whole: Whole): string[] =>
  missing === 0 ? [] : [`… ${missing} more. Look with find to search them${whole ? "" : ", or with all to list them"}.`];

export interface Listed {
  readonly text: string;
  readonly shown: readonly Item[];
  /** How long it would be without the limit. */
  readonly length: number;
}

const lengthOf = (items: readonly Item[]): number => items.reduce((sum, item) => sum + lineOf(item).length + 1, 0);

export function fullText(items: readonly Item[], whole: Whole = false): Listed {
  const { shown, missing } = cut(items, whole);
  return { text: [...shown.map(lineOf), ...more(missing, whole)].join("\n"), shown, length: lengthOf(items) };
}

/** What is new, different or gone since the agent last looked. */
export function changesText(before: ReadonlyMap<number, string>, items: readonly Item[], whole: Whole = false): Listed {
  const changed = items.filter((item) => before.get(item.ref) !== lineOf(item));
  const now = new Set(items.map((item) => item.ref));
  const gone = [...before.keys()].filter((ref) => !now.has(ref));
  const { shown, missing } = cut(changed, whole);
  const lines = [...shown.map(lineOf), ...more(missing, whole)];
  const goneLine = gone.length === 0 ? "" : `gone: ${ranges(gone)}`;
  if (goneLine !== "") lines.push(goneLine);
  return { text: lines.length === 0 ? "Nothing changed." : lines.join("\n"), shown, length: lengthOf(changed) + goneLine.length };
}

/** 4, 7-9 */
export function ranges(numbers: readonly number[]): string {
  const parts: [number, number][] = [];
  for (const number of numbers.toSorted((a, b) => a - b)) {
    const last = parts.at(-1);
    if (last !== undefined && number === last[1] + 1) last[1] = number;
    else parts.push([number, number]);
  }
  return parts.map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`)).join(", ");
}

const AROUND = 10;

/** The nearest other names of everything there is, also what a search or a short answer left out. Never what is in a field. */
export function namesAround(all: readonly Pick<Item, "ref" | "name">[], ref: number | undefined): string[] {
  const at = Math.max(0, all.findIndex((item) => item.ref === ref));
  return all
    .slice(Math.max(0, at - AROUND), at + AROUND + 1)
    .filter((item) => item.ref !== ref && item.name !== "")
    .map(({ name }) => name);
}
