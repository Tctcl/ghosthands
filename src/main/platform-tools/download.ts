import { PlatformToolsError } from "./errors.js";

/** Google's current Windows platform-tools archive. */
export const PLATFORM_TOOLS_URL = "https://dl.google.com/android/repository/platform-tools-latest-windows.zip";
/** Stop a download that grows past this size. */
export const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;
/** Stop a download that takes longer than this. */
export const DOWNLOAD_TIMEOUT_MS = 120_000;

/** The part of fetch this module needs, so tests can pass a fake. */
export type PlatformToolsFetch = (
  url: string,
  init: { readonly signal: AbortSignal; readonly redirect: "follow" },
) => Promise<Response>;

export interface DownloadOptions {
  readonly fetch?: PlatformToolsFetch;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
}

function limitLabel(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
  return `${bytes} bytes`;
}

/** Downloads the platform-tools zip into memory, with a size limit and a timeout. */
export async function downloadPlatformToolsArchive(options: DownloadOptions = {}): Promise<Buffer> {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DOWNLOAD_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? MAX_ARCHIVE_BYTES;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(PLATFORM_TOOLS_URL, { signal: controller.signal, redirect: "follow" });
    if (!response.ok) {
      throw new PlatformToolsError(
        `Google's download server answered with status ${response.status}. Try again later, or install Android platform tools yourself.`,
      );
    }
    const lengthHeader = response.headers.get("content-length");
    if (lengthHeader !== null) {
      const declared = Number(lengthHeader);
      if (Number.isFinite(declared) && declared > maxBytes) {
        controller.abort();
        throw new PlatformToolsError(
          `The platform-tools download is larger than ${limitLabel(maxBytes)}. Install Android platform tools yourself, or set ADB_PATH.`,
        );
      }
    }
    const body = response.body;
    if (body === null) {
      const data = Buffer.from(await response.arrayBuffer());
      if (data.length > maxBytes) {
        throw new PlatformToolsError(
          `The platform-tools download is larger than ${limitLabel(maxBytes)}. Install Android platform tools yourself, or set ADB_PATH.`,
        );
      }
      return data;
    }
    const reader = body.getReader();
    const chunks: Buffer[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        controller.abort();
        throw new PlatformToolsError(
          `The platform-tools download is larger than ${limitLabel(maxBytes)}. Install Android platform tools yourself, or set ADB_PATH.`,
        );
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, total);
  } catch (error) {
    if (error instanceof PlatformToolsError) throw error;
    if (controller.signal.aborted) {
      throw new PlatformToolsError(
        `The platform-tools download timed out after ${Math.round(timeoutMs / 1000)} seconds. Check your internet connection and try again.`,
        { cause: error },
      );
    }
    throw new PlatformToolsError("Could not download platform-tools. Check your internet connection and try again.", {
      cause: error,
    });
  } finally {
    clearTimeout(timer);
  }
}
