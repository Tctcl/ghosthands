import type { DeviceFileEntry } from "./devices.js";

export type { DeviceFileEntry };

/** One entry in a folder on this PC. Paths are absolute. */
export interface LocalFileEntry {
  readonly name: string;
  readonly path: string;
  readonly kind: "file" | "directory";
  readonly size?: number;
}

export type LocalListResult =
  | { readonly ok: true; readonly root: string; readonly path: string; readonly entries: readonly LocalFileEntry[] }
  | { readonly ok: false; readonly error: string };

export type DeviceFileListResult =
  | { readonly ok: true; readonly path: string; readonly entries: readonly DeviceFileEntry[] }
  | { readonly ok: false; readonly error: string };

export type FileTransferResult =
  | { readonly ok: true; readonly message: string }
  | { readonly ok: false; readonly error: string };

/** The root of the Android files pane. The browser never goes above it. */
export const ANDROID_ROOT = "/sdcard";

/** An absolute, well-formed Android path under /sdcard with no `..` segments. */
export function isSafeAndroidPath(value: string): boolean {
  if (value.length === 0 || value.length > 1024) return false;
  if (!value.startsWith("/sdcard")) return false;
  if (/[\0\\\n\r]/.test(value)) return false;
  if (Array.from(value).some((char) => char.charCodeAt(0) < 32)) return false;
  const segments = value.split("/").slice(1);
  return segments.every((segment, index) =>
    index === 0 ? segment === "sdcard" : segment !== "" && segment !== "." && segment !== "..",
  );
}

/** The last path segment of a POSIX or Windows path. */
export function fileBaseName(path: string): string {
  const parts = path.replaceAll("\\", "/").split("/").filter((part) => part !== "");
  return parts.at(-1) ?? "";
}

/** The parent of an absolute POSIX device path, never above `root`. */
export function deviceParent(path: string, root: string = ANDROID_ROOT): string {
  if (path === root || !path.startsWith(root)) return root;
  const trimmed = path.replace(/\/+$/, "");
  const cut = trimmed.lastIndexOf("/");
  if (cut <= 0) return root;
  const parent = trimmed.slice(0, cut);
  return parent.length < root.length ? root : parent;
}

/** Joins a child name onto an absolute POSIX device path. */
export function deviceJoin(parent: string, name: string): string {
  if (parent.endsWith("/")) return `${parent}${name}`;
  return `${parent}/${name}`;
}
