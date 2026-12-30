import { describe, expect, it } from "vitest";
import { encodeProCommand, ProControlParser } from "./pro-camera-control.js";

function jsonFrame(value: unknown): Buffer {
  const payload = Buffer.from(JSON.stringify(value), "utf8");
  const frame = Buffer.alloc(5 + payload.length);
  frame[0] = 0x4a;
  frame.writeInt32BE(payload.length, 1);
  payload.copy(frame, 5);
  return frame;
}

function pictureFrame(data: Uint8Array): Buffer {
  const frame = Buffer.alloc(5 + data.length);
  frame[0] = 0x50;
  frame.writeInt32BE(data.length, 1);
  frame.set(data, 5);
  return frame;
}

describe("pro camera control wire", () => {
  it("encodes commands and parses JSON and pictures split at any byte", () => {
    const encoded = encodeProCommand({ id: 1, do: "set", change: { iso: 200 } });
    expect(encoded[0]).toBe(0x4a);
    expect(encoded.readInt32BE(1)).toBe(encoded.length - 5);
    expect(JSON.parse(encoded.subarray(5).toString("utf8"))).toEqual({ id: 1, do: "set", change: { iso: 200 } });

    const stream = Buffer.concat([
      jsonFrame({ event: "measured", measured: { lens: "0", iso: 100, shutterNs: 4_000_000, aperture: 1.8, focus: 1, focusState: "focused", zoom: 1 } }),
      jsonFrame({ event: "photo", id: 2, index: 0, of: 1, photo: { format: "jpeg", width: 10, height: 10, iso: 100, shutterNs: 4_000_000, aperture: 1.8, equivalentMm: 24, ev: 0, bytes: 3 } }),
      pictureFrame(Uint8Array.from([1, 2, 3])),
      jsonFrame({ id: 2, ok: true }),
    ]);
    const parser = new ProControlParser();
    const messages = [];
    for (const byte of stream) messages.push(...parser.feed(Uint8Array.from([byte])));
    expect(messages.map((message) => message.type)).toEqual(["json", "json", "picture", "json"]);
    expect(messages[0]).toMatchObject({ type: "json", answer: { event: "measured" } });
    expect(messages[2]).toMatchObject({ type: "picture", data: Uint8Array.from([1, 2, 3]) });
    expect(messages[3]).toMatchObject({ type: "json", answer: { id: 2, ok: true } });
  });

  it("rejects unknown types, invalid lengths, invalid JSON and wrong shapes", () => {
    const badType = Buffer.from([0x41, 0, 0, 0, 1, 1]);
    expect(() => new ProControlParser().feed(badType)).toThrow(/unknown control message/);
    const badLength = Buffer.from([0x4a, 0xff, 0xff, 0xff, 0xff]);
    expect(() => new ProControlParser().feed(badLength)).toThrow(/invalid control message length/);
    const badJson = Buffer.from([0x4a, 0, 0, 0, 2, 0x7b, 0x7b]);
    expect(() => new ProControlParser().feed(badJson)).toThrow(/invalid JSON line/);
    expect(() => new ProControlParser().feed(jsonFrame({ id: "x", ok: true }))).toThrow(/does not understand/);
  });
});
