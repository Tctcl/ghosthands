import { deepActiveElement } from "./look.js";
import { optionIndex, parsePress, type PressKey } from "./pure.js";

export class PageError extends Error {
  readonly stale: boolean;

  constructor(message: string, stale = false) {
    super(message);
    this.name = "PageError";
    this.stale = stale;
  }
}

const tagOf = (el: Element): string => (el.localName === null ? "" : el.localName.toLowerCase());

const getMethod = (obj: object, name: string): ((...args: unknown[]) => unknown) | undefined => {
  const value: unknown = Reflect.get(obj, name);
  return typeof value === "function" ? (value as (...args: unknown[]) => unknown) : undefined;
};

const boolProp = (el: Element, name: string): boolean => Reflect.get(el, name) === true;

const rawValue = (el: Element, name: string): unknown => Reflect.get(el, name);

/** Sets a DOM property through the native prototype setter, so React's value tracker sees the change. */
function nativeSetter(obj: object, name: string): ((value: unknown) => void) | undefined {
  let proto: object | null = Object.getPrototypeOf(obj) as object | null;
  while (proto !== null) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, name);
    if (descriptor !== undefined && typeof descriptor.set === "function") {
      const setter = descriptor.set;
      return (value: unknown) => {
        setter.call(obj, value);
      };
    }
    proto = Object.getPrototypeOf(proto) as object | null;
  }
  return undefined;
}

function setProperty(obj: object, name: string, value: unknown): void {
  const setter = nativeSetter(obj, name);
  if (setter !== undefined) setter(value);
  else Reflect.set(obj, name, value);
}

const styleOf = (el: Element): CSSStyleDeclaration => {
  const view = el.ownerDocument.defaultView ?? globalThis;
  return view.getComputedStyle(el);
};

const isAriaHidden = (el: Element): boolean => (el.getAttribute("aria-hidden") ?? "").trim().toLowerCase() === "true";

/** The parent in the composed tree, crossing shadow roots. */
const composedParent = (node: Node): Node | null => {
  const assigned = Reflect.get(node, "assignedSlot") as Node | null | undefined;
  if (assigned !== null && assigned !== undefined) return assigned;
  const parent = node.parentNode;
  if (parent !== null) return parent;
  const root = node.getRootNode();
  if (root !== node && root.nodeType === 11) {
    const host = Reflect.get(root, "host") as Node | null | undefined;
    if (host !== null && host !== undefined) return host;
  }
  return null;
};

const labelsOf = (el: Element): Element[] => {
  const labels = Reflect.get(el, "labels") as ArrayLike<Element> | null | undefined;
  if (labels !== null && labels !== undefined) return Array.from(labels);
  return [];
};

const focusedTarget = (doc: Document): Element => {
  const active = deepActiveElement(doc);
  if (active !== null) {
    const tag = tagOf(active);
    if (tag === "iframe" || tag === "frame") {
      try {
        const frameDoc = Reflect.get(active, "contentDocument") as Document | null;
        if (frameDoc !== null && frameDoc.body !== null) return frameDoc.body;
      } catch {
        // Cross-origin frame: no access.
      }
    }
    return active;
  }
  return doc.body ?? doc.documentElement;
};

export function focusElement(el: Element, preventScroll = true): void {
  const focus = getMethod(el, "focus");
  if (focus === undefined) return;
  try {
    focus.call(el, { preventScroll });
  } catch {
    try {
      focus.call(el);
    } catch {
      // Not focusable.
    }
  }
}

/** The visible part of an element, clipped to its viewport and scrollable ancestors. */
function middleOf(el: Element): { readonly x: number; readonly y: number } | undefined {
  const win = el.ownerDocument.defaultView;
  if (win === null) return undefined;
  const rect = el.getBoundingClientRect();
  let left = Math.max(rect.left, 0);
  let top = Math.max(rect.top, 0);
  let right = Math.min(rect.right, win.innerWidth);
  let bottom = Math.min(rect.bottom, win.innerHeight);
  let at: Element | null = el.parentElement;
  while (at !== null) {
    const style = styleOf(at);
    if (style.overflowX !== "visible" || style.overflowY !== "visible") {
      const clip = at.getBoundingClientRect();
      if (style.overflowX !== "visible") {
        left = Math.max(left, clip.left);
        right = Math.min(right, clip.right);
      }
      if (style.overflowY !== "visible") {
        top = Math.max(top, clip.top);
        bottom = Math.min(bottom, clip.bottom);
      }
    }
    const parent: Element | null = at.parentElement;
    if (parent !== null) {
      at = parent;
      continue;
    }
    const root = at.getRootNode();
    const host = root.nodeType === 11 ? (Reflect.get(root, "host") as Element | null | undefined) : undefined;
    at = host ?? null;
  }
  if (right - left < 1 || bottom - top < 1) return undefined;
  return { x: (left + right) / 2, y: (top + bottom) / 2 };
}

