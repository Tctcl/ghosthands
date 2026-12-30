import type { PageNode } from "../../../src/shared/extension-protocol.js";
import { FIELDS, isSecretField } from "../../../src/main/drivers/browser/snapshot.js";
import { tidy } from "./pure.js";

/** Roles that Chrome's snapshot keeps as one thing, with their children part of their name. */
const WHOLE: ReadonlySet<string> = new Set([
  "button", "link", "textbox", "searchbox", "combobox", "checkbox", "radio", "switch", "slider", "spinbutton", "tab", "menuitem",
  "menuitemcheckbox", "menuitemradio", "option", "treeitem", "heading", "image", "progressbar", "meter", "DisclosureTriangle",
  "PopUpButton", "ToggleButton", "Date", "DateTime", "InputTime", "ColorWell",
]);

/** They can be used even without a name. */
const NAMELESS: ReadonlySet<string> = new Set([...FIELDS, "button", "link", "checkbox", "radio", "switch", "slider", "canvas", "Canvas"]);

/** ARIA roles whose name comes from their contents when nothing else names them. */
const NAME_FROM_CONTENT: ReadonlySet<string> = new Set([
  "button", "link", "heading", "option", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "treeitem",
  "checkbox", "radio", "switch", "DisclosureTriangle", "PopUpButton", "ToggleButton",
]);

const SKIP_TAGS: ReadonlySet<string> = new Set([
  "script", "style", "noscript", "template", "head", "meta", "link", "title", "base", "param", "source", "track", "datalist",
]);

const DISABLE_TAGS: ReadonlySet<string> = new Set(["button", "input", "select", "textarea", "option", "optgroup", "fieldset"]);
const CHECK_ROLES: ReadonlySet<string> = new Set(["checkbox", "radio", "switch", "menuitemcheckbox", "menuitemradio", "treeitem"]);
const PRESS_ROLES: ReadonlySet<string> = new Set(["button", "ToggleButton"]);
const SELECTABLE_ROLES: ReadonlySet<string> = new Set(["option", "tab", "treeitem", "menuitem", "menuitemcheckbox", "menuitemradio", "gridcell", "row"]);
const READONLY_ROLES: ReadonlySet<string> = new Set([...FIELDS, "slider", "listbox"]);
const REQUIRED_ROLES: ReadonlySet<string> = new Set([...FIELDS, "checkbox", "radio", "switch", "listbox"]);
const CHECK_OPTIONS = { checkOpacity: true, checkVisibilityCSS: true } as const;

/** Keys stay the same while the node lives, and a field that was secret once stays secret. */
export class KeyBook {
  private readonly keys = new WeakMap<Node, number>();
  private readonly nodes = new Map<number, WeakRef<Node>>();
  private readonly secrets = new WeakSet<Element>();
  private next = 1;

  keyOf(node: Node): number {
    const known = this.keys.get(node);
    if (known !== undefined) return known;
    const key = this.next;
    this.next += 1;
    this.keys.set(node, key);
    this.nodes.set(key, new WeakRef(node));
    return key;
  }

  nodeOf(key: number): Node | undefined {
    const ref = this.nodes.get(key);
    const node = ref?.deref();
    if (node === undefined || this.keys.get(node) !== key) return undefined;
    return node;
  }

  isSecret(el: Element, name: string): boolean {
    if (this.secrets.has(el)) return true;
    const attributes: Record<string, string> = {};
    for (const key of ["type", "autocomplete", "name", "id", "placeholder"]) {
      const value = el.getAttribute(key);
      if (value !== null) attributes[key] = value;
    }
    if (!isSecretField(attributes, name)) return false;
    this.secrets.add(el);
    return true;
  }
}

type StyleMap = Map<Element, CSSStyleDeclaration>;

const styleOf = (el: Element, styles?: StyleMap): CSSStyleDeclaration => {
  const known = styles?.get(el);
  if (known !== undefined) return known;
  const view = el.ownerDocument.defaultView ?? globalThis;
  const style = view.getComputedStyle(el);
  styles?.set(el, style);
  return style;
};

const tagOf = (el: Element): string => (el.localName === null ? "" : el.localName.toLowerCase());

const isAriaHidden = (el: Element): boolean => (el.getAttribute("aria-hidden") ?? "").trim().toLowerCase() === "true";

