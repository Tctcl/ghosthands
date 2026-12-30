import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CURSOR_FACE_SHAPES,
  CURSOR_HAT_SHAPES,
  CURSOR_VIEWBOX,
  GHOST_SHAPES,
  ON_AGENT_COLOR,
} from "../../../src/shared/cursor-shape.js";
import { applyCursor, clearCursor, leaveCursor } from "./cursor.js";

class FakeStyle {
  readonly properties = new Map<string, string>();

  setProperty(name: string, value: string, _priority?: string): void {
    this.properties.set(name, String(value));
  }

  getPropertyValue(name: string): string {
    return this.properties.get(name) ?? "";
  }
}

interface AnimationRecord {
  readonly frames: unknown;
  readonly options: unknown;
  cancelled: boolean;
  cancel(): void;
}

class FakeElement {
  readonly tagName: string;
  readonly namespace: string | undefined;
  readonly attributes = new Map<string, string>();
  readonly children: FakeElement[] = [];
  readonly style = new FakeStyle();
  className = "";
  textContent = "";
  isConnected = false;
  parent: FakeElement | undefined;
  shadow: FakeElement | undefined;
  shadowMode: string | undefined;
  popoverOpen = false;
  readonly animations: AnimationRecord[] = [];

  constructor(tagName: string, namespace?: string) {
    this.tagName = tagName;
    this.namespace = namespace;
  }

  set innerHTML(_value: string) {
    throw new Error("innerHTML must not be used for the cursor");
  }

  get innerHTML(): string {
    return "";
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  append(...nodes: FakeElement[]): void {
    for (const node of nodes) {
      if (node.parent !== undefined) node.remove();
      node.parent = this;
      this.children.push(node);
      if (this.isConnected) node.connect();
    }
  }

  replaceChildren(...nodes: FakeElement[]): void {
    for (const child of this.children) child.parent = undefined;
    this.children.length = 0;
    this.append(...nodes);
  }

  connect(): void {
    this.isConnected = true;
    for (const child of this.children) child.connect();
    this.shadow?.connect();
  }

  remove(): void {
    if (this.parent !== undefined) {
      const index = this.parent.children.indexOf(this);
      if (index >= 0) this.parent.children.splice(index, 1);
      this.parent = undefined;
    }
    this.disconnect();
  }

  disconnect(): void {
    this.isConnected = false;
    for (const child of this.children) child.disconnect();
    this.shadow?.disconnect();
  }

  attachShadow(init: { mode: string }): FakeElement {
    const shadow = new FakeElement("#shadow-root");
    shadow.shadowMode = init.mode;
    shadow.isConnected = this.isConnected;
    this.shadow = shadow;
    return shadow;
  }

  showPopover(): void {
    this.popoverOpen = true;
  }

  hidePopover(): void {
    this.popoverOpen = false;
  }

  getAnimations(): AnimationRecord[] {
    return this.animations;
  }

  animate(frames: unknown, options: unknown): { cancel: () => void } {
    const record: AnimationRecord = {
      frames,
      options,
      cancelled: false,
      cancel: () => {
        record.cancelled = true;
      },
    };
    this.animations.push(record);
    return record;
  }
}

class FakeDocument {
  readonly documentElement = new FakeElement("html");

  constructor() {
    this.documentElement.connect();
  }

  createElement(tag: string): FakeElement {
    return new FakeElement(tag);
  }