const topDocument = (doc: Document): Document => {
  let current = doc;
  for (let guard = 0; guard < 30; guard += 1) {
    const win = current.defaultView;
    if (win === null) return current;
    const frame = Reflect.get(win, "frameElement") as Element | null | undefined;
    if (frame === null || frame === undefined) return current;
    const parentDoc = frame.ownerDocument;
    if (parentDoc === null || parentDoc === current) return current;
    current = parentDoc;
  }
  return current;
};

const topPoint = (el: Element, x: number, y: number): { readonly x: number; readonly y: number } => {
  let doc = el.ownerDocument;
  let pointX = x;
  let pointY = y;
  for (let guard = 0; guard < 30; guard += 1) {
    const win = doc.defaultView;
    if (win === null) break;
    const frame = Reflect.get(win, "frameElement") as Element | null | undefined;
    if (frame === null || frame === undefined) break;
    const rect = frame.getBoundingClientRect();
    pointX += rect.left + frame.clientLeft;
    pointY += rect.top + frame.clientTop;
    doc = frame.ownerDocument;
  }
  return { x: pointX, y: pointY };
};

/** elementFromPoint, descending through open shadow roots and same-origin frames. */
function hitIn(doc: Document, x: number, y: number): Element | null {
  let el = doc.elementFromPoint(x, y);
  for (let guard = 0; guard < 30 && el !== null; guard += 1) {
    const tag = tagOf(el);
    if (tag === "iframe" || tag === "frame") {
      try {
        const frameDoc = Reflect.get(el, "contentDocument") as Document | null;
        if (frameDoc !== null) {
          const rect = el.getBoundingClientRect();
          const inner = hitIn(frameDoc, x - rect.left - el.clientLeft, y - rect.top - el.clientTop);
          return inner ?? el;
        }
      } catch {
        return el;
      }
      return el;
    }
    const shadow = Reflect.get(el, "shadowRoot") as ShadowRoot | null;
    if (shadow !== null) {
      const inner = shadow.elementFromPoint(x, y);
      if (inner !== null && inner !== el) {
        el = inner;
        continue;
      }
    }
    break;
  }
  return el;
}

const reaches = (target: Node, hit: Element | null): boolean => {
  if (hit === null) return false;
  const wanted = target.nodeType === 3 ? (target as Text).parentElement : (target as Element);
  if (wanted === null) return false;
  const labels = labelsOf(wanted);
  let node: Node | null = hit;
  for (let guard = 0; guard < 1000 && node !== null; guard += 1) {
    if (node === wanted || (node.nodeType === 1 && labels.includes(node as Element))) return true;
    node = composedParent(node);
  }
  return false;
};

export interface Located {
  readonly x: number;
  readonly y: number;
  readonly localX: number;
  readonly localY: number;
  readonly reachable: boolean;
  readonly scrolled: boolean;
}

/** Scrolls an element into view if asked, and finds the middle of its visible part and what is hit there. */
export function locate(el: Element, scroll: boolean): Located | undefined {
  const before = el.getBoundingClientRect();
  if (scroll) {
    const scrollIntoView = getMethod(el, "scrollIntoView");
    if (scrollIntoView !== undefined) {
      try {
        scrollIntoView.call(el, { block: "nearest", inline: "nearest" });
      } catch {
        try {
          scrollIntoView.call(el);
        } catch {
          // No scrolling.
        }
      }
    }
  }
  const after = el.getBoundingClientRect();
  const scrolled =
    Math.abs(before.left - after.left) > 0.5 || Math.abs(before.top - after.top) > 0.5;
  const local = middleOf(el);
  if (local === undefined) return undefined;
  const top = topPoint(el, local.x, local.y);
  const doc = topDocument(el.ownerDocument);
  const hit = hitIn(doc, top.x, top.y);
  return {
    x: top.x,
    y: top.y,
    localX: local.x,
    localY: local.y,
    reachable: reaches(el, hit),
    scrolled,
  };
}

export interface Point {
  readonly localX: number;
  readonly localY: number;
}