const CURSOR = '[id*="ghosthands" i], [class*="ghosthands" i], [class~="agent-cursor" i], [data-ghosthands], [data-ghosthands-cursor]';

/** The cursor the extension draws for the agent must never be seen as page content. */
export function isGhosthandsCursor(el: Element): boolean {
  // One question to the browser, because this is asked for every element of the page.
  return tagOf(el).includes("ghosthands") || el.matches(CURSOR);
}

const styleShown = (style: CSSStyleDeclaration): boolean =>
  style.display !== "none" &&
  style.visibility !== "hidden" &&
  style.visibility !== "collapse" &&
  Number(style.opacity) !== 0 &&
  style.getPropertyValue("content-visibility") !== "hidden";

const visibilityOf = (el: Element): boolean | undefined => {
  const check = Reflect.get(el, "checkVisibility") as ((options?: Record<string, boolean>) => boolean) | undefined;
  if (typeof check !== "function") return undefined;
  try {
    return check.call(el, CHECK_OPTIONS) === true;
  } catch {
    return undefined;
  }
};

const hasBox = (el: Element, styles: StyleMap): boolean => {
  if (tagOf(el) === "option") return true;
  const html = el as HTMLElement;
  if (typeof html.offsetWidth === "number" && html.offsetWidth > 0 && html.offsetHeight > 0) return true;
  for (const rect of el.getClientRects()) if (rect.width > 0 && rect.height > 0) return true;
  if (styleOf(el, styles).display === "contents") {
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(el);
    for (const rect of range.getClientRects()) if (rect.width > 0 && rect.height > 0) return true;
  }
  return false;
};

const composedChildren = (node: Node): Node[] => {
  if (node.nodeType === 1) {
    const el = node as Element;
    const tag = tagOf(el);
    if (tag === "iframe" || tag === "frame") {
      try {
        const frameDoc = Reflect.get(el, "contentDocument") as Document | null;
        if (frameDoc !== null && frameDoc.documentElement !== null) return [frameDoc.documentElement];
      } catch {
        return [];
      }
      return [];
    }
    const shadow = Reflect.get(el, "shadowRoot") as ShadowRoot | null;
    if (shadow !== null) return Array.from(shadow.childNodes);
    if (tag === "slot") {
      const assigned = Reflect.get(el, "assignedNodes") as ((options: { flatten: boolean }) => Node[]) | undefined;
      if (typeof assigned === "function") {
        try {
          const nodes = assigned.call(el, { flatten: true });
          if (nodes.length > 0) return nodes;
        } catch {
          // A slot from another tree: use its fallback children.
        }
      }
    }
  }
  return Array.from(node.childNodes);
};

const closestAncestor = (node: Node, test: (el: Element) => boolean): Element | undefined => {
  let at: Node | null = node.parentNode;
  while (at !== null) {
    if (at.nodeType === 1 && test(at as Element)) return at as Element;
    const parent: Node | null = at.parentNode;
    if (parent !== null) {
      at = parent;
      continue;
    }
    const host = Reflect.get(at, "host") as Node | null | undefined;
    at = host ?? null;
  }
  return undefined;
};

const boolProp = (el: Element, name: string): boolean => Reflect.get(el, name) === true;

const rawValue = (el: Element, name: string): unknown => Reflect.get(el, name);

const labelsOf = (el: Element): Element[] => {
  const labels = Reflect.get(el, "labels") as ArrayLike<Element> | null | undefined;
  if (labels !== null && labels !== undefined) return Array.from(labels);
  return [];
};

export const deepActiveElement = (doc: Document): Element | null => {
  let active: Element | null = doc.activeElement;
  for (let guard = 0; guard < 30 && active !== null; guard += 1) {
    const shadowActive = Reflect.get(active, "shadowRoot") as ShadowRoot | null;
    if (shadowActive !== null && shadowActive.activeElement !== null) {
      active = shadowActive.activeElement;
      continue;
    }
    const tag = tagOf(active);
    if (tag === "iframe" || tag === "frame") {
      try {
        const frameDoc = Reflect.get(active, "contentDocument") as Document | null;
        if (frameDoc !== null && frameDoc.activeElement !== null && frameDoc.activeElement !== frameDoc.body) {
          active = frameDoc.activeElement;
          continue;
        }
      } catch {
        // Cross-origin frame: it has its own content script or none.
      }
    }
    break;
  }
  return active;
};

