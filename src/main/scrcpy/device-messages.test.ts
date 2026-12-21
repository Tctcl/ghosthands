import { describe, expect, it } from "vitest";
import { DeviceMessageParser, type DeviceMessage } from "./device-messages.js";

const clipboard = [0, 0, 0, 0, 3, 0x68, 0xc3, 0xa9]; // "hé"
const ack = [1, 0, 0, 0, 0, 0, 0, 0, 7];
const uhid = [2, 0, 1, 0, 2, 0xaa, 0xbb];

describe("DeviceMessageParser", () => {
  it("parses each message type", () => {
    expect(new DeviceMessageParser().feed(new Uint8Array([...clipboard, ...ack, ...uhid]))).toEqual([
      { type: "clipboard", text: "hé" },
      { type: "ackClipboard", sequence: 7n },
      { type: "uhidOutput", id: 1, data: new Uint8Array([0xaa, 0xbb]) },
    ]);
  });

  it("waits for messages split across chunks", () => {
    const parser = new DeviceMessageParser();
    const messages: DeviceMessage[] = [];
    for (const byte of clipboard) messages.push(...parser.feed(new Uint8Array([byte])));
    expect(messages).toEqual([{ type: "clipboard", text: "hé" }]);
  });

  it("throws on an unknown type", () => {
    expect(() => new DeviceMessageParser().feed(new Uint8Array([9]))).toThrow(/Unknown device message type 9/);
  });
});