const nativeClick = (el: Element): void => {
  const click = getMethod(el, "click");
  if (click !== undefined) {
    click.call(el);
    return;
  }
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, composed: true }));
};

/** Pointer and mouse events at the point, focus after mousedown, then one native click(). */
export function clickElement(el: Element, point: Point): void {
  const view = el.ownerDocument.defaultView ?? undefined;
  const screenX = point.localX;
  const screenY = point.localY;
  const base = {
    bubbles: true,
    cancelable: true,
    composed: true,
    ...(view === undefined ? {} : { view }),
    clientX: point.localX,
    clientY: point.localY,
    screenX,
    screenY,
  };
  const pointer = (type: string, button: number, buttons: number, detail = 0): PointerEvent =>
    new PointerEvent(type, {
      ...base,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
      width: 1,
      height: 1,
      pressure: buttons === 0 ? 0 : 0.5,
      button,
      buttons,
      ...(type === "pointerover" || type === "pointerenter" || type === "pointermove"
        ? { bubbles: type !== "pointerenter", cancelable: type !== "pointerenter" }
        : {}),
      detail,
    });
  const mouse = (type: string, button: number, buttons: number, detail = 0): MouseEvent =>
    new MouseEvent(type, {
      ...base,
      ...(type === "mouseenter" ? { bubbles: false, cancelable: false } : {}),
      button,
      buttons,
      detail,
    });
  el.dispatchEvent(pointer("pointerover", 0, 0));
  el.dispatchEvent(pointer("pointerenter", 0, 0));
  el.dispatchEvent(mouse("mouseover", 0, 0));
  el.dispatchEvent(mouse("mouseenter", 0, 0));
  el.dispatchEvent(pointer("pointermove", 0, 0));
  el.dispatchEvent(mouse("mousemove", 0, 0));
  el.dispatchEvent(pointer("pointerdown", 0, 1, 1));
  el.dispatchEvent(mouse("mousedown", 0, 1, 1));
  focusElement(el, true);
  el.dispatchEvent(pointer("pointerup", 0, 0, 1));
  el.dispatchEvent(mouse("mouseup", 0, 0, 1));
  nativeClick(el);
}

const dispatchInput = (el: Element, inputType: string, data: string | null): void => {
  el.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, inputType, data }));
};

const dispatchChange = (el: Element): void => {
  el.dispatchEvent(new Event("change", { bubbles: true }));
};

const isContentEditable = (el: Element): boolean => Reflect.get(el, "isContentEditable") === true;

const isTextInput = (el: Element): boolean => {
  const tag = tagOf(el);
  if (tag === "textarea") return true;
  if (isContentEditable(el)) return true;
  if (tag !== "input") return false;
  const type = (el.getAttribute("type") ?? "text").toLowerCase();
  return ["text", "search", "email", "tel", "url", "password", "number"].includes(type);
};

const selectionRange = (el: Element): { readonly start: number; readonly end: number; readonly value: string } => {
  const value = String(rawValue(el, "value") ?? "");
  const startRaw = rawValue(el, "selectionStart");
  const endRaw = rawValue(el, "selectionEnd");
  const start = typeof startRaw === "number" ? startRaw : value.length;
  const end = typeof endRaw === "number" ? endRaw : value.length;
  return { start: Math.max(0, Math.min(start, value.length)), end: Math.max(0, Math.min(end, value.length)), value };
};

const setSelectionRange = (el: Element, start: number, end: number, direction: "forward" | "backward" | "none" = "none"): void => {
  const set = getMethod(el, "setSelectionRange");
  if (set === undefined) return;
  try {
    set.call(el, start, end, direction);
  } catch {
    // Some input types have no selection.
  }
};

const selectAll = (el: Element, doc: Document): void => {
  const tag = tagOf(el);
  if (tag === "input" || tag === "textarea") {
    const select = getMethod(el, "select");
    if (select !== undefined) {
      try {
        select.call(el);
      } catch {
        // Fall through to an explicit range.
      }
    }
    const value = String(rawValue(el, "value") ?? "");
    setSelectionRange(el, 0, value.length);
    return;
  }
  if (isContentEditable(el)) {
    const selection = doc.getSelection();
    if (selection === null) return;
    const range = doc.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
  }
};

const execInsert = (doc: Document, text: string): boolean => {
  const execCommand = getMethod(doc, "execCommand");
  if (execCommand === undefined) return false;
  try {
    return execCommand.call(doc, "insertText", false, text) === true;
  } catch {
    return false;
  }
};

