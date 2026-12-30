import type { MacroTarget, NormalizedPoint } from "../../shared/macros.js";
import type { Size } from "../../shared/geometry.js";
import type { MacroElement } from "./device.js";
import type { UiNode } from "../ui-tree.js";

function isCandidate(node: UiNode, device: Size): boolean {
  if (!node.visibleToUser) return false;
  const { left, top, right, bottom } = node.bounds;
  const visible = right > left && bottom > top;
  const onScreen = right > 0 && bottom > 0 && left < device.width && top < device.height;
  return visible && onScreen;
}

function hasSelector(target: MacroTarget): boolean {
  return (
    target.resourceId !== undefined ||
    target.text !== undefined ||
    target.desc !== undefined ||
    target.className !== undefined
  );
}

/** True when every field set on the target equals the matching field of the node. */
export function targetMatches(target: MacroTarget, node: UiNode): boolean {
  if (!hasSelector(target)) return false;
  if (target.resourceId !== undefined && node.resourceId !== target.resourceId) return false;
  if (target.text !== undefined && node.text !== target.text) return false;
  if (target.desc !== undefined && node.description !== target.desc) return false;
  if (target.className !== undefined && node.className !== target.className) return false;
  return true;
}

/** Finds the first visible, on-screen node matching every target field. */
export function findTarget(target: MacroTarget, nodes: readonly UiNode[], device: Size): UiNode | undefined {
  return nodes.find((node) => isCandidate(node, device) && targetMatches(target, node));
}

const PRESSABLE_ROLES: ReadonlySet<string> = new Set([
  "button",
  "link",
  "textbox",
  "searchbox",
  "combobox",
  "checkbox",
  "radio",
  "switch",
  "slider",
  "tab",
  "option",
  "listbox",
  "treeitem",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "disclosuretriangle",
  "popupbutton",
  "spinner",
  "imagebutton",
]);

/** True when this role is something a person can press, such as a button, link or field. */
export function isPressableRole(role: string): boolean {
  return PRESSABLE_ROLES.has(role.toLowerCase());
}

function normalizeText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function nameMatches(target: string, element: string): boolean {
  return target === element || normalizeText(target) === normalizeText(element);
}

/** True when every field set on the target matches the element. */
export function elementMatchesTarget(target: MacroTarget, element: MacroElement): boolean {
  if (target.resourceId !== undefined && element.resourceId !== target.resourceId) return false;
  if (target.text !== undefined && element.text !== target.text) return false;
  if (target.desc !== undefined && element.desc !== target.desc) return false;
  if (target.className !== undefined && element.className !== target.className) return false;
  if (target.role !== undefined && element.role !== target.role) return false;
  if (target.name !== undefined) {
    const named =
      nameMatches(target.name, element.name) ||
      (element.text !== undefined && nameMatches(target.name, element.text)) ||
      (element.desc !== undefined && nameMatches(target.name, element.desc));
    if (!named) return false;
  }
  return true;
}

/** What a target looked up by role and name means for one action. */
export type MacroElementMatch =
  | { readonly kind: "found"; readonly element: MacroElement }
  | { readonly kind: "missing" }
  | { readonly kind: "ambiguous"; readonly message: string };

/**
 * Finds the element a target names. Old phone selectors pick the first match, as before.
 * Several matches are narrowed by whether they can be pressed, and otherwise fail for click, fill and select.
 */
export function matchElement(
  target: MacroTarget,
  elements: readonly MacroElement[],
  action: "click" | "fill" | "select" | "none" = "none",
): MacroElementMatch {
  const matches = elements.filter((element) => elementMatchesTarget(target, element));
  if (matches.length === 0) return { kind: "missing" };
  if (matches.length === 1) return { kind: "found", element: matches[0] as MacroElement };
  const oldOnly =
    target.name === undefined &&
    target.role === undefined &&
    (target.resourceId !== undefined ||
      target.text !== undefined ||
      target.desc !== undefined ||
      target.className !== undefined);
  if (oldOnly) return { kind: "found", element: matches[0] as MacroElement };
  if (action === "none") return { kind: "found", element: matches[0] as MacroElement };
  let candidates = matches;
  const nameOnly =
    target.name !== undefined &&
    target.role === undefined &&
    target.resourceId === undefined &&
    target.text === undefined &&
    target.desc === undefined &&
    target.className === undefined;
  if (nameOnly) {
    const pressable = matches.filter((element) => isPressableRole(element.role));
    if (pressable.length > 0) candidates = pressable;
  }
  if (candidates.length === 1) return { kind: "found", element: candidates[0] as MacroElement };
  const what =
    target.name !== undefined
      ? `There are ${candidates.length} things named ${JSON.stringify(target.name)}. Add the role, or pick another name.`
      : `There are ${candidates.length} things with role ${JSON.stringify(target.role ?? "")}. Add the name, or pick another one.`;
  return { kind: "ambiguous", message: what };
}

/** The centre of a matched element, as fractions of the device screen. */
export function targetCenter(target: MacroTarget, nodes: readonly UiNode[], device: Size): NormalizedPoint | undefined {
  const node = findTarget(target, nodes, device);
  if (node === undefined || device.width <= 0 || device.height <= 0) return undefined;
  const x = (node.bounds.left + node.bounds.right) / 2 / device.width;
  const y = (node.bounds.top + node.bounds.bottom) / 2 / device.height;
  return {
    x: Math.min(1, Math.max(0, x)),
    y: Math.min(1, Math.max(0, y)),
  };
}

/** Picks the most specific selector for a node, or undefined when it has no identifying field. */
export function targetFromNode(node: UiNode): MacroTarget | undefined {
  const resourceId = node.resourceId.trim();
  if (resourceId !== "") return { resourceId };
  const desc = node.description.trim();
  if (desc !== "") return { desc };
  const text = node.text.trim();
  if (text !== "") return { text };
  const className = node.className.trim();
  if (className !== "") return { className };
  return undefined;
}

function area(node: UiNode): number {
  return Math.max(0, node.bounds.right - node.bounds.left) * Math.max(0, node.bounds.bottom - node.bounds.top);
}

function contains(node: UiNode, x: number, y: number): boolean {
  const { left, top, right, bottom } = node.bounds;
  return x >= left && x < right && y >= top && y < bottom;
}

/**
 * The selector for the element under a point, for the recorder. Prefers a clickable
 * element and the smallest bounds when several contain the point.
 */
export function targetAt(nodes: readonly UiNode[], device: Size, point: NormalizedPoint): MacroTarget | undefined {
  const x = point.x * device.width;
  const y = point.y * device.height;
  const containing = nodes.filter((node) => isCandidate(node, device) && contains(node, x, y));
  if (containing.length === 0) return undefined;
  const clickable = containing.filter((node) => node.clickable);
  const pool = clickable.length > 0 ? clickable : containing;
  const sorted = [...pool].toSorted((a, b) => area(a) - area(b));
  for (const node of sorted) {
    const target = targetFromNode(node);
    if (target !== undefined) return target;
  }
  return undefined;
}