/** Concatenated text of a subtree, skipping controls and (unless asked to include it) hidden text. */
function subtreeText(root: Node, styles: StyleMap | undefined, includeHidden: boolean): string {
  let out = "";
  const stack: Node[] = [];
  const pushChildren = (node: Node): void => {
    const children = composedChildren(node);
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (child !== undefined) stack.push(child);
    }
  };
  pushChildren(root);
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) break;
    if (node.nodeType === 3) {
      out += node.nodeValue ?? "";
      continue;
    }
    if (node.nodeType !== 1) continue;
    const el = node as Element;
    const tag = tagOf(el);
    if (SKIP_TAGS.has(tag) || isGhosthandsCursor(el)) continue;
    if (!includeHidden) {
      if (isAriaHidden(el)) continue;
      if (!styleShown(styleOf(el, styles))) continue;
    }
    if (tag === "img" || tag === "area") {
      const alt = el.getAttribute("alt");
      if (alt !== null) out += ` ${alt} `;
      continue;
    }
    if (tag === "input") {
      if ((el.getAttribute("type") ?? "text").toLowerCase() === "image") {
        const alt = el.getAttribute("alt") ?? el.getAttribute("value") ?? "";
        out += ` ${alt} `;
      }
      continue;
    }
    if (tag === "select" || tag === "textarea" || tag === "button") continue;
    pushChildren(el);
  }
  return out;
}

function labelText(label: Element): string {
  // textOf in session.ts removes controls from a label before using its words.
  let out = "";
  const stack: Node[] = [];
  const push = (node: Node): void => {
    const children = composedChildren(node);
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (child !== undefined) stack.push(child);
    }
  };
  push(label);
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) break;
    if (node.nodeType === 3) {
      out += node.nodeValue ?? "";
      continue;
    }
    if (node.nodeType !== 1) continue;
    const el = node as Element;
    const tag = tagOf(el);
    if (SKIP_TAGS.has(tag) || isGhosthandsCursor(el)) continue;
    if (tag === "input" || tag === "select" || tag === "textarea" || tag === "button") continue;
    if (isAriaHidden(el)) continue;
    push(el);
  }
  return out.replaceAll(/\s+/gu, " ").trim();
}

function labelTextFor(el: Element): string {
  const id = el.getAttribute("id");
  if ((id === null || id === "") && el.parentElement?.closest("label") == null) return "";
  const labels = labelsOf(el);
  if (labels.length === 0) return "";
  const parts: string[] = [];
  for (const label of labels) {
    const text = labelText(label);
    if (text !== "") parts.push(text);
  }
  return parts.join(" ").replaceAll(/\s+/gu, " ").trim();
}

function labelledByText(el: Element, styles: StyleMap | undefined): string {
  const raw = el.getAttribute("aria-labelledby");
  if (raw === null || raw.trim() === "") return "";
  const ids = raw.trim().split(/\s+/u).filter((id) => id !== "");
  const root = el.getRootNode();
  const lookup = (id: string): Element | null => {
    const rootAny = root as Document | ShadowRoot;
    if (typeof rootAny.getElementById === "function") return rootAny.getElementById(id);
    return el.ownerDocument.getElementById(id);
  };
  const parts: string[] = [];
  for (const id of ids) {
    const target = lookup(id);
    if (target === null) continue;
    const text = subtreeText(target, styles, true).replaceAll(/\s+/gu, " ").trim();
    if (text !== "") parts.push(text);
  }
  return parts.join(" ").replaceAll(/\s+/gu, " ").trim();
}

function contentText(el: Element, styles: StyleMap | undefined): string {
  const shadow = Reflect.get(el, "shadowRoot") as ShadowRoot | null;
  if (shadow === null) {
    const only = el.firstChild;
    if (only !== null && only === el.lastChild && only.nodeType === 3) {
      return (only.nodeValue ?? "").replaceAll(/\s+/gu, " ").trim();
    }
  }
  return subtreeText(el, styles, false).replaceAll(/\s+/gu, " ").trim();
}