const fallbackSetValue = (el: Element, text: string): void => {
  setProperty(el, "value", text);
  dispatchInput(el, "insertText", text);
  dispatchChange(el);
};

/** Focus, select all, insertText where the browser supports it, otherwise the native value setter. */
export function fillElement(el: Element, text: string): void {
  focusElement(el, true);
  const doc = el.ownerDocument;
  const tag = tagOf(el);
  selectAll(el, doc);
  const before = tag === "input" || tag === "textarea" ? String(rawValue(el, "value") ?? "") : (el.textContent ?? "");
  if (tag === "input" || tag === "textarea") {
    if (execInsert(doc, text)) {
      const now = String(rawValue(el, "value") ?? "");
      if (text !== "" || now === "" || before === "") return;
    }
    fallbackSetValue(el, text);
    return;
  }
  if (isContentEditable(el)) {
    if (execInsert(doc, text)) {
      if (text !== "" || (el.textContent ?? "") === "" || before === "") return;
    }
    el.textContent = text;
    dispatchInput(el, "insertText", text);
    dispatchChange(el);
  }
}

export function selectOption(el: Element, wanted: string): void {
  if (tagOf(el) !== "select") {
    throw new PageError("This isn't a simple list. Click it and then the entry.");
  }
  const options = Reflect.get(el, "options") as ArrayLike<HTMLOptionElement> | undefined;
  if (options === undefined) throw new PageError("This isn't a simple list. Click it and then the entry.");
  const list = Array.from(options);
  const names = list.map((option) => String(Reflect.get(option, "label") ?? option.textContent ?? "").trim());
  const values = list.map((option) => String(Reflect.get(option, "value") ?? ""));
  const disabled = list.map((option) => boolProp(option, "disabled") || option.matches(":disabled"));
  const at = optionIndex(names, values, disabled, wanted);
  if (at < 0) {
    throw new PageError(`There is no such entry. It has: ${names.slice(0, 30).join(", ")}`);
  }
  const option = list[at];
  if (option === undefined) throw new PageError(`There is no such entry. It has: ${names.slice(0, 30).join(", ")}`);
  setProperty(option, "selected", true);
  el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

const insertAtCaret = (el: Element, text: string, inputType: string): void => {
  const doc = el.ownerDocument;
  const tag = tagOf(el);
  if (tag === "input" || tag === "textarea") {
    if (execInsert(doc, text)) return;
    const { start, end, value } = selectionRange(el);
    const next = `${value.slice(0, start)}${text}${value.slice(end)}`;
    setProperty(el, "value", next);
    setSelectionRange(el, start + text.length, start + text.length);
    dispatchInput(el, inputType, text);
    return;
  }
  if (!isContentEditable(el)) return;
  if (execInsert(doc, text)) return;
  const selection = doc.getSelection();
  if (selection !== null && selection.rangeCount > 0) {
    const range = selection.getRangeAt(0);
    range.deleteContents();
    const node = doc.createTextNode(text);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  } else {
    el.textContent = `${el.textContent ?? ""}${text}`;
  }
  dispatchInput(el, inputType, text);
};

const deleteInText = (el: Element, forward: boolean): void => {
  const doc = el.ownerDocument;
  const tag = tagOf(el);
  if (tag === "input" || tag === "textarea") {
    const { start, end, value } = selectionRange(el);
    let next = value;
    let caret = start;
    if (start !== end) {
      next = `${value.slice(0, start)}${value.slice(end)}`;
      caret = start;
    } else if (forward) {
      if (end < value.length) next = `${value.slice(0, end)}${value.slice(end + 1)}`;
    } else if (start > 0) {
      let remove = 1;
      const previous = value.charCodeAt(start - 1);
      if (previous >= 0xdc00 && previous <= 0xdfff && start > 1) {
        const high = value.charCodeAt(start - 2);
        if (high >= 0xd800 && high <= 0xdbff) remove = 2;
      }
      next = `${value.slice(0, start - remove)}${value.slice(start)}`;
      caret = start - remove;
    }
    if (next === value) return;
    setProperty(el, "value", next);
    setSelectionRange(el, caret, caret);
    dispatchInput(el, forward ? "deleteContentForward" : "deleteContentBackward", null);
    return;
  }
  if (!isContentEditable(el)) return;
  const execCommand = getMethod(doc, "execCommand");
  if (execCommand !== undefined) {
    try {
      execCommand.call(doc, forward ? "forwardDelete" : "delete", false);
      return;
    } catch {
      // Fall through to a selection edit.
    }
  }
  const selection = doc.getSelection();
  if (selection === null || selection.rangeCount === 0) return;
  const range = selection.getRangeAt(0);
  if (!range.collapsed) {
    range.deleteContents();
    dispatchInput(el, forward ? "deleteContentForward" : "deleteContentBackward", null);
  }
};

const lineStart = (value: string, position: number): number => value.lastIndexOf("\n", position - 1) + 1;
const lineEnd = (value: string, position: number): number => {
  const at = value.indexOf("\n", position);
  return at < 0 ? value.length : at;
};

function moveCaret(el: Element, keyName: string, shift: boolean): void {
  const { value, start: oldStart, end: oldEnd } = selectionRange(el);
  const tag = tagOf(el);
  const multiline = tag === "textarea";
  const directionRaw = rawValue(el, "selectionDirection");

  const step = (from: number, key: string): number => {
    switch (key) {
      case "ArrowLeft":
        return Math.max(0, from - 1);
      case "ArrowRight":
        return Math.min(value.length, from + 1);
      case "Home":
        return multiline ? lineStart(value, from) : 0;
      case "End":
        return multiline ? lineEnd(value, from) : value.length;
      case "ArrowUp": {
        if (!multiline) return 0;
        const start = lineStart(value, from);
        const column = from - start;
        if (start === 0) return 0;
        const previousEnd = start - 1;
        const previousStart = lineStart(value, previousEnd);
        return previousStart + Math.min(column, previousEnd - previousStart);
      }
      case "ArrowDown": {
        if (!multiline) return value.length;
        const start = lineStart(value, from);
        const end = lineEnd(value, from);
        const column = from - start;
        if (end >= value.length) return value.length;
        const nextStart = end + 1;
        const nextEnd = lineEnd(value, nextStart);
        return nextStart + Math.min(column, nextEnd - nextStart);
      }
      default:
        return from;
    }
  };

  if (!shift) {
    let caret: number;
    if (oldStart !== oldEnd) {
      if (keyName === "ArrowLeft" || keyName === "ArrowUp" || keyName === "Home") caret = oldStart;
      else caret = oldEnd;
    } else {
      caret = oldStart;
    }
    if (keyName === "Home" || keyName === "End" || keyName === "ArrowUp" || keyName === "ArrowDown") {
      caret = step(caret, keyName);
    } else if (keyName === "ArrowLeft" && oldStart !== oldEnd) {
      caret = oldStart;
    } else if (keyName === "ArrowRight" && oldStart !== oldEnd) {
      caret = oldEnd;
    } else {
      caret = step(caret, keyName);
    }
    setSelectionRange(el, caret, caret);
    return;
  }

  const backward = directionRaw === "backward";
  const anchor = oldStart === oldEnd ? oldStart : backward ? oldEnd : oldStart;
  const focusPoint = oldStart === oldEnd ? oldStart : backward ? oldStart : oldEnd;
  const next = step(focusPoint, keyName);
  const start = Math.min(anchor, next);
  const end = Math.max(anchor, next);
  const direction = anchor === next ? "none" : anchor < next ? "forward" : "backward";
  setSelectionRange(el, start, end, direction);
}

function moveContentEditableSelection(doc: Document, keyName: string, shift: boolean): void {
  const selection = doc.getSelection();
  if (selection === null) return;
  const modify = getMethod(selection, "modify");
  if (modify === undefined) return;
  const mode = shift ? "extend" : "move";
  const line = keyName === "ArrowUp" ? ["backward", "line"] : keyName === "ArrowDown" ? ["forward", "line"] :
    keyName === "Home" ? ["backward", "lineboundary"] : keyName === "End" ? ["forward", "lineboundary"] :
    keyName === "ArrowLeft" ? ["backward", "character"] : ["forward", "character"];
  try {
    modify.call(selection, mode, line[0], line[1]);
  } catch {
    // No selection modification in this browser.
  }
}

const focusableOf = (el: Element): { readonly focusable: boolean; readonly tabIndex: number } => {
  const tag = tagOf(el);
  const attr = el.getAttribute("tabindex");
  let tabIndex: number | undefined;
  if (attr !== null) {
    const parsed = Number.parseInt(attr, 10);
    if (!Number.isNaN(parsed)) tabIndex = parsed;
  }
  const native =
    (["a", "area"].includes(tag) && el.hasAttribute("href")) ||
    tag === "button" ||
    tag === "select" ||
    tag === "textarea" ||
    tag === "summary" ||
    (tag === "input" && (el.getAttribute("type") ?? "text").toLowerCase() !== "hidden") ||
    isContentEditable(el);
  if (tabIndex !== undefined) return { focusable: tabIndex >= 0, tabIndex };
  return { focusable: native, tabIndex: 0 };
};

function collectFocusable(doc: Document): Element[] {
  const found: { readonly el: Element; readonly tabIndex: number }[] = [];
  const stack: Node[] = [doc];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) break;
    if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) continue;
    if (node.nodeType === 1) {
      const el = node as Element;
      const tag = tagOf(el);
      if (tag === "script" || tag === "style" || tag === "template" || tag === "head" || tag === "title") continue;
      if (isAriaHidden(el)) continue;
      let style: CSSStyleDeclaration | undefined;
      try {
        style = styleOf(el);
      } catch {
        style = undefined;
      }
      if (style !== undefined && (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse")) continue;
      if (tag === "input" && (el.getAttribute("type") ?? "text").toLowerCase() === "hidden") continue;
      if (tag === "iframe" || tag === "frame") {
        try {
          const frameDoc = Reflect.get(el, "contentDocument") as Document | null;
          if (frameDoc !== null) {
            pushChildren(stack, frameDoc);
            continue;
          }
        } catch {
          // Cross-origin frame.
        }
      }
      const disabled = boolProp(el, "disabled") || (["button", "input", "select", "textarea", "fieldset", "option"].includes(tag) && el.matches(":disabled"));
      if (!disabled) {
        const info = focusableOf(el);
        if (info.focusable) found.push({ el, tabIndex: info.tabIndex });
      }
    }
    pushChildren(stack, node);
  }
  const positives = found.filter((item) => item.tabIndex > 0).toSorted((a, b) => a.tabIndex - b.tabIndex);
  const rest = found.filter((item) => item.tabIndex <= 0);
  return [...positives, ...rest].map((item) => item.el);
}