  createElementNS(namespace: string, tag: string): FakeElement {
    return new FakeElement(tag, namespace);
  }
}

function setupDom() {
  const document = new FakeDocument();
  let reduced = false;
  const window = {
    matchMedia: (query: string) => ({
      matches: reduced && query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  };
  return { document, window, setReduced: (value: boolean) => void (reduced = value) };
}

let dom = setupDom();
const globals = globalThis as unknown as { document?: unknown; window?: unknown; CSS?: unknown };
const fakeCss = { supports: (_property: string, value: string) => /^#[0-9a-f]{3,8}$/i.test(value) };

function elementStyle(element: FakeElement, name: string): string {
  return String((element.style as unknown as Record<string, unknown>)[name] ?? "");
}

beforeEach(() => {
  clearCursor();
  dom = setupDom();
  globals.document = dom.document;
  globals.window = dom.window;
  globals.CSS = fakeCss;
});

afterEach(() => {
  clearCursor();
});

describe("extension cursor", () => {
  it("builds the ghost from shared shapes in a closed popover shadow root without innerHTML", () => {
    applyCursor({ x: 12.5, y: 34.5 }, "agent-1", "#123456", { hat: "crown", face: "happy" });
    const host = dom.document.documentElement.children[0];
    expect(host).toBeDefined();
    if (host === undefined) return;
    expect(host.getAttribute("popover")).toBe("manual");
    expect(host.getAttribute("aria-hidden")).toBe("true");
    expect(host.style.getPropertyValue("pointer-events")).toBe("none");
    expect(host.style.getPropertyValue("user-select")).toBe("none");
    expect(host.popoverOpen).toBe(true);
    const shadow = host.shadow;
    expect(shadow).toBeDefined();
    if (shadow === undefined) return;
    expect(shadow.shadowMode).toBe("closed");
    const style = shadow.children[0];
    const cursor = shadow.children[1];
    expect(style?.tagName).toBe("style");
    expect(style?.textContent).toContain("font-size: 11px");
    expect(style?.textContent).toContain("border-radius: 999px");
    expect(style?.textContent).toContain("padding: 1px 8px");
    expect(style?.textContent).toContain(`color: ${ON_AGENT_COLOR}`);
    expect(style?.textContent).toContain("transform: translate(-7px, -2px)");
    expect(style?.textContent).toContain("prefers-reduced-motion: reduce");
    expect(style?.textContent).toContain("ghosthands-float");
    expect(style?.textContent).toContain("ghosthands-blink");
    expect(cursor).toBeDefined();
    if (cursor === undefined) return;
    expect(cursor.className).toBe("ghosthands-cursor");
    expect(elementStyle(cursor, "transform")).toBe("translate(12.5px, 34.5px)");
    const body = cursor.children[0];
    expect(body?.className).toBe("ghosthands-body");
    const mark = body?.children[0];
    const label = body?.children[1];
    expect(mark?.tagName).toBe("svg");
    expect(mark?.namespace).toBe("http://www.w3.org/2000/svg");
    expect(mark?.getAttribute("width")).toBe("24");
    expect(mark?.getAttribute("height")).toBe("32.5");
    expect(mark?.getAttribute("viewBox")).toBe(CURSOR_VIEWBOX);
    expect(mark?.getAttribute("aria-hidden")).toBe("true");
    expect(mark?.children.map((child) => child.getAttribute("class"))).toEqual(["outline", null, "eyes", "hat"]);
    const [outline, fill, eyes, hat] = mark?.children ?? [];
    expect(outline?.children).toHaveLength(GHOST_SHAPES.length);
    expect(fill?.getAttribute("fill")).toBe("#123456");
    expect(fill?.children).toHaveLength(GHOST_SHAPES.length);
    expect(outline?.children[0]?.tagName).toBe("rect");
    expect(eyes?.children[0]?.getAttribute("class")).toBe("line");
    expect(eyes?.children[0]?.getAttribute("d")).toBe(CURSOR_FACE_SHAPES.happy[0]?.kind === "path" ? CURSOR_FACE_SHAPES.happy[0].d : undefined);
    expect(hat?.children).toHaveLength(CURSOR_HAT_SHAPES.crown.length);
    expect(hat?.children[0]?.getAttribute("fill")).toBe("#ffc65c");
    expect(label?.className).toBe("ghosthands-label");
    expect(label?.textContent).toBe("agent-1");
    expect(elementStyle(label ?? new FakeElement("span"), "background")).toBe("#123456");
    expect(elementStyle(label ?? new FakeElement("span"), "color")).toBe(ON_AGENT_COLOR);
    expect(elementStyle(label ?? new FakeElement("span"), "display")).toBe("block");
  });

  it("redraws the look and colour in place", () => {
    applyCursor({ x: 10, y: 10 }, "agent-1", "#7cf2c4", { hat: "crown", face: "happy" });
    const host = dom.document.documentElement.children[0];
    if (host?.shadow === undefined) throw new Error("no cursor");
    const shadow = host.shadow;
    const cursor = shadow.children[1];
    applyCursor({ x: 10, y: 10 }, "agent-1", "#ffc65c", { hat: "none", face: "normal" });
    expect(dom.document.documentElement.children).toHaveLength(1);
    expect(shadow.children[1]).toBe(cursor);
    const body = cursor?.children[0];
    const mark = body?.children[0];
    const label = body?.children[1];
    expect(mark?.children).toHaveLength(3);
    expect(mark?.children[1]?.getAttribute("fill")).toBe("#ffc65c");
    expect(mark?.children[2]?.children[0]?.getAttribute("class")).toBe("blink");
    expect(elementStyle(label ?? new FakeElement("span"), "background")).toBe("#ffc65c");
  });

  it("glides to the next place and stops moving with reduced motion", () => {
    applyCursor({ x: 10, y: 10 }, "agent-1", "#7cf2c4");
    const host = dom.document.documentElement.children[0];
    const cursor = host?.shadow?.children[1];
    // It comes in from the lower edge once.
    expect(cursor?.animations).toHaveLength(1);
    expect(cursor?.animations[0]?.frames).toMatchObject([{ transform: expect.stringMatching(/^translate\(10px, \d{3,}px\)$/) }, { transform: "translate(10px, 10px)" }]);
    applyCursor({ x: 110, y: 10 }, "agent-1", "#7cf2c4");
    expect(cursor?.animations).toHaveLength(2);
    const glide = cursor?.animations[1];
    expect(glide?.cancelled).toBe(false);
    expect(glide?.frames).toEqual([
      { transform: "translate(10px, 10px)" },
      { transform: "translate(110px, 10px)" },
    ]);
    expect(glide?.options).toMatchObject({ duration: 210 });
    expect(elementStyle(cursor ?? new FakeElement("div"), "transform")).toBe("translate(110px, 10px)");

    dom.setReduced(true);
    applyCursor({ x: 210, y: 10 }, "agent-1", "#7cf2c4");
    expect(glide?.cancelled).toBe(true);
    expect(cursor?.animations).toHaveLength(2);
    expect(elementStyle(cursor ?? new FakeElement("div"), "transform")).toBe("translate(210px, 10px)");
    expect(host?.shadow?.children[0]?.textContent).toContain(".ghosthands-mark, .ghosthands-mark .blink { animation: none; }");
  });

  it("is put back on a new page without moving, and never over a newer place", () => {
    applyCursor({ x: 40, y: 50 }, "agent-1", "#7cf2c4", undefined, true);
    const cursor = dom.document.documentElement.children[0]?.shadow?.children[1];
    expect(cursor?.animations).toHaveLength(0);
    expect(elementStyle(cursor ?? new FakeElement("div"), "transform")).toBe("translate(40px, 50px)");
    applyCursor({ x: 90, y: 50 }, "agent-1", "#7cf2c4");
    applyCursor({ x: 40, y: 50 }, "agent-1", "#7cf2c4", undefined, true);
    expect(elementStyle(cursor ?? new FakeElement("div"), "transform")).toBe("translate(90px, 50px)");
  });

  it("moves off the page when the agent is done, then goes away", () => {
    vi.useFakeTimers();
    applyCursor({ x: 10, y: 10 }, "agent-1", "#7cf2c4");
    const host = dom.document.documentElement.children[0];
    leaveCursor();
    expect(host?.isConnected).toBe(true);
    expect(host?.shadow?.children[1]?.animations).toHaveLength(2);
    vi.advanceTimersByTime(500);
    expect(host?.isConnected).toBe(false);
    vi.useRealTimers();
  });

  it("removes the host when cleared", () => {
    applyCursor({ x: 1, y: 2 }, "agent-1", "#7cf2c4");
    const host = dom.document.documentElement.children[0];
    expect(host).toBeDefined();
    clearCursor();
    expect(host?.popoverOpen).toBe(false);
    expect(host?.isConnected).toBe(false);
    expect(dom.document.documentElement.children).toHaveLength(0);
  });
});