const explicitRole = (el: Element): string | undefined | null => {
  const raw = el.getAttribute("role");
  if (raw === null) return null;
  const token = raw.trim().split(/\s+/u)[0]?.toLowerCase();
  if (token === undefined || token === "") return null;
  if (token === "none" || token === "presentation") return undefined;
  if (token === "img") return "image";
  if (token === "statictext") return "StaticText";
  return token.slice(0, 60);
};

const inputRole = (type: string): string | undefined => {
  switch (type) {
    case "hidden":
      return undefined;
    case "button":
    case "submit":
    case "reset":
    case "image":
    case "file":
      return "button";
    case "checkbox":
      return "checkbox";
    case "radio":
      return "radio";
    case "range":
      return "slider";
    case "number":
      return "spinbutton";
    case "search":
      return "searchbox";
    case "date":
    case "month":
    case "week":
      return "Date";
    case "datetime-local":
      return "DateTime";
    case "time":
      return "InputTime";
    case "color":
      return "ColorWell";
    default:
      return "textbox";
  }
};

/** The Chrome-like role of an element. Undefined means it has no role of its own. */
function roleOf(el: Element): string | undefined {
  const explicit = explicitRole(el);
  if (explicit === undefined) return undefined;
  if (explicit !== null) return explicit;
  const tag = tagOf(el);
  switch (tag) {
    case "a":
    case "area":
      return el.hasAttribute("href") ? "link" : undefined;
    case "button":
      return "button";
    case "input": {
      const type = (el.getAttribute("type") ?? "text").toLowerCase();
      return inputRole(type);
    }
    case "textarea":
      return "textbox";
    case "select": {
      const size = Number(el.getAttribute("size") ?? "0");
      const multiple = el.hasAttribute("multiple");
      return multiple || size > 1 ? "listbox" : "combobox";
    }
    case "option":
      return "option";
    case "img":
      return "image";
    case "h1":
    case "h2":
    case "h3":
    case "h4":
    case "h5":
    case "h6":
      return "heading";
    case "progress":
      return "progressbar";
    case "meter":
      return "meter";
    case "summary":
      return "DisclosureTriangle";
    case "canvas":
      return "Canvas";
    case "iframe":
    case "frame":
    case "slot":
    case "br":
    case "wbr":
      return undefined;
    default:
      return undefined;
  }
}

function nativeName(el: Element, tag: string, styles: StyleMap | undefined): string {
  if (tag === "img" || tag === "area") {
    const alt = el.getAttribute("alt");
    if (alt !== null) return alt.replaceAll(/\s+/gu, " ").trim();
  }
  if (tag === "input") {
    const type = (el.getAttribute("type") ?? "text").toLowerCase();
    if (type === "submit") {
      const value = (el.getAttribute("value") ?? "").replaceAll(/\s+/gu, " ").trim();
      return value === "" ? "Submit" : value;
    }
    if (type === "reset") {
      const value = (el.getAttribute("value") ?? "").replaceAll(/\s+/gu, " ").trim();
      return value === "" ? "Reset" : value;
    }
    if (type === "image") {
      const alt = (el.getAttribute("alt") ?? "").replaceAll(/\s+/gu, " ").trim();
      if (alt !== "") return alt;
      return (el.getAttribute("value") ?? "").replaceAll(/\s+/gu, " ").trim();
    }
    if (type === "button") {
      return (el.getAttribute("value") ?? "").replaceAll(/\s+/gu, " ").trim();
    }
  }
  if (tag === "option") {
    const label = el.getAttribute("label");
    if (label !== null && label.trim() !== "") return label.replaceAll(/\s+/gu, " ").trim();
    return contentText(el, styles);
  }
  return "";
}

export function accessibleName(el: Element, role: string, styles?: StyleMap): string {
  const labelledby = labelledByText(el, styles);
  if (labelledby !== "") return tidy(labelledby);
  const ariaLabel = (el.getAttribute("aria-label") ?? "").replaceAll(/\s+/gu, " ").trim();
  if (ariaLabel !== "") return tidy(ariaLabel);
  const fromLabels = labelTextFor(el);
  if (fromLabels !== "") return tidy(fromLabels);
  const tag = tagOf(el);
  const native = nativeName(el, tag, styles);
  if (native !== "") return tidy(native);
  if (NAME_FROM_CONTENT.has(role)) {
    const text = contentText(el, styles);
    if (text !== "") return tidy(text);
  }
  const title = (el.getAttribute("title") ?? "").replaceAll(/\s+/gu, " ").trim();
  if (title !== "") return tidy(title);
  if (tag === "input" || tag === "textarea") {
    const placeholder = (el.getAttribute("placeholder") ?? "").replaceAll(/\s+/gu, " ").trim();
    if (placeholder !== "") return tidy(placeholder);
  }
  return "";
}