function pushChildren(stack: Node[], node: Node): void {
  if (node.nodeType === 1) {
    const el = node as Element;
    const tag = tagOf(el);
    if (tag === "iframe" || tag === "frame") {
      try {
        const frameDoc = Reflect.get(el, "contentDocument") as Document | null;
        if (frameDoc !== null && frameDoc.documentElement !== null) {
          stack.push(frameDoc.documentElement);
        }
      } catch {
        // Cross-origin frame.
      }
      return;
    }
    const shadow = Reflect.get(el, "shadowRoot") as ShadowRoot | null;
    if (shadow !== null) {
      const children = Array.from(shadow.childNodes);
      for (let index = children.length - 1; index >= 0; index -= 1) {
        const child = children[index];
        if (child !== undefined) stack.push(child);
      }
      return;
    }
    if (tag === "slot") {
      const assigned = Reflect.get(el, "assignedNodes") as ((options: { flatten: boolean }) => Node[]) | undefined;
      if (typeof assigned === "function") {
        try {
          const nodes = assigned.call(el, { flatten: true });
          if (nodes.length > 0) {
            for (let index = nodes.length - 1; index >= 0; index -= 1) {
              const child = nodes[index];
              if (child !== undefined) stack.push(child);
            }
            return;
          }
        } catch {
          // Fall back to the slot's children.
        }
      }
    }
  }
  const children = Array.from(node.childNodes);
  for (let index = children.length - 1; index >= 0; index -= 1) {
    const child = children[index];
    if (child !== undefined) stack.push(child);
  }
}

