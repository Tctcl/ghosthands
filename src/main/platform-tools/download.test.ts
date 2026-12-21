import { describe, expect, it } from "vitest";
import {
  downloadPlatformToolsArchive,
  PLATFORM_TOOLS_URL,
  type PlatformToolsFetch,
} from "./download.js";

const archiveResponse: PlatformToolsFetch = async () =>
  new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]), { status: 200 });
const notFoundFetch: PlatformToolsFetch = async () => new Response("not found", { status: 404 });
const oversizedFetch: PlatformToolsFetch = async () =>
  new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-length": "100" } });
const streamedOversizedFetch: PlatformToolsFetch = async () => {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(40));
      controller.enqueue(new Uint8Array(40));
      controller.close();
    },
  });
  return new Response(body, { status: 200 });
};
const hangingFetch: PlatformToolsFetch = (_url, init) =>
  new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => {
      reject(new DOMException("Aborted", "AbortError"));
    });
  });
const networkFailureFetch: PlatformToolsFetch = async () => {
  throw new Error("getaddrinfo ENOTFOUND dl.google.com");
};

describe("downloadPlatformToolsArchive", () => {
  it("downloads the archive from Google", async () => {
    const requestedUrls: string[] = [];
    const fakeFetch: PlatformToolsFetch = async (url) => {
      requestedUrls.push(url);
      return archiveResponse(url, { signal: new AbortController().signal, redirect: "follow" });
    };
    const archive = await downloadPlatformToolsArchive({ fetch: fakeFetch });
    expect(requestedUrls).toEqual([PLATFORM_TOOLS_URL]);
    expect(archive.length).toBe(7);
    expect(archive[0]).toBe(0x50);
  });

  it("reports an HTTP error with the status", async () => {
    await expect(downloadPlatformToolsArchive({ fetch: notFoundFetch })).rejects.toThrow(/status 404/);
  });

  it("rejects a declared length over the limit", async () => {
    await expect(downloadPlatformToolsArchive({ fetch: oversizedFetch, maxBytes: 50 })).rejects.toThrow(/larger than/);
  });

  it("stopped reading a streamed body over the limit", async () => {
    await expect(downloadPlatformToolsArchive({ fetch: streamedOversizedFetch, maxBytes: 50 })).rejects.toThrow(
      /larger than/,
    );
  });

  it("times out when the server does not answer", async () => {
    await expect(downloadPlatformToolsArchive({ fetch: hangingFetch, timeoutMs: 10 })).rejects.toThrow(/timed out/);
  });

  it("explains a network failure", async () => {
    await expect(downloadPlatformToolsArchive({ fetch: networkFailureFetch })).rejects.toThrow(
      /Check your internet connection/,
    );
  });
});
