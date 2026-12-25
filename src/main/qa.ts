import { mapPoint, type Point, type Size } from "../shared/geometry.js";
import type { UiNode } from "./ui-tree.js";

/** Selects UI elements by any combination of their attributes. All given fields must match. */
export interface ElementSelector {
  readonly text?: string;
  readonly resourceId?: string;
  readonly description?: string;
  readonly className?: string;
}

export interface ElementBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** One element found by a QA query, with bounds in screenshot pixels. */
export interface FoundElement {
  readonly text: string;
  readonly desc: string;
  readonly id: string;
  readonly class: string;
  readonly bounds: ElementBounds;
  readonly center: Point;
  readonly flags: readonly string[];
}

export function hasSelector(selector: ElementSelector): boolean {
  return [selector.text, selector.resourceId, selector.description, selector.className].some(
    (value) => value !== undefined && value !== "",
  );
}

function matchesResourceId(actual: string, wanted: string): boolean {
  if (actual === wanted) return true;
  if (actual.endsWith(`:id/${wanted}`)) return true;
  return actual.endsWith(`/${wanted}`);
}

/** What a person would call the element: its text or, on a button with only a symbol, its label. */
function nameOf(node: UiNode): string {
  return node.text === "" ? node.description : node.text;
}

export function nodeMatchesSelector(node: UiNode, selector: ElementSelector): boolean {
  if (selector.text !== undefined && nameOf(node) !== selector.text) return false;
  if (selector.description !== undefined && node.description !== selector.description) return false;
  if (selector.resourceId !== undefined && !matchesResourceId(node.resourceId, selector.resourceId)) return false;
  if (selector.className !== undefined) {
    const wanted = selector.className;
    if (node.className !== wanted && !node.className.endsWith(`.${wanted}`)) return false;
  }
  return true;
}

function elementFlags(node: UiNode): string[] {
  return [
    node.clickable ? "clickable" : "",
    node.scrollable ? "scrollable" : "",
    node.focused ? "focused" : "",
    node.checked === true ? "checked" : node.checked === false ? "unchecked" : "",
    node.enabled ? "" : "disabled",
  ].filter((flag) => flag !== "");
}

function scaleEdge(value: number, from: number, to: number): number {
  return Math.min(Math.max(Math.round((value / from) * to), 0), to);
}

/** Converts a node from device pixels to screenshot pixels and builds the found-element record. */
export function foundElementFrom(node: UiNode, device: Size, shot: Size): FoundElement {
  const center = mapPoint(
    { x: (node.bounds.left + node.bounds.right) / 2, y: (node.bounds.top + node.bounds.bottom) / 2 },
    device,
    shot,
  );
  return {
    text: node.text,
    desc: node.description,
    id: node.resourceId,
    class: node.className,
    bounds: {
      left: scaleEdge(node.bounds.left, device.width, shot.width),
      top: scaleEdge(node.bounds.top, device.height, shot.height),
      right: scaleEdge(node.bounds.right, device.width, shot.width),
      bottom: scaleEdge(node.bounds.bottom, device.height, shot.height),
    },
    center,
    flags: elementFlags(node),
  };
}

/** Finds visible, on-screen nodes matching every given selector field, in tree order. */
export function findElementsInNodes(
  nodes: readonly UiNode[],
  selector: ElementSelector,
  device: Size,
  shot: Size,
  limit = 50,
): FoundElement[] {
  const found: FoundElement[] = [];
  for (const node of nodes) {
    if (!node.visibleToUser) continue;
    const { left, top, right, bottom } = node.bounds;
    if (right <= left || bottom <= top) continue;
    const onScreen = right > 0 && bottom > 0 && left < device.width && top < device.height;
    if (!onScreen) continue;
    if (!nodeMatchesSelector(node, selector)) continue;
    found.push(foundElementFrom(node, device, shot));
    if (found.length >= limit) break;
  }
  return found;
}

function truncate(text: string, max: number): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

/** One readable line for MCP tool output, including bounds and centre in screenshot pixels. */
export function describeFoundElement(element: FoundElement): string {
  const parts = [element.class.split(".").at(-1) ?? "View"];
  if (element.text !== "") parts.push(JSON.stringify(truncate(element.text, 80)));
  if (element.desc !== "" && element.desc !== element.text) {
    parts.push(`desc=${JSON.stringify(truncate(element.desc, 80))}`);
  }
  if (element.id !== "") parts.push(`id=${element.id.replace(/^[\w.]+:id\//, "")}`);
  const { left, top, right, bottom } = element.bounds;
  parts.push(`bounds (${left}, ${top})-(${right}, ${bottom})`);
  parts.push(`at (${element.center.x}, ${element.center.y})`);
  if (element.flags.length > 0) parts.push(`[${element.flags.join(", ")}]`);
  return parts.join(" ");
}

