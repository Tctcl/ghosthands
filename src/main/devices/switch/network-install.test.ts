import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildAwooUrlList,
  buildAwooUrls,
  findLanAddress,
  parseByteRange,
  startNetworkInstallServer,
} from "./network-install.js";

function drop(port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: "127.0.0.1", port }, () => {
      socket.write("DROP / HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n");
      socket.end();
    });
    socket.resume();
    socket.on("close", () => resolve());
    socket.on("error", reject);
  });
}

describe("Awoo network install protocol", () => {
  it("builds a big-endian length-prefixed newline URL list", () => {
    const payload = buildAwooUrlList(["http://192.168.1.2:5000/0/a.nsp", "http://192.168.1.2:5000/1/b.xci"]);
    const length = payload.readUInt32BE(0);
    expect(length).toBe(payload.length - 4);
    expect(payload.subarray(4).toString("utf8")).toBe(
      "http://192.168.1.2:5000/0/a.nsp\nhttp://192.168.1.2:5000/1/b.xci\n",
    );
    expect(() => buildAwooUrlList(["http://x/\nDROP"])).toThrow(/line breaks/);
    expect(() => buildAwooUrlList([])).toThrow(/at least one/);
  });

  it("parses byte ranges and picks a private LAN IPv4 address", () => {
    expect(parseByteRange("bytes=2-5", 10)).toEqual({ start: 2, end: 5 });
    expect(parseByteRange("bytes=7-", 10)).toEqual({ start: 7, end: 9 });
    expect(parseByteRange("bytes=-3", 10)).toEqual({ start: 7, end: 9 });
    expect(parseByteRange("bytes=20-", 10)).toBe("invalid");
    expect(parseByteRange(undefined, 10)).toBeUndefined();
    expect(
      findLanAddress({
        loopback: [{ address: "127.0.0.1", family: "IPv4", internal: true }],
        wifi: [{ address: "192.168.1.20", family: "IPv4", internal: false }],
      }),
    ).toBe("192.168.1.20");
    expect(findLanAddress({ none: [{ address: "169.254.2.3", family: "IPv4", internal: false }] })).toBeUndefined();
  });

  it("serves only the picked files over HTTP with Range and stops on DROP", async () => {
    const root = mkdtempSync(join(tmpdir(), "gh-switch-net-"));
    const first = join(root, "game one.nsp");
    const second = join(root, "cart.xci");
    writeFileSync(first, "0123456789");
    writeFileSync(second, "cart");
    const server = await startNetworkInstallServer({
      host: "127.0.0.1",
      files: [
        { name: "game one.nsp", path: first, size: 10 },
        { name: "cart.xci", path: second, size: 4 },
      ],
      timeoutMs: 10_000,
    });
    try {
      expect(server.port).toBeGreaterThan(0);
      expect(server.urls[0]).toBe(`http://127.0.0.1:${server.port}/0/game%20one.nsp`);
      const head = await fetch(server.urls[0] ?? "", { method: "HEAD" });
      expect(head.status).toBe(200);
      expect(head.headers.get("accept-ranges")).toBe("bytes");
      expect(head.headers.get("content-length")).toBe("10");

      const ranged = await fetch(server.urls[0] ?? "", { headers: { Range: "bytes=2-5" } });
      expect(ranged.status).toBe(206);
      expect(ranged.headers.get("content-range")).toBe("bytes 2-5/10");
      expect(await ranged.text()).toBe("2345");

      const missing = await fetch(`http://127.0.0.1:${server.port}/0/other.nsp`);
      expect(missing.status).toBe(404);

      await drop(server.port);
      await expect(server.done).resolves.toBe("dropped");
    } finally {
      await server.stop();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("builds encoded URLs for every file", () => {
    expect(
      buildAwooUrls("192.168.1.20", 40000, [
        { name: "a b.nsp", path: "/tmp/a", size: 1 },
        { name: "c.xci", path: "/tmp/c", size: 2 },
      ]),
    ).toEqual([
      "http://192.168.1.20:40000/0/a%20b.nsp",
      "http://192.168.1.20:40000/1/c.xci",
    ]);
  });
});