const ariaIsTrue = (el: Element, name: string): boolean => (el.getAttribute(name) ?? "").trim().toLowerCase() === "true";

function valueOf(el: Element, tag: string, role: string): string {
  if (role === "combobox" || role === "listbox") {
    const options = Reflect.get(el, "options") as ArrayLike<HTMLOptionElement> | undefined;
    if (options !== undefined) {
      for (let index = 0; index < options.length; index += 1) {
        const option = options[index];
        if (option !== undefined && Reflect.get(option, "selected") === true) {
          const label = String(Reflect.get(option, "label") ?? option.textContent ?? "").replaceAll(/\s+/gu, " ").trim();
          return label === "" ? (option.textContent ?? "").replaceAll(/\s+/gu, " ").trim() : label;
        }
      }
    }
    return "";
  }
  if (tag === "input" || tag === "textarea") {
    const type = (el.getAttribute("type") ?? "text").toLowerCase();
    if (type === "checkbox" || type === "radio") return "";
    const value = rawValue(el, "value");
    return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
  }
  if (tag === "progress" || tag === "meter") {
    const value = rawValue(el, "value");
    return typeof value === "number" || typeof value === "string" ? String(value) : "";
  }
  if (role === "textbox" && tag !== "input" && tag !== "textarea") {
    return el.textContent ?? "";
  }
  return "";
}

const inheritedDisabled = (el: Element, tag: string): boolean => {
  if (tag === "option" || tag === "optgroup") {
    let at: Element | null = el.parentElement;
    while (at !== null) {
      const t = tagOf(at);
      if ((t === "optgroup" || t === "select") && boolProp(at, "disabled")) return true;
      at = at.parentElement;
    }
    return false;
  }
  let at: Element | null = el.parentElement;
  while (at !== null) {
    if (tagOf(at) === "fieldset" && boolProp(at, "disabled")) return true;
    at = at.parentElement;
  }
  return false;
};

function statesOf(el: Element, role: string, tag: string, active: Element | null): string[] {
  const states: string[] = [];
  const disabled =
    (DISABLE_TAGS.has(tag) && (boolProp(el, "disabled") || inheritedDisabled(el, tag))) ||
    ariaIsTrue(el, "aria-disabled");
  if (disabled) states.push("disabled");

  const type = tag === "input" ? (el.getAttribute("type") ?? "text").toLowerCase() : "";
  const nativeChecked = tag === "input" && (type === "checkbox" || type === "radio") &&
    (boolProp(el, "checked") || boolProp(el, "indeterminate"));
  const ariaChecked = CHECK_ROLES.has(role) &&
    (() => {
      const value = (el.getAttribute("aria-checked") ?? "").toLowerCase();
      return value === "true" || value === "mixed";
    })();
  if (nativeChecked || ariaChecked) states.push("checked");

  const pressed = PRESS_ROLES.has(role) &&
    (() => {
      const value = (el.getAttribute("aria-pressed") ?? "").toLowerCase();
      return value === "true" || value === "mixed";
    })();
  if (pressed) states.push("pressed");

  const selected =
    (tag === "option" && boolProp(el, "selected")) ||
    (SELECTABLE_ROLES.has(role) && ariaIsTrue(el, "aria-selected"));
  if (selected) states.push("selected");

  let expanded = ariaIsTrue(el, "aria-expanded");
  if (!expanded && tag === "summary") {
    const parent = el.parentElement;
    if (parent !== null && tagOf(parent) === "details" && boolProp(parent, "open")) expanded = true;
  }
  if (expanded) states.push("expanded");

  const readonly =
    ((tag === "input" || tag === "textarea") && boolProp(el, "readOnly")) ||
    (READONLY_ROLES.has(role) && ariaIsTrue(el, "aria-readonly"));
  if (readonly) states.push("readonly");

  const required =
    ((tag === "input" || tag === "select" || tag === "textarea") && boolProp(el, "required")) ||
    (REQUIRED_ROLES.has(role) && ariaIsTrue(el, "aria-required"));
  if (required) states.push("required");

  const invalid = (el.getAttribute("aria-invalid") ?? "").trim().toLowerCase();
  if (invalid === "true" || invalid === "grammar" || invalid === "spelling") states.push("invalid");

  if (active === el) states.push("focused");
  return states;
}

