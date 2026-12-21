import type { SdcardFolderInfo } from "../../shared/rescue.js";

/** Known folders on /sdcard with friendly labels. Others from the listing appear by name. */
export const SDCARD_PRESETS: readonly { readonly path: string; readonly label: string }[] = [
  { path: "DCIM", label: "Photos and videos (DCIM)" },
  { path: "Pictures", label: "Pictures" },
  { path: "Download", label: "Download" },
  { path: "Documents", label: "Documents" },
  { path: "Android/media/com.whatsapp/WhatsApp/Media", label: "WhatsApp media" },
];

const SAFE_SEGMENT = /^[A-Za-z0-9 ._+-]{1,100}$/;

function safeTopLevelName(name: string): boolean {
  return SAFE_SEGMENT.test(name) && !name.includes("/") && !name.includes("\\") && name !== "." && name !== "..";
}

/**
 * Parse `adb shell ls -1p /sdcard`. Directories end with "/" and files do not.
 * Returns the known preset folders first, then any other top-level folders.
 */
export function parseSdcardFolders(output: string, whatsappAvailable = false): SdcardFolderInfo[] {
  const found = new Set<string>();
  const allSafe = new Set<string>();
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    const name = line.endsWith("/") ? line.slice(0, -1).trim() : line;
    if (safeTopLevelName(name)) {
      allSafe.add(name);
      if (line.endsWith("/")) found.add(name);
    }
  }
  // If the phone's ls ignores -p and prints no trailing slash, fall back to all safe top-level names.
  const directories = found.size > 0 ? found : allSafe;
  const result: SdcardFolderInfo[] = [];
  for (const preset of SDCARD_PRESETS) {
    if (preset.path.includes("/")) {
      if (preset.path.startsWith("Android/media/com.whatsapp/") && whatsappAvailable) {
        result.push({ name: preset.path, path: `/sdcard/${preset.path}`, label: preset.label });
      }
      continue;
    }
    if (!directories.has(preset.path)) continue;
    directories.delete(preset.path);
    result.push({ name: preset.path, path: `/sdcard/${preset.path}`, label: preset.label });
  }
  for (const name of [...directories].toSorted((a, b) => a.localeCompare(b))) {
    result.push({ name, path: `/sdcard/${name}`, label: name });
  }
  return result;
}

export interface PullSummary {
  readonly filesPulled: number;
  readonly filesSkipped: number;
  readonly bytes?: number;
}

/** Parse the summary line `adb pull` prints, such as "/sdcard/DCIM/: 3 files pulled, 0 skipped. 1.2 MB/s (1234 bytes in 0.001s)". */
export function parseAdbPullOutput(output: string): PullSummary {
  const pulled = /(\d+)\s+files?\s+pulled|(\d+)\s+pulled/i.exec(output);
  const skipped = /(\d+)\s+(?:files?\s+)?skipped/i.exec(output);
  const bytes = /\((\d+)\s+bytes\s+in\b/i.exec(output) ?? /(\d+)\s+bytes\b/i.exec(output);
  const filesPulled = pulled === null ? 0 : Number.parseInt(pulled[1] ?? pulled[2] ?? "0", 10);
  const filesSkipped = skipped === null ? 0 : Number.parseInt(skipped[1] ?? "0", 10);
  const byteCount = bytes === null ? undefined : Number.parseInt(bytes[1] ?? "0", 10);
  return {
    filesPulled: Number.isFinite(filesPulled) ? filesPulled : 0,
    filesSkipped: Number.isFinite(filesSkipped) ? filesSkipped : 0,
    ...(byteCount === undefined || !Number.isFinite(byteCount) ? {} : { bytes: byteCount }),
  };
}

/** The local folder name for a pulled /sdcard folder: its last path segment. */
export function localFolderName(folder: string): string {
  const parts = folder.split("/").filter((part) => part !== "");
  return parts.at(-1) ?? "sdcard";
}

/** Human-readable byte size for summaries. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
