import { pathToFileURL } from "node:url";

export interface AppPageOptions {
  /** True for an installed build, where only the packaged renderer file is allowed. */
  readonly isPackaged: boolean;
  /** The renderer dev server URL, set only while developing. */
  readonly rendererDevUrl: string | undefined;
  /** Path to the built renderer index.html. */
  readonly rendererIndexPath: string;
}

function parseUrl(raw: string): URL | undefined {
  try {
    return new URL(raw);
  } catch {
    return undefined;
  }
}

/** A file URL's path for comparing: Chromium and Node differ in drive letter case and escaping. */
function comparablePath(url: URL): string {
  try {
    return decodeURIComponent(url.pathname).toLowerCase();
  } catch {
    return url.pathname.toLowerCase();
  }
}

/** Whether a link may open in the user's browser. Only web addresses, never scripts or local files. */
export function isSafeExternalUrl(rawUrl: string): boolean {
  const candidate = parseUrl(rawUrl);
  return candidate !== undefined && (candidate.protocol === "http:" || candidate.protocol === "https:");
}

/**
 * Whether a URL is one of the app's own pages: in development only the renderer
 * dev server's origin, otherwise only the built renderer index.html file.
 */
export function isAppPageUrl(rawUrl: string, options: AppPageOptions): boolean {
  const candidate = parseUrl(rawUrl);
  if (candidate === undefined) return false;
  if (!options.isPackaged && options.rendererDevUrl !== undefined) {
    const dev = parseUrl(options.rendererDevUrl);
    return dev !== undefined && candidate.origin === dev.origin;
  }
  const expected = parseUrl(pathToFileURL(options.rendererIndexPath).toString());
  if (expected === undefined) return false;
  return (
    candidate.protocol === expected.protocol &&
    candidate.host === expected.host &&
    comparablePath(candidate) === comparablePath(expected)
  );
}