interface Descriptor {
  readonly role: string;
  readonly name: string;
  readonly value?: string;
  readonly secret?: boolean;
  readonly exposed?: boolean;
  readonly address?: string;
  readonly states: string[];
}

function linkAddress(el: Element): string | undefined {
  const resolved = Reflect.get(el, "href");
  if (typeof resolved === "string" && resolved !== "") return resolved.slice(0, 4_000);
  const href = el.getAttribute("href");
  if (href === null || href === "") return undefined;
  try {
    return new URL(href, el.ownerDocument.baseURI).href.slice(0, 4_000);
  } catch {
    return href.slice(0, 4_000);
  }
}

function describeElement(el: Element, keys: KeyBook, styles: StyleMap | undefined, active: Element | null, knownRole?: string): Descriptor | undefined {
  const role = knownRole ?? roleOf(el);
  if (role === undefined) return undefined;
  const tag = tagOf(el);
  const name = accessibleName(el, role, styles);
  const states = statesOf(el, role, tag, active);
  if (FIELDS.has(role)) {
    const secret = keys.isSecret(el, name);
    if (secret) {
      const readable = valueOf(el, tag, role) !== "" && !(tag === "input" && (el as HTMLInputElement).type === "password");
      return { role, name, secret: true, ...(readable ? { exposed: true } : {}), states };
    }
    const value = tidy(valueOf(el, tag, role));
    return { role, name, ...(value === "" ? {} : { value }), states };
  }
  if (role === "combobox" || role === "listbox" || role === "slider" || role === "progressbar" || role === "meter") {
    const value = tidy(valueOf(el, tag, role));
    return { role, name, ...(value === "" ? {} : { value }), states };
  }
  if (role === "textbox" && tag !== "input" && tag !== "textarea") {
    const value = tidy(valueOf(el, tag, role));
    return { role, name, ...(value === "" ? {} : { value }), states };
  }
  const address = role === "link" ? linkAddress(el) : undefined;
  return { role, name, ...(address === undefined ? {} : { address }), states };
}

const describeText = (node: Text): Descriptor | undefined => {
  const name = tidy(node.nodeValue ?? "");
  if (name === "") return undefined;
  return { role: "StaticText", name, states: [] };
};

/** What a parent says about its texts. Undefined when each text has to be measured by itself. */
function textsShown(parent: Element, styles: StyleMap): boolean | undefined {
  const shown = visibilityOf(parent);
  if (shown === false) return false;
  if (shown === undefined && !styleShown(styleOf(parent, styles))) return false;
  const rect = parent.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? true : undefined;
}

function textVisible(node: Text, parent: Element, styles: StyleMap, parents: Map<Element, boolean | undefined>): boolean {
  if (!parents.has(parent)) parents.set(parent, textsShown(parent, styles));
  const known = parents.get(parent);
  if (known !== undefined) return known;
  const range = parent.ownerDocument.createRange();
  range.selectNodeContents(node);
  for (const part of range.getClientRects()) if (part.width > 0 && part.height > 0) return true;
  return false;
}

const isInHiddenSubtree = (el: Element): boolean => {
  let at: Element | null = el;
  while (at !== null) {
    if (isAriaHidden(at)) return true;
    const style = styleOf(at);
    if (style.display === "none" || Number(style.opacity) === 0) return true;
    const parent: Element | null = at.parentElement;
    if (parent !== null) {
      at = parent;
      continue;
    }
    const root: Node = at.getRootNode();
    const host: Element | null | undefined = root.nodeType === 11 ? (Reflect.get(root, "host") as Element | null | undefined) : undefined;
    at = host ?? null;
  }
  return false;
};

