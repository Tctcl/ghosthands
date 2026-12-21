import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { inflateRawSync } from "node:zlib";
import { PlatformToolsError } from "./errors.js";

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const EOCD_SIGNATURE = 0x06054b50;
const MAX_ENTRY_BYTES = 100 * 1024 * 1024;
const MAX_TOTAL_BYTES = 200 * 1024 * 1024;

export class ZipError extends PlatformToolsError {
  override name = "ZipError";
}

export interface ZipEntry {
  readonly name: string;
  readonly directory: boolean;
  readonly data: Buffer;
}

export interface ZipLimits {
  readonly maxEntryBytes?: number;
  readonly maxTotalBytes?: number;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let value = i;
    for (let bit = 0; bit < 8; bit++) {
      value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[i] = value >>> 0;
  }
  return table;
})();

export function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    const tableValue = CRC_TABLE[(crc ^ byte) & 0xff] ?? 0;
    crc = (crc >>> 8) ^ tableValue;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function need(buffer: Buffer, offset: number, length: number, what: string): void {
  if (offset < 0 || length < 0 || offset + length > buffer.length) {
    throw new ZipError(`The downloaded zip is incomplete (${what}). Try the download again.`);
  }
}

function findEndOfCentralDirectory(buffer: Buffer): number {
  if (buffer.length < 22) {
    throw new ZipError("The downloaded file is not a zip archive. Try the download again.");
  }
  const min = Math.max(0, buffer.length - 22 - 0xffff);
  for (let offset = buffer.length - 22; offset >= min; offset--) {
    if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) {
      const commentLength = buffer.readUInt16LE(offset + 20);
      if (offset + 22 + commentLength === buffer.length) return offset;
    }
  }
  throw new ZipError("The downloaded file is not a zip archive. Try the download again.");
}

function readZipEntryData(
  name: string,
  method: number,
  compressed: Buffer,
  uncompressedSize: number,
  maxEntryBytes: number,
): Buffer {
  if (method === 0) {
    if (compressed.length !== uncompressedSize) {
      throw new ZipError(`The stored zip entry has the wrong size: ${name}. Try the download again.`);
    }
    return Buffer.from(compressed);
  }
  if (method === 8) {
    let data: Buffer;
    try {
      data = inflateRawSync(compressed, { maxOutputLength: maxEntryBytes });
    } catch (error) {
      throw new ZipError(`Could not decompress ${name}. Try the download again.`, { cause: error });
    }
    if (data.length !== uncompressedSize) {
      throw new ZipError(`The decompressed zip entry has the wrong size: ${name}. Try the download again.`);
    }
    return data;
  }
  throw new ZipError(`The zip uses an unsupported compression method (${method}) for ${name}.`);
}

