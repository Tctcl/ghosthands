import { mapPoint, type Point, type Size } from "../shared/geometry.js";

/** One node of a `uiautomator dump`, with what agents need. Bounds are device pixels. */
export interface UiNode {
  readonly text: string;
  readonly description: string;
  readonly resourceId: string;
  readonly className: string;
  readonly packageName: string;
  readonly clickable: boolean;
  readonly scrollable: boolean;
  readonly focused: boolean;
  readonly checked: boolean | undefined;
  /** True when the field hides its text, such as a password field. */
  readonly password?: boolean;
  readonly enabled: boolean;
  readonly visibleToUser: boolean;
  readonly bounds: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function unescapeXml(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    if (entity.startsWith("#")) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    return ENTITIES[entity.toLowerCase()] ?? whole;
  });
}

/** Parses the XML that `uiautomator dump` writes. Ignores anything that isn't a <node>. */
export function parseUiDump(xml: string): UiNode[] {
  const nodes: UiNode[] = [];
  for (const tag of xml.matchAll(/<node\b([^>]*?)\/?>/g)) {
    const attrs = new Map<string, string>();
    for (const attr of (tag[1] ?? "").matchAll(/([\w-]+)="([^"]*)"/g)) {
      attrs.set(attr[1] ?? "", unescapeXml(attr[2] ?? ""));
    }
    const bounds = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(attrs.get("bounds") ?? "");
    if (bounds === null) continue;
    const flag = (name: string) => attrs.get(name) === "true";
    nodes.push({
      text: attrs.get("text") ?? "",
      description: attrs.get("content-desc") ?? "",
      resourceId: attrs.get("resource-id") ?? "",
      className: attrs.get("class") ?? "",
      packageName: attrs.get("package") ?? "",
      clickable: flag("clickable") || flag("long-clickable"),
      scrollable: flag("scrollable"),
      focused: flag("focused"),
      checked: flag("checkable") ? flag("checked") : undefined,
      ...(attrs.get("password") === "true" ? { password: true } : {}),
      enabled: attrs.get("enabled") !== "false",
      visibleToUser: attrs.get("visible-to-user") !== "false",
      bounds: {
        left: Number(bounds[1]),
        top: Number(bounds[2]),
        right: Number(bounds[3]),
        bottom: Number(bounds[4]),
      },
    });
  }
  return nodes;
}

/** The device screen size: the largest right and bottom edge in the dump. */
export function deviceSizeOf(nodes: readonly UiNode[]): Size | undefined {
  let width = 0;
  let height = 0;
  for (const n of nodes) {
    width = Math.max(width, n.bounds.right);
    height = Math.max(height, n.bounds.bottom);
  }
  return width > 0 && height > 0 ? { width, height } : undefined;
}

/**
 * The app of a web page that says nothing yet. Browsers only start listing a page's elements after someone
 * asked for the first time, a moment later.
 */
export function silentWebPage(nodes: readonly UiNode[]): string | undefined {
  const web = nodes.find((node) => node.visibleToUser && node.className.endsWith("WebView"));
  if (web === undefined) return undefined;
  const speaks = nodes.some(
    (node) =>
      node !== web &&
      (node.text !== "" || node.description !== "") &&
      node.bounds.left >= web.bounds.left &&
      node.bounds.top >= web.bounds.top &&
      node.bounds.right <= web.bounds.right &&
      node.bounds.bottom <= web.bounds.bottom,
  );
  return speaks ? undefined : web.packageName;
}

/** Nodes worth showing an agent: visible on screen and they say something, have an id, or can be acted on. */
export function isInteresting(node: UiNode, device: Size): boolean {
  if (!node.visibleToUser) return false;
  const { left, top, right, bottom } = node.bounds;
  const visible = right > left && bottom > top;
  const onScreen = right > 0 && bottom > 0 && left < device.width && top < device.height;
  return visible && onScreen && (node.text !== "" || node.description !== "" || node.clickable || node.scrollable || node.focused);
}

export interface UiTreeListing {
  /** The text shown to the agent. */
  readonly text: string;
  /** The centre of each numbered element, in screenshot coordinates. */
  readonly centres: readonly Point[];
}

/**
 * A compact, one-line-per-element listing for agents: number, text, (description), centre and state.
 * Agents pay for every character. The centre is in screenshot coordinates, so it can be tapped directly. `centres[i]` is element `i + 1`.
 */
export function formatUiTreeListing(nodes: readonly UiNode[], device: Size, shot: Size, maxLines = 250): UiTreeListing {
  const lines: string[] = [];
  const centres: Point[] = [];
  for (const node of nodes.filter((candidate) => isInteresting(candidate, device))) {
    const centre = mapPoint(
      { x: (node.bounds.left + node.bounds.right) / 2, y: (node.bounds.top + node.bounds.bottom) / 2 },
      device,
      shot,
    );
    const kind = node.className.split(".").at(-1) ?? "View";
    const named = node.text !== "" || node.description !== "";
    const parts: string[] = [];
    // The kind matters for fields and switches, and where nothing else says what it is.
    if (!named || /Edit|Switch|Check|Radio|Spinner|Seek/.test(kind)) parts.push(kind);
    if (node.text !== "") parts.push(JSON.stringify(truncate(node.text, 80)));
    if (node.description !== "" && node.description !== node.text) parts.push(`(${truncate(node.description, 80)})`);
    if (!named && node.resourceId !== "") parts.push(`id=${node.resourceId.replace(/^[\w.]+:id\//, "")}`);
    parts.push(`${centre.x},${centre.y}`);
    const flags = [
      node.scrollable ? "scrollable" : "",
      node.focused ? "focused" : "",
      node.checked === true ? "checked" : node.checked === false ? "unchecked" : "",
      node.enabled ? "" : "disabled",
    ].filter((f) => f !== "");
    if (flags.length > 0) parts.push(`${flags.join(" ")}`);
    lines.push(`${lines.length + 1} ${parts.join(" ")}`);
    centres.push(centre);
    if (lines.length >= maxLines) {
      lines.push(`(cut at ${maxLines} elements)`);
      break;
    }
  }
  const text =
    lines.length === 0
      ? "No elements found. The screen may be showing a game, video or web canvas: use a screenshot."
      : lines.join("\n");
  return { text, centres };
}

/** A compact, one-line-per-element listing for agents, with each element's centre in screenshot coordinates. */
export function formatUiTree(nodes: readonly UiNode[], device: Size, shot: Size, maxLines = 250): string {
  return formatUiTreeListing(nodes, device, shot, maxLines).text;
}

function truncate(text: string, max: number): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

/** Pulls the XML out of `uiautomator dump /dev/tty` output, which ends with a status line. */
export function extractDumpXml(output: string): string | undefined {
  const start = output.indexOf("<?xml");
  const end = output.lastIndexOf("</hierarchy>");
  return start === -1 || end === -1 ? undefined : output.slice(start, end + "</hierarchy>".length);
}
