import type { Point } from "../../shared/geometry.js";
import { frontPackage } from "../adapters/maps.js";
import { deviceSizeOf, type UiNode } from "../ui-tree.js";

/** The most choices a small local model is shown in one step. */
export const MAX_CHOICES = 60;
/** Element labels are cut at this many characters. */
export const MAX_LABEL = 80;

const FIXED_CHOICES = 5;
const MAX_SCREEN_LINES = 40;
const MAX_SCREEN_LINE_LENGTH = 80;
const PASSWORD_WORDS = /(?:^|[^a-z])(?:password|passwd|pwd|passcode|passwort|kennwort|pin)(?:[^a-z]|$)/i;
const TOGGLE_KIND = /^(?:Switch|SwitchCompat|CheckBox|RadioButton|ToggleButton)$/;

/** A place on the screen a choice acts on. */
export interface ChoiceTarget {
  /** The label as shown to the model, cut at 80 characters. */
  readonly label: string;
  readonly className: string;
  readonly resourceId: string;
  readonly packageName: string;
  /** Centre in device pixels, rounded. */
  readonly center: Point;
  readonly checked: boolean | undefined;
}

/** What the caller should do for a choice. */
export type PickerAction =
  | { readonly kind: "tap"; readonly target: ChoiceTarget }
  | { readonly kind: "type"; readonly key: string; readonly value: string; readonly target: ChoiceTarget }
  | { readonly kind: "scroll"; readonly direction: "down" | "up" }
  | { readonly kind: "back" }
  | { readonly kind: "done" }
  | { readonly kind: "stuck" };

/** One numbered choice shown to the model. Its text never holds a value to type. */
export interface PickerChoice {
  readonly number: number;
  readonly text: string;
  readonly action: PickerAction;
}

/** A short stable key for a choice, for tests and the benchmark. */
export function choiceKey(choice: PickerChoice): string {
  const { action } = choice;
  switch (action.kind) {
    case "tap":
      return `tap:${action.target.label}`;
    case "type":
      return `type:${action.key}:${action.target.label}`;
    case "scroll":
      return `scroll:${action.direction}`;
    case "back":
      return "back";
    case "done":
      return "done";
    case "stuck":
      return "stuck";
  }
}

function tidy(text: string): string {
  return text
    .normalize("NFKC")
    .replaceAll(/\p{Cc}/gu, " ")
    .replaceAll(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/gu, "")
    .replaceAll(/\s+/gu, " ")
    .trim();
}

function cut(text: string, max = MAX_LABEL): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function kindOf(node: UiNode): string {
  return node.className.split(".").at(-1) ?? "View";
}

function shortId(node: UiNode): string {
  return node.resourceId.split("/").at(-1) ?? node.resourceId;
}

function ownLabel(node: UiNode): string {
  const text = tidy(node.text);
  return text === "" ? tidy(node.description) : text;
}

function isEditText(node: UiNode): boolean {
  const kind = kindOf(node);
  return kind === "EditText" || kind === "AutoCompleteTextView" || kind === "TextInputEditText";
}

export function isPasswordField(node: UiNode): boolean {
  if (node.password === true) return true;
  if (!isEditText(node)) return false;
  return [node.text, node.description, shortId(node)].some((text) => PASSWORD_WORDS.test(tidy(text)));
}

function isShown(node: UiNode, device: { readonly width: number; readonly height: number } | undefined): boolean {
  if (!node.visibleToUser) return false;
  const { left, top, right, bottom } = node.bounds;
  if (right <= left || bottom <= top) return false;
  if (device === undefined) return true;
  return right > 0 && bottom > 0 && left < device.width && top < device.height;
}

function contains(outer: UiNode, inner: UiNode): boolean {
  return (
    inner.bounds.left >= outer.bounds.left &&
    inner.bounds.right <= outer.bounds.right &&
    inner.bounds.top >= outer.bounds.top &&
    inner.bounds.bottom <= outer.bounds.bottom
  );
}

function area(node: UiNode): number {
  return (node.bounds.right - node.bounds.left) * (node.bounds.bottom - node.bounds.top);
}

function checkedOf(node: UiNode, own: readonly UiNode[]): boolean | undefined {
  if (node.checked !== undefined) return node.checked;
  const inner = own.find((other) => other !== node && contains(node, other) && other.checked !== undefined);
  return inner?.checked;
}

function isToggleNode(node: UiNode): boolean {
  return TOGGLE_KIND.test(kindOf(node)) || node.checked !== undefined;
}

function targetOf(node: UiNode, label: string, checked: boolean | undefined): ChoiceTarget {
  return {
    label: cut(label),
    className: node.className,
    resourceId: node.resourceId,
    packageName: node.packageName,
    center: {
      x: Math.round((node.bounds.left + node.bounds.right) / 2),
      y: Math.round((node.bounds.top + node.bounds.bottom) / 2),
    },
    checked,
  };
}