export function describeSelector(selector: ElementSelector): string {
  const parts: string[] = [];
  if (selector.text !== undefined) parts.push(`text ${JSON.stringify(selector.text)}`);
  if (selector.resourceId !== undefined) parts.push(`resource id ${JSON.stringify(selector.resourceId)}`);
  if (selector.description !== undefined) parts.push(`description ${JSON.stringify(selector.description)}`);
  if (selector.className !== undefined) parts.push(`class ${JSON.stringify(selector.className)}`);
  return parts.length === 0 ? "any element" : parts.join(", ");
}

export type ApkPathCheck = { readonly ok: true; readonly path: string } | { readonly ok: false; readonly error: string };

/** Validates a PC path to an APK: absolute, a .apk name, no control characters. */
export function validateApkPath(raw: string): ApkPathCheck {
  const path = raw;
  if (path.trim() === "") {
    return { ok: false, error: "Give the full path to an .apk file on this PC, such as C:\\Users\\you\\Downloads\\app.apk." };
  }
  if (path.length > 4096) {
    return { ok: false, error: "That APK path is too long. Use a path under 4096 characters." };
  }
  if (Array.from(path).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) {
    return { ok: false, error: "The APK path contains control characters. Copy the path again and try again." };
  }
  const absolute = /^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(path);
  if (!absolute) {
    return { ok: false, error: "Use the full path to the APK file on this PC, starting with a drive letter or /." };
  }
  if (!/\.apk$/i.test(path)) {
    return { ok: false, error: "That file is not an APK. Pick a file whose name ends in .apk." };
  }
  return { ok: true, path };
}

export function pathBasename(path: string): string {
  const match = /[^/\\]+$/.exec(path.replace(/[\\/]+$/, ""));
  return match?.[0] ?? path;
}

export type CommandResult = { readonly ok: true } | { readonly ok: false; readonly reason: string };

/** Reads `adb install` output: "Success" or "Failure [REASON]". */
export function parseInstallOutput(output: string): CommandResult {
  const text = output.trim();
  if (/^Success\b/im.test(text)) return { ok: true };
  const failure = /Failure\s*\[([^\]]+)\]/i.exec(text);
  if (failure?.[1] !== undefined) {
    return { ok: false, reason: failure[1].replace(/^INSTALL_/, "").replace(/_/g, " ").toLowerCase() };
  }
  return { ok: false, reason: text === "" ? "adb reported no result" : text };
}

/** Reads `pm clear` output: "Success" or "Failed". */
export function parsePmClearOutput(output: string): CommandResult {
  const text = output.trim();
  if (/^Success\b/im.test(text)) return { ok: true };
  if (/^Failed\b/im.test(text)) return { ok: false, reason: "Android refused to clear the app's data" };
  return { ok: false, reason: text === "" ? "Android reported no result" : text };
}

/** Reads `pidof <package>` output: one or more numeric pids, or none when the app is not running. */
export function parsePidofOutput(output: string): string[] {
  return output
    .split(/\s+/)
    .map((part) => part.trim())
    .filter((part) => /^\d+$/.test(part));
}

export type LogcatCommand = { readonly ok: true; readonly args: string[] } | { readonly ok: false; readonly error: string };

/** Builds a bounded logcat command: dump (-d) the last N lines (-t), never a stream. */
export function buildLogcatArgs(
  serial: string,
  options: { readonly lines: number; readonly tag?: string; readonly pids?: readonly string[] },
): LogcatCommand {
  if (!Number.isInteger(options.lines) || options.lines < 1 || options.lines > 5000) {
    return { ok: false, error: "Give lines as a whole number from 1 to 5000." };
  }
  if (options.tag !== undefined && !/^[A-Za-z0-9._:-]{1,64}$/.test(options.tag)) {
    return { ok: false, error: "A logcat tag uses letters, digits, dots, colons, underscores or hyphens, up to 64 characters." };
  }
  const args = ["-s", serial, "shell", "logcat", "-d", "-t", String(options.lines)];
  if (options.tag !== undefined) args.push("-s", `${options.tag}:V`);
  if (options.pids !== undefined && options.pids.length > 0) args.push(`--pid=${options.pids.join(",")}`);
  return { ok: true, args };
}

/** Splits logcat output into lines, dropping only the empty tail from the final newline. */
export function parseLogcatLines(output: string, limit?: number): string[] {
  if (output === "") return [];
  const lines = output.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  return limit === undefined ? lines : lines.slice(-limit);
}
