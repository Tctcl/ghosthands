import {
  compareSwitchVersions,
  type SwitchSigpatchMetadata,
} from "../../../shared/switch.js";
import { readZip, type ZipEntry } from "../../platform-tools/unzip.js";
import { SwitchReleaseError, safeSdEntryPath, type SwitchSdFile } from "./releases.js";

/** Sigpatch packages selected by the user: only atmosphere/ paths are written to the SD folder. */

const MAX_SIGPATCH_TOTAL_BYTES = 200 * 1024 * 1024;
const MAX_METADATA_BYTES = 64 * 1024;
const VERSION_PATTERN = /\d+\.\d+(?:\.\d+)?/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function versionFromValue(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    const text = String(value);
    return VERSION_PATTERN.test(text) ? text : undefined;
  }
  if (typeof value !== "string") return undefined;
  const match = VERSION_PATTERN.exec(value);
  return match?.[0];
}

function keyVersion(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const [key, value] of Object.entries(record)) {
    const normalized = key.toLowerCase().replaceAll("_", "").replaceAll("-", "").replaceAll(" ", "");
    if (!keys.includes(normalized)) continue;
    const version = versionFromValue(value);
    if (version !== undefined) return version;
  }
  return undefined;
}

function collectJsonMetadata(
  value: unknown,
  depth: number,
  out: { atmosphereVersion?: string; firmwareVersion?: string },
): void {
  if (depth > 3 || !isRecord(value)) return;
  const atmosphere =
    keyVersion(value, ["atmosphere", "atmosphereversion", "targetatmosphere", "atm", "atmversion"]) ??
    out.atmosphereVersion;
  const firmware =
    keyVersion(value, ["firmware", "firmwareversion", "targetfirmware", "fw", "fwversion"]) ??
    out.firmwareVersion;
  if (atmosphere !== undefined) out.atmosphereVersion = atmosphere;
  if (firmware !== undefined) out.firmwareVersion = firmware;
  for (const nested of Object.values(value)) {
    if (Array.isArray(nested)) {
      for (const item of nested) collectJsonMetadata(item, depth + 1, out);
    } else if (isRecord(nested)) {
      collectJsonMetadata(nested, depth + 1, out);
    }
  }
}

function baseName(path: string): string {
  const parts = path.split("/").filter((part) => part !== "");
  return (parts.at(-1) ?? "").toLowerCase();
}

/** Reads version targets from optional manifest JSON or README text inside a sigpatch zip. */
export function parseSigpatchMetadata(entries: readonly ZipEntry[]): SwitchSigpatchMetadata {
  const found: { atmosphereVersion?: string; firmwareVersion?: string } = {};
  for (const entry of entries) {
    if (entry.directory || entry.data.length === 0 || entry.data.length > MAX_METADATA_BYTES) continue;
    const name = entry.name.replaceAll("\\", "/");
    const base = baseName(name);
    if (base.endsWith(".json")) {
      try {
        collectJsonMetadata(JSON.parse(entry.data.toString("utf8")) as unknown, 0, found);
      } catch {
        // Not every JSON file is a manifest; ignore unreadable ones.
      }
      continue;
    }
    const textLike = /\.(txt|md)$/.test(base) && /(readme|manifest|info|sigpatch|version|patch)/.test(base);
    if (!textLike) continue;
    const text = entry.data.toString("utf8");
    for (const line of text.split(/\r?\n/)) {
      if (found.atmosphereVersion === undefined) {
        const atmosphere = /\b(?:atmosphere|atm)\b[^\d\n]{0,24}(\d+\.\d+(?:\.\d+)?)/i.exec(line);
        if (atmosphere?.[1] !== undefined) found.atmosphereVersion = atmosphere[1];
      }
      if (found.firmwareVersion === undefined) {
        const firmware = /\b(?:firmware|fw)\b[^\d\n]{0,24}(\d+\.\d+(?:\.\d+)?)/i.exec(line);
        if (firmware?.[1] !== undefined) found.firmwareVersion = firmware[1];
      }
    }
  }
  return {
    ...(found.atmosphereVersion === undefined ? {} : { atmosphereVersion: found.atmosphereVersion }),
    ...(found.firmwareVersion === undefined ? {} : { firmwareVersion: found.firmwareVersion }),
  };
}

export interface SigpatchPlan {
  readonly files: readonly SwitchSdFile[];
  readonly skipped: number;
  readonly metadata: SwitchSigpatchMetadata;
}

/** Reads a sigpatch zip and keeps only files under atmosphere/. */
export function planSigpatchSdFiles(archive: Buffer): SigpatchPlan {
  const entries = readZip(archive, { maxTotalBytes: MAX_SIGPATCH_TOTAL_BYTES });
  const metadata = parseSigpatchMetadata(entries);
  const files = new Map<string, Buffer>();
  let skipped = 0;
  for (const entry of entries) {
    const path = safeSdEntryPath(entry.name, entry.directory);
    if (entry.directory) continue;
    if (!path.toLowerCase().startsWith("atmosphere/")) {
      skipped += 1;
      continue;
    }
    if (files.has(path)) throw new SwitchReleaseError(`The zip has two files named ${path}.`);
    files.set(path, entry.data);
  }
  if (files.size === 0) {
    throw new SwitchReleaseError(
      "The zip has no atmosphere/ files. Pick a sigpatch package that extracts into atmosphere/.",
    );
  }
  return {
    files: [...files.entries()].map(([path, data]) => ({ path, data })),
    skipped,
    metadata,
  };
}

export interface InstalledSwitchVersions {
  readonly atmosphereVersion?: string;
  readonly firmwareVersion?: string;
}

/** Checks the package's declared targets against the installed Atmosphere and firmware. */
export function checkSigpatchTargets(
  metadata: SwitchSigpatchMetadata,
  installed: InstalledSwitchVersions,
): string | undefined {
  if (metadata.atmosphereVersion !== undefined) {
    const current = installed.atmosphereVersion?.trim();
    if (current === undefined || current === "") {
      return `This sigpatch package targets Atmosphere ${metadata.atmosphereVersion}, but Ghosthands could not read the installed Atmosphere version. Probe the Switch first, then try again.`;
    }
    if (compareSwitchVersions(metadata.atmosphereVersion, current) !== 0) {
      return `This sigpatch package targets Atmosphere ${metadata.atmosphereVersion}, but the Switch has Atmosphere ${current}. Install the package for your Atmosphere version, then try again.`;
    }
  }
  if (metadata.firmwareVersion !== undefined) {
    const current = installed.firmwareVersion?.trim();
    if (current === undefined || current === "") {
      return `This sigpatch package targets firmware ${metadata.firmwareVersion}, but Ghosthands could not read the installed firmware version. Check your firmware matches before installing.`;
    }
    if (compareSwitchVersions(metadata.firmwareVersion, current) !== 0) {
      return `This sigpatch package targets firmware ${metadata.firmwareVersion}, but the Switch has firmware ${current}. Install the package for your firmware, then try again.`;
    }
  }
  return undefined;
}