interface FrontScreen {
  readonly own: readonly UiNode[];
  readonly device: { readonly width: number; readonly height: number } | undefined;
  readonly order: ReadonlyMap<UiNode, number>;
}

function shownFront(nodes: readonly UiNode[]): FrontScreen {
  const device = deviceSizeOf(nodes);
  const front = frontPackage(nodes);
  const indexed = nodes
    .map((node, index) => ({ node, index }))
    .filter(({ node }) => front !== undefined && node.packageName === front && isShown(node, device));
  indexed.sort(
    (a, b) =>
      a.node.bounds.top - b.node.bounds.top ||
      a.node.bounds.left - b.node.bounds.left ||
      a.node.bounds.right - b.node.bounds.right ||
      a.node.bounds.bottom - b.node.bounds.bottom ||
      a.index - b.index,
  );
  const own = indexed.map(({ node }) => node);
  const order = new Map<UiNode, number>();
  indexed.forEach(({ node, index }) => order.set(node, index));
  return { own, device, order };
}

/**
 * Texts that are on screen but cannot be tapped: headings, status lines and field values.
 * Visible front-app elements only, never the text or hint of password fields.
 */
export function screenTexts(nodes: readonly UiNode[]): string[] {
  const { own } = shownFront(nodes);
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const node of own) {
    if (isPasswordField(node)) continue;
    if (node.clickable && !isEditText(node)) continue;
    for (const candidate of [tidy(node.text), tidy(node.description)]) {
      if (candidate === "" || seen.has(candidate)) continue;
      seen.add(candidate);
      lines.push(cut(candidate, MAX_SCREEN_LINE_LENGTH));
      if (lines.length >= MAX_SCREEN_LINES) return lines;
    }
  }
  return lines;
}

interface Positioned {
  readonly top: number;
  readonly left: number;
  readonly order: number;
  readonly entry: { readonly text: string; readonly action: PickerAction };
}

/**
 * Numbered choices for the screen in front: what can be tapped or typed, and the fixed steps.
 * Only the keys of allowed values are used, never the values. Password fields never get a choice.
 */
