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
  | { readonly ok: true; readonly path: string; readonly entries: readonly LocalFileEntry[] }
  | { readonly ok: false; readonly error: string };

export type DeviceFileListResult =
  | { readonly ok: true; readonly path: string; readonly entries: readonly DeviceFileEntry[] }
  | { readonly ok: false; readonly error: string };

export type FileTransferResult =
  | { readonly ok: true; readonly message: string }
  | { readonly ok: false; readonly error: string };

/** A quick look at one file: an image thumbnail or the start of a text file. */
export type FilePreview =
  | { readonly kind: "none" }
  | { readonly kind: "image"; readonly dataUrl: string }
  | { readonly kind: "text"; readonly text: string; readonly truncated: boolean }
  | { readonly kind: "too-big" };

export type FilePreviewResult = FilePreview | { readonly kind: "error"; readonly error: string };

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

/** The lower-case extension of a file name, without the dot, or undefined when it has none. */
export function fileExtension(name: string): string | undefined {
  const base = fileBaseName(name);
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return undefined;
  return base.slice(dot + 1).toLowerCase();
}

/** The type shown in the browser's Type column: "Folder", the uppercased extension, or "File". */
export function fileTypeLabel(entry: { readonly kind: "file" | "directory"; readonly name: string }): string {
  if (entry.kind === "directory") return "Folder";
  const ext = fileExtension(entry.name);
  return ext === undefined ? "File" : ext.toUpperCase();
}

const IMAGE_EXTENSIONS: ReadonlySet<string> = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif",
]);

const TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
  "txt", "md", "markdown", "json", "jsonc", "js", "mjs", "cjs", "ts", "tsx", "jsx", "css", "scss",
  "html", "htm", "xml", "svg", "yml", "yaml", "csv", "tsv", "log", "ini", "toml", "sh", "bash", "zsh",
  "py", "rb", "go", "rs", "java", "kt", "c", "h", "cc", "cpp", "hpp", "gradle", "properties", "cfg",
  "conf", "env", "gitignore", "sql",
]);

export type PreviewFileKind = "image" | "text" | "other";

/** Which kind of preview a file name supports, by extension. */
export function previewFileKind(name: string): PreviewFileKind {
  const ext = fileExtension(name);
  if (ext === undefined) return "other";
  if (IMAGE_EXTENSIONS.has(ext)) return "image";
  if (TEXT_EXTENSIONS.has(ext)) return "text";
  return "other";
}

/** The MIME type for an image data URL, by extension; falls back to JPEG. */
export function imageMimeType(name: string): string {
  switch (fileExtension(name)) {
    case "png":
      return "image/png";
    case "gif":
      return "image/gif";
    case "webp":
      return "image/webp";
    case "bmp":
      return "image/bmp";
    case "ico":
      return "image/x-icon";
    case "avif":
      return "image/avif";
    default:
      return "image/jpeg";
  }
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
