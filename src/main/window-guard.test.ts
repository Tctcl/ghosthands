import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { isAppPageUrl, isSafeExternalUrl, type AppPageOptions } from "./window-guard.js";

const indexFile = join("C:\\", "Ghosthands", "out", "renderer", "index.html");
const indexUrl = pathToFileURL(indexFile).toString();

function options(overrides: Partial<AppPageOptions> = {}): AppPageOptions {
  return {
    isPackaged: false,
    rendererDevUrl: "http://localhost:5173",
    rendererIndexPath: indexFile,
    ...overrides,
  };
}

describe("app page url guard", () => {
  it("allows the dev server origin in development", () => {
    const dev = options();
    expect(isAppPageUrl("http://localhost:5173/", dev)).toBe(true);
    expect(isAppPageUrl("http://localhost:5173/?popout=1", dev)).toBe(true);
    expect(isAppPageUrl("http://localhost:5173/src/main.tsx", dev)).toBe(true);
    expect(isAppPageUrl("http://localhost:5174/", dev)).toBe(false);
    expect(isAppPageUrl("https://localhost:5173/", dev)).toBe(false);
    expect(isAppPageUrl("https://example.com/", dev)).toBe(false);
    expect(isAppPageUrl(indexUrl, dev)).toBe(false);
  });

  it("allows only the renderer index file when packaged", () => {
    const packaged = options({ isPackaged: true });
    expect(isAppPageUrl(indexUrl, packaged)).toBe(true);
    expect(isAppPageUrl(`${indexUrl}?popout=1&serial=abc`, packaged)).toBe(true);
    expect(isAppPageUrl("http://localhost:5173/", packaged)).toBe(false);
    expect(isAppPageUrl(pathToFileURL(join("C:\\", "Ghosthands", "out", "renderer", "other.html")).toString(), packaged)).toBe(false);
    expect(isAppPageUrl("file:///etc/passwd", packaged)).toBe(false);
  });

  it("accepts the same file with another drive letter case or escaping", () => {
    const spaced = join("C:\\", "Users", "Zoë Smith", "Ghosthands", "index.html");
    const url = pathToFileURL(spaced).toString();
    const installed = options({ isPackaged: true, rendererIndexPath: spaced });
    expect(isAppPageUrl(url, installed)).toBe(true);
    expect(isAppPageUrl(url.replace("/C:/", "/c:/"), installed)).toBe(true);
    expect(isAppPageUrl(url.replaceAll("%20", " "), installed)).toBe(true);
  });

  it("falls back to the renderer index file when no dev server is configured", () => {
    const noDev = options({ rendererDevUrl: undefined });
    expect(isAppPageUrl(indexUrl, noDev)).toBe(true);
    expect(isAppPageUrl(`${indexUrl}?reset=1`, noDev)).toBe(true);
    expect(isAppPageUrl("http://localhost:5173/", noDev)).toBe(false);
  });

  it("rejects unparseable urls", () => {
    expect(isAppPageUrl("", options())).toBe(false);
    expect(isAppPageUrl("not a url", options())).toBe(false);
    expect(isAppPageUrl("javascript:alert(1)", options())).toBe(false);
  });
});

describe("outside link guard", () => {
  it("allows only http and https links", () => {
    expect(isSafeExternalUrl("https://example.com/path")).toBe(true);
    expect(isSafeExternalUrl("http://example.com/path")).toBe(true);
    expect(isSafeExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeExternalUrl("file:///etc/passwd")).toBe(false);
    expect(isSafeExternalUrl("not a url")).toBe(false);
  });
});