export function buildChoices(nodes: readonly UiNode[], values: Readonly<Record<string, string>> = {}): PickerChoice[] {
  const { own, device, order } = shownFront(nodes);
  const ownLabels = new Map<UiNode, string>();
  for (const node of own) ownLabels.set(node, ownLabel(node));

  const entries: Positioned[] = [];
  const seen = new Set<string>();

  const tapCandidates = own.filter((node) => node.clickable && node.enabled && !isEditText(node));
  const tapSet = new Set(tapCandidates);
  // Larger rows are handled first, so a row with the label inside it takes the place of its child.
  const byOwner = tapCandidates.toSorted(
    (a, b) => area(b) - area(a) || a.bounds.top - b.bounds.top || a.bounds.left - b.bounds.left,
  );
  const consumed = new Set<UiNode>();
  const screenArea = device === undefined ? 0 : device.width * device.height;
  const coversMost = (node: UiNode): boolean => screenArea > 0 && area(node) > screenArea * 0.6;
  const hasClickableInside = (node: UiNode): boolean =>
    tapCandidates.some((other) => other !== node && contains(node, other));
  for (const node of byOwner) {
    if (consumed.has(node)) continue;
    const big = coversMost(node);
    if (big && hasClickableInside(node)) continue;
    let label = ownLabels.get(node) ?? "";
    if (label === "" && !big) {
      const inside = own.filter((other) => other !== node && contains(node, other) && (ownLabels.get(other) ?? "") !== "");
      const source = inside.find((other) => !isToggleNode(other)) ?? inside[0];
      if (source !== undefined) label = ownLabels.get(source) ?? "";
    }
    const innerToggles = big
      ? []
      : tapCandidates.filter(
          (other) => other !== node && contains(node, other) && isToggleNode(other) && !consumed.has(other),
        );
    if (label === "") {
      const id = shortId(node).replaceAll(/[_-]/g, " ").trim();
      label = id === "" ? kindOf(node) : id;
    }
    const targetLabel = cut(label);
    // The second line of a row often says what it is, such as who a message is from.
    const others = big
      ? []
      : own.filter((other) => {
          const text = ownLabels.get(other) ?? "";
          if (other === node || text === "" || text === label || isEditText(other) || !contains(node, other)) return false;
          return !tapCandidates.some((inner) => inner !== node && contains(node, inner) && (inner === other || contains(inner, other)));
        });
    const lines = [...new Set(others.map((other) => ownLabels.get(other) ?? ""))].slice(0, 2);
    const more = lines.length === 0 ? "" : `: ${cut(lines.join(", "))}`;
    if (innerToggles.length > 0) {
      // The row and its switch are separately tappable: keep both, each with its own centre.
      const rowKey = `tap|${targetLabel}|row|${node.checked ?? ""}|${node.resourceId}|${node.bounds.left},${node.bounds.top},${node.bounds.right},${node.bounds.bottom}`;
      if (!seen.has(rowKey)) {
        seen.add(rowKey);
        entries.push({
          top: node.bounds.top,
          left: node.bounds.left,
          order: order.get(node) ?? 0,
          entry: {
            text: `tap ${targetLabel}${more} (row)`,
            action: { kind: "tap", target: targetOf(node, label, node.checked) },
          },
        });
      }
      for (const toggle of innerToggles) {
        consumed.add(toggle);
        const switchLabel = cut(`switch of ${label}`);
        const kind = kindOf(toggle);
        const checked = toggle.checked;
        const state = checked === undefined ? kind : `${kind}, ${checked ? "checked" : "unchecked"}`;
        const key = `tap|${switchLabel}|${kind}|${checked ?? ""}|${toggle.resourceId}|${toggle.bounds.left},${toggle.bounds.top},${toggle.bounds.right},${toggle.bounds.bottom}`;
        if (seen.has(key)) continue;
        seen.add(key);
        entries.push({
          top: toggle.bounds.top,
          left: toggle.bounds.left,
          order: order.get(toggle) ?? 0,
          entry: {
            text: `tap ${switchLabel} (${state})`,
            action: { kind: "tap", target: targetOf(toggle, `switch of ${label}`, checked) },
          },
        });
      }
      for (const other of tapSet) {
        if (other === node || !contains(node, other) || isToggleNode(other)) continue;
        const otherLabel = ownLabels.get(other) ?? "";
        if (otherLabel === "" || otherLabel === label) consumed.add(other);
      }
      continue;
    }
    for (const other of tapSet) {
      if (other === node || !contains(node, other) || isToggleNode(other)) continue;
      const otherLabel = ownLabels.get(other) ?? "";
      if (otherLabel === "" || otherLabel === label) consumed.add(other);
    }
    const checked = checkedOf(node, own);
    const kind = kindOf(node);
    const state = checked === undefined ? kind : `${kind}, ${checked ? "checked" : "unchecked"}`;
    const key = `tap|${targetLabel}|${kind}|${checked ?? ""}|${node.resourceId}|${node.bounds.left},${node.bounds.top},${node.bounds.right},${node.bounds.bottom}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({
      top: node.bounds.top,
      left: node.bounds.left,
      order: order.get(node) ?? 0,
      entry: {
        text: `tap ${targetLabel}${more} (${state})`,
        action: { kind: "tap", target: targetOf(node, label, checked) },
      },
    });
  }

  const fields = own.filter((node) => node.enabled && isEditText(node) && !isPasswordField(node));
  const seenFields = new Set<string>();
  for (const field of fields) {
    const fieldKey = `${field.resourceId}|${field.bounds.left},${field.bounds.top},${field.bounds.right},${field.bounds.bottom}`;
    if (seenFields.has(fieldKey)) continue;
    seenFields.add(fieldKey);
    const description = tidy(field.description);
    const text = tidy(field.text);
    const id = shortId(field).replaceAll(/[_-]/g, " ").trim();
    const fieldLabel = description !== "" ? description : text !== "" ? text : id !== "" ? id : "field";
    const target = targetOf(field, fieldLabel, field.checked);
    for (const [key, value] of Object.entries(values)) {
      if (key === "") continue;
      const typeKey = `type|${key}|${fieldKey}`;
      if (seen.has(typeKey)) continue;
      seen.add(typeKey);
      entries.push({
        top: field.bounds.top,
        left: field.bounds.left,
        order: order.get(field) ?? 0,
        entry: {
          text: `type ${cut(key)} into ${cut(fieldLabel)}`,
          action: { kind: "type", key, value, target },
        },
      });
    }
  }

  entries.sort((a, b) => a.top - b.top || a.left - b.left || a.order - b.order);
  const dynamic = entries.slice(0, MAX_CHOICES - FIXED_CHOICES);
  const fixed: Array<{ readonly text: string; readonly action: PickerAction }> = [
    { text: "scroll down", action: { kind: "scroll", direction: "down" } },
    { text: "scroll up", action: { kind: "scroll", direction: "up" } },
    { text: "back", action: { kind: "back" } },
    { text: "done", action: { kind: "done" } },
    { text: "stuck", action: { kind: "stuck" } },
  ];
  return [...dynamic.map(({ entry }) => entry), ...fixed]
    .slice(0, MAX_CHOICES)
    .map((entry, index) => ({ number: index + 1, text: entry.text, action: entry.action }));
}