/** Reads one node fresh, for checking a key before acting on it. */
export function readNode(keys: KeyBook, node: Node): PageNode | undefined {
  const styleMap: StyleMap = new Map();
  if (!node.isConnected) return undefined;
  if (node.nodeType === 3) {
    const text = node as Text;
    const parent = text.parentElement;
    if (parent === null || isInHiddenSubtree(parent)) return undefined;
    if (closestAncestor(text, isGhosthandsCursor) !== undefined) return undefined;
    const descriptor = describeText(text);
    if (descriptor === undefined) return undefined;
    return { key: keys.keyOf(node), ...descriptor };
  }
  if (node.nodeType !== 1) return undefined;
  const el = node as Element;
  if (isGhosthandsCursor(el) || isInHiddenSubtree(el)) return undefined;
  const style = styleOf(el, styleMap);
  if (!styleShown(style)) return undefined;
  if (!hasBox(el, styleMap)) return undefined;
  const doc = el.ownerDocument;
  const descriptor = describeElement(el, keys, styleMap, deepActiveElement(doc));
  if (descriptor === undefined) return undefined;
  return { key: keys.keyOf(el), ...descriptor };
}

/** The whole page in reading order, with open shadow roots and same-origin frames walked inline. */
export function scanPage(keys: KeyBook, rootDocument: Document = document): PageNode[] {
  const styles: StyleMap = new Map();
  const parents = new Map<Element, boolean | undefined>();
  const active = deepActiveElement(rootDocument);
  interface Item {
    readonly node: Node;
    readonly descriptor: Descriptor;
  }
  const found: Item[] = [];
  const stack: Node[] = [rootDocument];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) break;
    if (node.nodeType === 9 || node.nodeType === 11) {
      const children = Array.from(node.childNodes);
      for (let index = children.length - 1; index >= 0; index -= 1) {
        const child = children[index];
        if (child !== undefined) stack.push(child);
      }
      continue;
    }
    if (node.nodeType === 3) {
      // The cursor was left out on the way down, so its texts never come here.
      const text = node as Text;
      const parent = text.parentElement;
      if (parent === null) continue;
      const descriptor = describeText(text);
      if (descriptor === undefined || !textVisible(text, parent, styles, parents)) continue;
      found.push({ node: text, descriptor });
      continue;
    }
    if (node.nodeType !== 1) continue;
    const el = node as Element;
    const tag = tagOf(el);
    if (SKIP_TAGS.has(tag) || isGhosthandsCursor(el)) continue;
    if (isAriaHidden(el)) continue;
    let visible = true;
    if (tag !== "option") {
      const quick = visibilityOf(el);
      if (quick === false) {
        const style = styleOf(el, styles);
        if (style.display === "none" || Number(style.opacity) === 0 || style.getPropertyValue("content-visibility") === "hidden") continue;
        visible = false;
      } else if (quick === undefined) {
        const style = styleOf(el, styles);
        if (style.display === "none" || Number(style.opacity) === 0 || style.getPropertyValue("content-visibility") === "hidden") continue;
        visible = style.visibility !== "hidden" && style.visibility !== "collapse";
      }
    }

    const role = roleOf(el);
    let whole = false;
    if (role !== undefined && visible) {
      if (hasBox(el, styles)) {
        const descriptor = describeElement(el, keys, styles, active, role);
        if (descriptor !== undefined) {
          const wide = WHOLE.has(descriptor.role) && (descriptor.name !== "" || NAMELESS.has(descriptor.role));
          const canvas = descriptor.role === "Canvas" && role === "Canvas";
          if (wide || canvas) {
            found.push({ node: el, descriptor });
            whole = wide;
          }
        }
      }
    }

    // Like Chrome's tree: a control's children are already its name, except a list's options.
    if (whole && role !== "combobox" && role !== "PopUpButton") continue;
    const children = composedChildren(el);
    const skipTextChildren = role === "combobox";
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (child === undefined) continue;
      if (skipTextChildren && child.nodeType === 3) continue;
      stack.push(child);
    }
  }

  const names = new Set(found.filter((item) => item.descriptor.role !== "StaticText").map((item) => item.descriptor.name));
  const nodes: PageNode[] = [];
  for (const item of found) {
    if (item.descriptor.role === "StaticText" && names.has(item.descriptor.name)) {
      const label = closestAncestor(item.node, (el) => tagOf(el) === "label");
      if (label !== undefined && Reflect.get(label, "control") !== null && Reflect.get(label, "control") !== undefined) continue;
    }
    nodes.push({ key: keys.keyOf(item.node), ...item.descriptor });
  }
  return nodes;
}