/** Reads a zip archive without dependencies. Supports stored and deflated entries. */
export function readZip(zip: Buffer, limits: ZipLimits = {}): ZipEntry[] {
  const maxEntryBytes = limits.maxEntryBytes ?? MAX_ENTRY_BYTES;
  const maxTotalBytes = limits.maxTotalBytes ?? MAX_TOTAL_BYTES;
  const eocd = findEndOfCentralDirectory(zip);
  const diskNumber = zip.readUInt16LE(eocd + 4);
  const centralDisk = zip.readUInt16LE(eocd + 6);
  const entriesOnDisk = zip.readUInt16LE(eocd + 8);
  const totalEntries = zip.readUInt16LE(eocd + 10);
  const centralSize = zip.readUInt32LE(eocd + 12);
  const centralOffset = zip.readUInt32LE(eocd + 16);
  if (diskNumber !== 0 || centralDisk !== 0 || entriesOnDisk !== totalEntries) {
    throw new ZipError("Multi-volume zip files are not supported.");
  }
  if (entriesOnDisk === 0xffff || totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new ZipError("Zip64 archives are not supported.");
  }
  need(zip, centralOffset, centralSize, "central directory");
  const entries: ZipEntry[] = [];
  let cursor = centralOffset;
  let totalBytes = 0;
  for (let index = 0; index < totalEntries; index++) {
    need(zip, cursor, 46, "central directory entry");
    if (zip.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
      throw new ZipError("The zip central directory is damaged. Try the download again.");
    }
    const flags = zip.readUInt16LE(cursor + 8);
    const method = zip.readUInt16LE(cursor + 10);
    const expectedCrc = zip.readUInt32LE(cursor + 16);
    const compressedSize = zip.readUInt32LE(cursor + 20);
    const uncompressedSize = zip.readUInt32LE(cursor + 24);
    const nameLength = zip.readUInt16LE(cursor + 28);
    const extraLength = zip.readUInt16LE(cursor + 30);
    const commentLength = zip.readUInt16LE(cursor + 32);
    const externalAttributes = zip.readUInt32LE(cursor + 38);
    const localOffset = zip.readUInt32LE(cursor + 42);
    need(zip, cursor + 46, nameLength + extraLength + commentLength, "central directory entry name");
    const name = zip.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    cursor += 46 + nameLength + extraLength + commentLength;

    if ((flags & 0x1) !== 0) throw new ZipError(`Encrypted zip entries are not supported: ${name}.`);
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new ZipError("Zip64 archives are not supported.");
    }
    const unixMode = externalAttributes >>> 16;
    if ((unixMode & 0o170000) === 0o120000) {
      throw new ZipError(`The zip contains a symbolic link: ${name}.`);
    }
    if (uncompressedSize > maxEntryBytes) {
      throw new ZipError(`The zip entry is too large: ${name}.`);
    }
    if (uncompressedSize > maxTotalBytes - totalBytes) {
      throw new ZipError("The zip archive is too large to extract.");
    }
    need(zip, localOffset, 30, "local file header");
    if (zip.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) {
      throw new ZipError(`The zip local header is damaged: ${name}.`);
    }
    const localNameLength = zip.readUInt16LE(localOffset + 26);
    const localExtraLength = zip.readUInt16LE(localOffset + 28);
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    need(zip, dataOffset, compressedSize, `data of ${name}`);
    const compressed = zip.subarray(dataOffset, dataOffset + compressedSize);
    const data = readZipEntryData(name, method, compressed, uncompressedSize, maxEntryBytes);
    if (crc32(data) !== expectedCrc) {
      throw new ZipError(`The zip entry checksum does not match: ${name}. Try the download again.`);
    }
    totalBytes += data.length;
    entries.push({ name, directory: name.endsWith("/") || name.endsWith("\\"), data });
  }
  return entries;
}

/**
 * Turns a zip entry name into a safe path under platform-tools/.
 * Rejects "..", absolute paths, drive letters and anything outside platform-tools/.
 */
export function platformToolsEntryPath(name: string, directory: boolean): string {
  if (name.includes("\0")) throw new ZipError(`The zip contains an invalid path: ${JSON.stringify(name)}.`);
  const normalized = name.replaceAll("\\", "/");
  if (normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
    throw new ZipError(`The zip contains an absolute path or drive letter: ${name}.`);
  }
  const trimmed = directory ? normalized.replace(/\/+$/, "") : normalized;
  const segments = trimmed.split("/");
  if (segments.length === 0 || segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new ZipError(`The zip contains a path that could escape the destination: ${name}.`);
  }
  const first = segments[0];
  if (first !== "platform-tools") {
    throw new ZipError(`The zip contains an entry outside platform-tools/: ${name}.`);
  }
  if (!directory && segments.length < 2) {
    throw new ZipError(`The zip contains an entry that is not a file under platform-tools/: ${name}.`);
  }
  return segments.join("/");
}

/** Unpacks only platform-tools/ entries into destinationRoot/platform-tools/... */
export function extractPlatformTools(zip: Buffer, destinationRoot: string, limits: ZipLimits = {}): string[] {
  const entries = readZip(zip, limits);
  const root = resolve(destinationRoot);
  const targets: { readonly entry: ZipEntry; readonly relative: string; readonly target: string }[] = [];
  // Check every path before writing anything, so a bad entry leaves no partial unpack.
  for (const entry of entries) {
    const relative = platformToolsEntryPath(entry.name, entry.directory);
    const target = resolve(root, ...relative.split("/"));
    if (target !== root && !target.startsWith(`${root}${sep}`)) {
      throw new ZipError(`The zip entry escapes the destination: ${entry.name}.`);
    }
    targets.push({ entry, relative, target });
  }
  const extracted: string[] = [];
  for (const { entry, relative, target } of targets) {
    if (entry.directory) {
      mkdirSync(target, { recursive: true });
      continue;
    }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, entry.data);
    extracted.push(relative);
  }
  return extracted;
}
