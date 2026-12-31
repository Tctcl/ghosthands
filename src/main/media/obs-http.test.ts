import { createServer, request, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { MediaPacket } from "../../shared/media.js";
import { createObsHandler, encodeMediaPacket } from "./obs-http.js";
import type { MediaSink } from "./relay.js";

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.closeAllConnections();
});

async function setup() {
  const sinks = new Map<string, MediaSink>();
  let handler: ReturnType<typeof createObsHandler> | undefined;
  const server = createServer((req, res) => handler?.handle(req, res, new URL(req.url ?? "/", "http://127.0.0.1")));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  handler = createObsHandler({
    port,
    checkKey: (key) => key === "secret",
    relay: {
      watch: (id, sink) => {
        sinks.set(id, sink);
        return () => sinks.delete(id);
      },
    },
  });
  const get = (path: string, headers: Record<string, string> = {}, method = "GET") =>
    new Promise<IncomingMessage>((resolve, reject) => {
      request({ host: "127.0.0.1", port, path, headers, method }, resolve).on("error", reject).end();
    });
  return { get, sinks, handler };
}

async function until(done: () => boolean): Promise<void> {
  while (!done()) await new Promise((resolve) => setTimeout(resolve, 5));
}

describe("OBS packets", () => {
  it("encodes a turn packet as its own kind", () => {
    const encoded = encodeMediaPacket({ kind: "turn", turn: 90 });
    expect(encoded.readUInt32BE(0)).toBe(encoded.length - 4);
    expect(encoded.readUInt8(4)).toBe(4);
    expect(JSON.parse(encoded.subarray(5).toString("utf8"))).toEqual({ kind: "turn", turn: 90 });
  });

  it("sends the turn only to the page that asks for it", async () => {
    const { get, sinks } = await setup();
    const oldResponse = await get("/obs/secret/camera/A/front/stream");
    const oldChunks: Buffer[] = [];
    oldResponse.on("data", (chunk: Buffer) => oldChunks.push(chunk));
    const packets: MediaPacket[] = [
      { kind: "config", codec: "avc1.42001f", width: 4, height: 2 },
      { kind: "turn", turn: 90 },
      { kind: "stopped" },
    ];
    for (const packet of packets) sinks.get("camera/A/front")?.(packet);
    const expectedOld = Buffer.concat(packets.filter((packet) => packet.kind !== "turn").map(encodeMediaPacket));
    await until(() => Buffer.concat(oldChunks).length >= expectedOld.length);
    expect(Buffer.concat(oldChunks)).toEqual(expectedOld);

    const newResponse = await get("/obs/secret/camera/A/front/stream?turn=1");
    const newChunks: Buffer[] = [];
    newResponse.on("data", (chunk: Buffer) => newChunks.push(chunk));
    for (const packet of packets) sinks.get("camera/A/front")?.(packet);
    const expectedNew = Buffer.concat(packets.map(encodeMediaPacket));
    await until(() => Buffer.concat(newChunks).length >= expectedNew.length);
    expect(Buffer.concat(newChunks)).toEqual(expectedNew);
    oldResponse.destroy();
    newResponse.destroy();
  });

  it("serves the turn decoder only to pages that ask for turns", async () => {
    const { get } = await setup();
    const res = await get("/obs/secret/camera/A/front");
    let html = "";
    res.on("data", (chunk: Buffer) => {
      html += chunk.toString("utf8");
    });
    await until(() => html.includes("</html>"));
    expect(html).toContain("/stream?turn=1");
    expect(html).toContain("type === 4");
    expect(html).toContain("type !== 1 && type !== 2");
    expect(html).toContain("context.rotate");
  });
});

describe("OBS addresses", () => {
  it("refuses other hosts, web pages, wrong keys, other methods and unknown sources", async () => {
    const { get } = await setup();
    const path = "/obs/secret/screen/A/main";
    expect((await get(path, { host: "evil.example" })).statusCode).toBe(403);
    expect((await get(path, { origin: "https://evil.example" })).statusCode).toBe(403);
    expect((await get("/obs/wrong/screen/A/main")).statusCode).toBe(403);
    expect((await get(path, {}, "POST")).statusCode).toBe(405);
    expect((await get("/obs/secret/files/A/main")).statusCode).toBe(404);
  });

  it("serves a page that may only talk to its own address", async () => {
    const { get } = await setup();
    const res = await get("/obs/secret/screen/A/main");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("streams packets until the viewer leaves or the key is renewed", async () => {
    const { get, sinks, handler } = await setup();
    const res = await get("/obs/secret/camera/A/front/stream");
    const chunks: Buffer[] = [];
    let closed = false;
    res.on("data", (chunk: Buffer) => chunks.push(chunk));
    res.on("error", () => undefined);
    res.on("close", () => {
      closed = true;
    });
    const packets: MediaPacket[] = [
      { kind: "config", codec: "avc1.42001f", width: 4, height: 2 },
      { kind: "frame", key: true, pts: 12.5, data: new Uint8Array([1, 2, 3]) },
      { kind: "stopped" },
    ];
    for (const packet of packets) sinks.get("camera/A/front")?.(packet);
    const expected = Buffer.concat(packets.map(encodeMediaPacket));
    await until(() => Buffer.concat(chunks).length >= expected.length);
    expect(Buffer.concat(chunks)).toEqual(expected);
    handler.closeAll();
    await until(() => closed && sinks.size === 0);
  });
});