function moveFocus(doc: Document, backwards: boolean): void {
  const list = collectFocusable(doc);
  if (list.length === 0) return;
  const current = deepActiveElement(doc);
  const at = current === null ? -1 : list.indexOf(current);
  if (at < 0) {
    const target = backwards ? list[list.length - 1] : list[0];
    if (target !== undefined) focusElement(target, false);
    return;
  }
  const next = at + (backwards ? -1 : 1);
  const wrapped = next < 0 ? list.length - 1 : next >= list.length ? 0 : next;
  const target = list[wrapped];
  if (target !== undefined) focusElement(target, false);
}

function findSubmitter(form: Element): Element | undefined {
  const buttons = Array.from(form.querySelectorAll("button, input"));
  for (const button of buttons) {
    const tag = tagOf(button);
    if (tag === "button") {
      const type = (button.getAttribute("type") ?? "submit").toLowerCase();
      if (type === "submit") return button;
    } else if (tag === "input") {
      const type = (button.getAttribute("type") ?? "text").toLowerCase();
      if (type === "submit" || type === "image") return button;
    }
  }
  return undefined;
}

function submitFormFor(el: Element): void {
  const form = Reflect.get(el, "form") as HTMLFormElement | null | undefined;
  if (form === null || form === undefined) return;
  const submitter = findSubmitter(form);
  if (submitter !== undefined) {
    const disabled = boolProp(submitter, "disabled") || submitter.matches(":disabled");
    if (!disabled) nativeClick(submitter);
    return;
  }
  const requestSubmit = getMethod(form, "requestSubmit");
  if (requestSubmit !== undefined) {
    try {
      requestSubmit.call(form);
      return;
    } catch {
      // Fall through.
    }
  }
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

const SCROLLABLE_OVERFLOW: ReadonlySet<string> = new Set(["auto", "scroll", "overlay"]);

const isScrollable = (el: Element): boolean => {
  const style = styleOf(el);
  const y = SCROLLABLE_OVERFLOW.has(style.overflowY) && el.scrollHeight > el.clientHeight + 1;
  const x = SCROLLABLE_OVERFLOW.has(style.overflowX) && el.scrollWidth > el.clientWidth + 1;
  return x || y;
};

function scrollElementBy(el: Element, dx: number, dy: number): void {
  const left = Number(rawValue(el, "scrollLeft") ?? 0);
  const top = Number(rawValue(el, "scrollTop") ?? 0);
  if (dx !== 0) setProperty(el, "scrollLeft", left + dx);
  if (dy !== 0) setProperty(el, "scrollTop", top + dy);
}

/** Scrolls the nearest scrollable parent of an element (or the page) by x and y. */
export function scrollBy(doc: Document, el: Element | undefined, dx: number, dy: number): void {
  if (el !== undefined) {
    let at: Element | null = el;
    while (at !== null) {
      if (isScrollable(at)) {
        scrollElementBy(at, dx, dy);
        return;
      }
      const parent: Element | null = at.parentElement;
      if (parent !== null) {
        at = parent;
        continue;
      }
      const root: Node = at.getRootNode();
      const host: Element | null | undefined = root.nodeType === 11 ? (Reflect.get(root, "host") as Element | null | undefined) : undefined;
      at = host ?? null;
    }
  }
  const scroller = (Reflect.get(doc, "scrollingElement") as Element | null | undefined) ?? doc.documentElement;
  scrollElementBy(scroller, dx, dy);
}

function dialogFor(el: Element): Element | undefined {
  let at: Element | null = el;
  while (at !== null) {
    if (tagOf(at) === "dialog" && boolProp(at, "open")) return at;
    at = at.parentElement;
  }
  return undefined;
}

function closeDialog(dialog: Element): void {
  const cancel = new Event("cancel", { bubbles: false, cancelable: true });
  const notCancelled = dialog.dispatchEvent(cancel);
  if (!notCancelled) return;
  const close = getMethod(dialog, "close");
  if (close !== undefined) {
    try {
      close.call(dialog);
    } catch {
      // Already closed.
    }
  }
}

function scrollPage(doc: Document, dx: number, dy: number): void {
  const scroller = (Reflect.get(doc, "scrollingElement") as Element | null | undefined) ?? doc.documentElement;
  scrollElementBy(scroller, dx, dy);
}

function selectAdjacentOption(el: Element, down: boolean): void {
  const options = Reflect.get(el, "options") as ArrayLike<HTMLOptionElement> | undefined;
  if (options === undefined) return;
  const list = Array.from(options);
  const current = list.findIndex((option) => boolProp(option, "selected"));
  for (let step = 1; step <= list.length; step += 1) {
    const at = down ? (current + step + list.length) % list.length : (current - step + list.length * step) % list.length;
    const candidate = list[at];
    if (candidate !== undefined && !boolProp(candidate, "disabled") && !candidate.matches(":disabled")) {
      setProperty(candidate, "selected", true);
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
  }
}

const keyEvent = (type: string, key: PressKey, charCode: number): KeyboardEvent => {
  const init: KeyboardEventInit & { keyCode?: number; charCode?: number; which?: number } = {
    key: key.key,
    code: key.code,
    keyCode: key.keyCode,
    charCode,
    which: key.keyCode,
    shiftKey: key.shift,
    bubbles: true,
    cancelable: true,
    composed: true,
  };
  return new KeyboardEvent(type, init);
};

/** Presses a key: key events, then what Firefox would do for it if nothing cancelled it. */
export function pressKey(key: PressKey, doc: Document): void {
  const target = focusedTarget(doc);
  const tag = tagOf(target);
  const type = tag === "input" ? (target.getAttribute("type") ?? "text").toLowerCase() : "";
  const editable = isTextInput(target);
  const keyName = key.key;

  const down = keyEvent("keydown", key, 0);
  target.dispatchEvent(down);
  let prevented = down.defaultPrevented;
  if (!prevented && (keyName.length === 1 || keyName === "Enter")) {
    const charCode = keyName === "Enter" ? 13 : keyName.charCodeAt(0);
    const press = keyEvent("keypress", key, charCode);
    target.dispatchEvent(press);
    if (press.defaultPrevented) prevented = true;
  }

  let activateOnUp = false;
  let scrollOnUp: { readonly dx: number; readonly dy: number } | undefined;

  if (!prevented) {
    if (keyName === "Enter") {
      if (tag === "textarea" || isContentEditable(target)) {
        insertAtCaret(target, "\n", "insertLineBreak");
      } else if (tag === "input") {
        if (["button", "submit", "reset", "image"].includes(type)) nativeClick(target);
        else submitFormFor(target);
      } else if (
        tag === "button" ||
        (tag === "a" && target.hasAttribute("href")) ||
        tag === "summary" ||
        (tag === "input" && ["submit", "button", "reset"].includes(type))
      ) {
        nativeClick(target);
      } else if (tag === "select") {
        submitFormFor(target);
      } else if (target.getAttribute("role")?.trim().toLowerCase() === "button" || target.getAttribute("role")?.trim().toLowerCase() === "link") {
        nativeClick(target);
      }
    } else if (keyName === "Tab") {
      moveFocus(doc, key.shift);
    } else if (keyName === " ") {
      if (editable) {
        insertAtCaret(target, " ", "insertText");
      } else if (
        tag === "input" ||
        tag === "button" ||
        (tag === "a" && target.hasAttribute("href")) ||
        tag === "summary" ||
        ["button", "checkbox", "radio", "switch"].includes(target.getAttribute("role")?.trim().toLowerCase() ?? "")
      ) {
        activateOnUp = true;
      } else {
        const win = doc.defaultView;
        const page = win === null ? 400 : win.innerHeight * 0.8;
        scrollOnUp = { dx: 0, dy: key.shift ? -page : page };
      }
    } else if (keyName === "Escape") {
      const dialog = dialogFor(target);
      if (dialog !== undefined) closeDialog(dialog);
    } else if (keyName === "Backspace" || keyName === "Delete") {
      if (editable) deleteInText(target, keyName === "Delete");
    } else if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(keyName)) {
      if (tag === "input" || tag === "textarea") {
        moveCaret(target, keyName, key.shift);
      } else if (isContentEditable(target)) {
        moveContentEditableSelection(doc, keyName, key.shift);
      } else if (tag === "select" && (keyName === "ArrowUp" || keyName === "ArrowDown")) {
        selectAdjacentOption(target, keyName === "ArrowDown");
      } else if (tag !== "button" && tag !== "a") {
        if (keyName === "ArrowUp") scrollOnUp = { dx: 0, dy: -40 };
        else if (keyName === "ArrowDown") scrollOnUp = { dx: 0, dy: 40 };
        else if (keyName === "Home") scrollOnUp = { dx: 0, dy: -Number.MAX_SAFE_INTEGER };
        else if (keyName === "End") scrollOnUp = { dx: 0, dy: Number.MAX_SAFE_INTEGER };
        else if (keyName === "ArrowLeft") scrollOnUp = { dx: -40, dy: 0 };
        else if (keyName === "ArrowRight") scrollOnUp = { dx: 40, dy: 0 };
      }
    } else if (keyName === "PageUp" || keyName === "PageDown") {
      const win = doc.defaultView;
      const page = win === null ? 400 : win.innerHeight * 0.8;
      scrollOnUp = { dx: 0, dy: keyName === "PageDown" ? page : -page };
    } else if (keyName.length === 1 && editable) {
      insertAtCaret(target, keyName, "insertText");
    }
  }

  const up = keyEvent("keyup", key, 0);
  target.dispatchEvent(up);
  if (activateOnUp && !up.defaultPrevented) nativeClick(target);
  if (scrollOnUp !== undefined && !up.defaultPrevented) scrollPage(doc, scrollOnUp.dx, scrollOnUp.dy);
}

export function pressKeyText(raw: string, shift: boolean, doc: Document): void {
  const key = parsePress(raw, shift);
  if (key === undefined) {
    throw new PageError("That key can't be pressed. Use one character or a named key.");
  }
  pressKey(key, doc);
}
