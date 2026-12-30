import { mapPoint, type Point, type Size } from "../../../shared/geometry.js";
import { AndroidKey } from "../../../shared/screen.js";
import type { ListedElement } from "../../agents/listed.js";
import { AGENT_KEYS, type ScrollAmount, type ScrollDirection } from "../../agents/gestures.js";
import { isSecretField, tidy, type Item } from "../browser/snapshot.js";
import { isInteresting, type UiNode } from "../../ui-tree.js";

/** One useful element of a screen listing, with its centre in the picture's pixels. */
export interface UiTreeElement {
  readonly index: number;
  readonly text: string;
  readonly desc: string;
  readonly id: string;
  readonly class: string;
  readonly center: Point;
  readonly flags: readonly string[];
}

function uiTreeElementFlags(node: UiNode): string[] {
  return [
    node.clickable ? "clickable" : "",
    node.scrollable ? "scrollable" : "",
    node.focused ? "focused" : "",
    node.checked === true ? "checked" : node.checked === false ? "unchecked" : "",
    node.enabled ? "" : "disabled",
  ].filter((flag) => flag !== "");
}

/** Builds the JSON elements matching the numbered screen listing, in the same order and limits. */
export function uiTreeElementsFrom(nodes: readonly UiNode[], deviceSize: Size, centres: readonly Point[]): UiTreeElement[] {
  const elements: UiTreeElement[] = [];
  for (const [i, node] of nodes.filter((candidate) => isInteresting(candidate, deviceSize)).entries()) {
    const center = centres[i];
    if (center === undefined) break;
    elements.push({
      index: i + 1,
      text: node.text,
      desc: node.description,
      id: node.resourceId,
      class: node.className,
      center,
      flags: uiTreeElementFlags(node),
    });
  }
  return elements;
}

/** The listed form of every element, for finding one again later. */
export function listedElementsOf(nodes: readonly UiNode[], deviceSize: Size, shot: Size): ListedElement[] {
  return nodes
    .filter((node) => isInteresting(node, deviceSize))
    .map((node) =>
      listedOf(node, mapPoint({ x: (node.bounds.left + node.bounds.right) / 2, y: (node.bounds.top + node.bounds.bottom) / 2 }, deviceSize, shot)),
    );
}

export interface NodeFacts {
  readonly role: string;
  readonly name: string;
  readonly value?: string;
  readonly field: boolean;
  /** A password or similar field, from the node itself. */
  readonly secret: boolean;
  /** A secret field whose value is visible on the screen, so pictures must be refused. */
  readonly exposed: boolean;
  readonly states: readonly string[];
}

export function nodeRole(node: UiNode): string {
  const kind = node.className.split(".").at(-1) ?? "";
  if (/EditText|AutoCompleteTextView|TextInputEditText/.test(kind)) return "textbox";
  if (/ImageButton|Button/.test(kind)) return "button";
  if (/CheckBox/.test(kind)) return "checkbox";
  if (/RadioButton/.test(kind)) return "radio";
  if (/Switch|ToggleButton/.test(kind)) return "switch";
  if (/SeekBar|Slider/.test(kind)) return "slider";
  if (/TextView/.test(kind)) return node.clickable ? "button" : "text";
  if (/ImageView/.test(kind)) return node.clickable ? "button" : "image";
  if (/ScrollView|RecyclerView|ListView|GridView/.test(kind)) return "list";
  if (node.clickable) return "button";
  if (node.scrollable) return "list";
  return "view";
}

function shortId(resourceId: string): string {
  return resourceId.split("/").at(-1) ?? "";
}

export function nodeName(node: UiNode): string {
  const text = tidy(node.text);
  const desc = tidy(node.description);
  const id = tidy(shortId(node.resourceId));
  const role = nodeRole(node);
  if (role === "textbox" || role === "checkbox" || role === "radio" || role === "switch" || role === "slider") {
    return desc || id || text;
  }
  return text || desc || id;
}

