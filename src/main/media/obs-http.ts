import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { parseMediaSource, type MediaPacket } from "../../shared/media.js";
import type { MediaRelay } from "./relay.js";

/** A viewer that falls this far behind skips to the next key frame. */
const MAX_WAITING_BYTES = 16 * 1024 * 1024;

export interface ObsHttpOptions {
  readonly port: number;
  readonly relay: Pick<MediaRelay, "watch">;
  /** Checks the secret in the address. False while the user has never copied an address. */
  readonly checkKey: (key: string) => boolean;
}

/** One message of the stream: length, type (0 config, 1 key frame, 2 frame, 3 stopped, 4 turn), then its content. */
export function encodeMediaPacket(packet: MediaPacket): Buffer {
  if (packet.kind === "frame") {
    const head = Buffer.alloc(13);
    head.writeUInt32BE(packet.data.length + 9, 0);
    head.writeUInt8(packet.key ? 1 : 2, 4);
    head.writeDoubleBE(packet.pts, 5);
    return Buffer.concat([head, packet.data]);
  }
  const body =
    packet.kind === "config" || packet.kind === "turn"
      ? Buffer.from(JSON.stringify(packet), "utf8")
      : Buffer.alloc(0);
  const head = Buffer.alloc(5);
  head.writeUInt32BE(body.length + 1, 0);
  head.writeUInt8(packet.kind === "config" ? 0 : packet.kind === "turn" ? 4 : 3, 4);
  return Buffer.concat([head, body]);
}

/** Runs in the OBS browser source. Shows nothing while the phone's screen or camera is off. */
const PLAYER = `
const canvas = document.querySelector("canvas");
const context = canvas.getContext("2d");
let decoder;
let waiting = true;
let codec;
let turn = 0;
const VALID_TURNS = [0, 90, 180, 270];
function clear() {
  if (decoder && decoder.state !== "closed") decoder.close();
  decoder = undefined;
  waiting = true;
  turn = 0;
  context.clearRect(0, 0, canvas.width, canvas.height);
}
function open() {
  if (decoder && decoder.state !== "closed") decoder.close();
  waiting = true;
  decoder = new VideoDecoder({
    output(frame) {
      const sideways = turn === 90 || turn === 270;
      const width = sideways ? frame.displayHeight : frame.displayWidth;
      const height = sideways ? frame.displayWidth : frame.displayHeight;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      if (turn === 0) {
        context.drawImage(frame, 0, 0);
      } else {
        context.save();
        context.translate(width / 2, height / 2);
        context.rotate((turn * Math.PI) / 180);
        context.drawImage(frame, -frame.displayWidth / 2, -frame.displayHeight / 2);
        context.restore();
      }
      frame.close();
    },
    error() { decoder = undefined; },
  });
  decoder.configure({ codec, optimizeForLatency: true });
}
function handle(type, view) {
  if (type === 0) { codec = JSON.parse(new TextDecoder().decode(view)).codec; open(); return; }
  if (type === 3) { clear(); return; }
  if (type === 4) {
    const next = JSON.parse(new TextDecoder().decode(view)).turn;
    turn = VALID_TURNS.includes(next) ? next : 0;
    return;
  }
  if (type !== 1 && type !== 2) return;
  if (type === 1 && !decoder && codec) open();
  if (!decoder || decoder.state !== "configured" || (waiting && type !== 1)) return;
  waiting = false;
  const pts = new DataView(view.buffer, view.byteOffset).getFloat64(0);
  decoder.decode(new EncodedVideoChunk({ type: type === 1 ? "key" : "delta", timestamp: pts, data: view.subarray(8) }));
}
async function play() {
  const response = await fetch(location.pathname + "/stream?turn=1", { cache: "no-store" });
  if (!response.ok) return;
  const reader = response.body.getReader();
  let chunks = [];
  let size = 0;
  let need = 4;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    chunks.push(value);
    size += value.length;
    if (size < need) continue;
    const all = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) { all.set(chunk, at); at += chunk.length; }
    const view = new DataView(all.buffer);
    let offset = 0;
    need = 4;
    while (size - offset >= 4) {
      const length = view.getUint32(offset);
      if (size - offset - 4 < length) { need = length + 4; break; }
      handle(all[offset + 4], all.subarray(offset + 5, offset + 4 + length));
      offset += 4 + length;
    }
    const rest = all.slice(offset);
    chunks = [rest];
    size = rest.length;
  }
}
(async () => {
  for (;;) {
    try { await play(); } catch {}
    clear();
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
})();
`;

function page(nonce: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Ghosthands source</title><style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}canvas{display:block;width:100vw;height:100vh;object-fit:contain}</style></head><body><canvas width="16" height="9"></canvas><script nonce="${nonce}">${PLAYER}</script></body></html>`;
}

function refuse(res: ServerResponse, status: number, message: string): void {
  res.writeHead(status, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
  res.end(message);
}

/**
 * Serves http://127.0.0.1:<port>/obs/<key>/<source> for OBS browser sources, and the video behind each.
 * Only this PC can reach it, and only with the random key in the address.
 */
export function createObsHandler(options: ObsHttpOptions): {
  readonly handle: (req: IncomingMessage, res: ServerResponse, url: URL) => void;
  /** Ends every running stream, after the key changed. */
  readonly closeAll: () => void;
} {
  const open = new Set<ServerResponse>();
  const hosts = [`127.0.0.1:${options.port}`, `localhost:${options.port}`];
  const handle = (req: IncomingMessage, res: ServerResponse, url: URL): void => {
    if (!hosts.includes((req.headers.host ?? "").toLowerCase()) || req.headers.origin !== undefined) {
      refuse(res, 403, "Ghosthands only accepts requests from this PC.");
      return;
    }
    if (req.method !== "GET") {
      refuse(res, 405, "Only GET is supported.");
      return;
    }
    const [, , key, ...rest] = url.pathname.split("/");
    if (key === undefined || !options.checkKey(key)) {
      refuse(res, 403, "This address is no longer valid. Copy a new one from Ghosthands.");
      return;
    }
    const stream = rest.at(-1) === "stream";
    const id = (stream ? rest.slice(0, -1) : rest).join("/");
    if (parseMediaSource(id) === undefined) {
      refuse(res, 404, "Ghosthands has no such video source.");
      return;
    }
    const common = {
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "same-origin",
    };
    if (!stream) {
      // OBS adds the user's own CSS to the page as an inline style.
      const nonce = randomBytes(16).toString("base64");
      res.writeHead(200, {
        ...common,
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'`,
      });
      res.end(page(nonce));
      return;
    }
    res.writeHead(200, { ...common, "content-type": "application/octet-stream" });
    res.flushHeaders();
    let skipping = false;
    // Pages from before turn packets existed do not ask for them and would try to decode them as video.
    const wantsTurn = url.searchParams.get("turn") === "1";
    const stop = options.relay.watch(
      id,
      (packet) => {
        if (packet.kind === "turn" && !wantsTurn) return;
        if (packet.kind === "frame") {
          if (skipping && !packet.key) return;
          skipping = res.writableLength > MAX_WAITING_BYTES;
          if (skipping) return;
        }
        res.write(encodeMediaPacket(packet));
      },
      { obs: true },
    );
    open.add(res);
    res.once("close", () => {
      open.delete(res);
      stop();
    });
  };
  return {
    handle,
    closeAll: () => {
      for (const res of open) res.destroy();
    },
  };
}