export function factsOf(node: UiNode): NodeFacts {
  const role = nodeRole(node);
  const field = role === "textbox";
  const name = nodeName(node);
  const text = tidy(node.text);
  const secret = node.password === true || (field && isSecretField({ name: node.resourceId, id: node.resourceId, placeholder: node.description }, name));
  const states: string[] = [];
  if (!node.enabled) states.push("disabled");
  if (node.focused) states.push("focused");
  if (node.checked === true) states.push("checked");
  else if (node.checked === false) states.push("unchecked");
  if (node.scrollable) states.push("scrollable");
  const value = !secret && field && text !== "" && text !== name ? text : undefined;
  return {
    role,
    name,
    ...(value === undefined ? {} : { value }),
    field,
    secret,
    exposed: secret && node.password !== true && text !== "",
    states,
  };
}

/** Identity that keeps a number while the element lives. The text can change (a value, a clock) without a new number. */
export function nodeKey(node: UiNode): string {
  return [
    node.packageName,
    node.className,
    node.resourceId,
    node.description,
    node.bounds.left,
    node.bounds.top,
    node.bounds.right,
    node.bounds.bottom,
  ].join("\u0000");
}

export function itemOf(ref: number, facts: NodeFacts, secret: boolean): Item {
  const value = facts.value;
  return {
    ref,
    role: facts.role,
    name: facts.name,
    ...(value === undefined || secret ? {} : { value }),
    ...(secret ? { secret: true } : {}),
    ...(secret && facts.exposed ? { exposed: true } : {}),
    states: facts.states,
    frameId: "",
    loaderId: "",
    node: 0,
  };
}

export function listedOf(node: UiNode, center: Point): ListedElement {
  return { text: node.text, desc: node.description, id: node.resourceId, class: node.className, center };
}

/**
 * A screen's structure without text values in fields, bounds or checked state, so typing in a
 * field or a clock doesn't look like a new page. A screen that changes its elements, its texts
 * or its app does.
 */
export function pageSignature(nodes: readonly UiNode[]): string {
  return nodes
    .filter((node) => node.visibleToUser)
    .map((node) => {
      const field = /EditText|AutoCompleteTextView|TextInputEditText/.test(node.className);
      return `${node.packageName}\u0001${node.className}\u0001${node.resourceId}\u0001${node.description}\u0001${field ? "" : node.text}`;
    })
    .join("\n");
}

const KEY_ALIASES: Readonly<Record<string, keyof typeof AGENT_KEYS | "space">> = {
  back: "back",
  home: "home",
  recents: "recents",
  recent: "recents",
  app_switch: "recents",
  appswitch: "recents",
  enter: "enter",
  return: "enter",
  backspace: "backspace",
  delete: "delete",
  forward_delete: "delete",
  forwarddel: "delete",
  tab: "tab",
  escape: "escape",
  esc: "escape",
  up: "up",
  arrow_up: "up",
  arrowup: "up",
  down: "down",
  arrow_down: "down",
  arrowdown: "down",
  left: "left",
  arrow_left: "left",
  arrowleft: "left",
  right: "right",
  arrow_right: "right",
  arrowright: "right",
  page_up: "page_up",
  pageup: "page_up",
  page_down: "page_down",
  pagedown: "page_down",
  move_home: "move_home",
  movehome: "move_home",
  move_end: "move_end",
  moveend: "move_end",
  search: "search",
  menu: "menu",
  space: "space",
};

export function parseAndroidKey(raw: string): number | undefined {
  const name = raw.trim().toLowerCase().replaceAll(/[\s-]+/g, "_");
  const alias = KEY_ALIASES[name];
  if (alias === undefined) return undefined;
  if (alias === "space") return AndroidKey.space;
  return AGENT_KEYS[alias];
}

/** Turns the contract's scroll vector into Android's direction and amount. Positive y shows what is below. */
export function scrollFromBy(by: Point, screen: Size): { readonly direction: ScrollDirection; readonly amount: ScrollAmount } {
  const horizontal = Math.abs(by.x) > Math.abs(by.y);
  const distance = horizontal ? Math.abs(by.x) : Math.abs(by.y);
  const extent = horizontal ? screen.width : screen.height;
  const amount: ScrollAmount = distance >= extent * 0.5 ? "page" : "small";
  if (horizontal) {
    return { direction: by.x >= 0 ? "right" : "left", amount };
  }
  return { direction: by.y >= 0 ? "down" : "up", amount };
}
