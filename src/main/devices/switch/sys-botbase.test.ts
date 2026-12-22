import { describe, expect, it } from "vitest";
import {
  SysBotbaseClient,
  buildClickCommand,
  buildGetVersionCommand,
  buildPixelPeekCommand,
  buildPressCommand,
  buildReleaseCommand,
  buildStickCommand,
  buildTouchCommand,
  jpegSize,
  normalizeSysBotbaseButton,
  parseSysBotbaseVersion,
} from "./sys-botbase.js";
import { FakeByteSocket } from "./test-socket.js";

const JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0xd0, 0x05, 0x00, 0x03, 0x01, 0x22, 0x00, 0x02,
  0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9,
]);

describe("sys-botbase command formatting", () => {
  it("builds text commands with validated arguments", () => {
    expect(buildClickCommand(640, 360)).toBe("click 640 360\n");
    expect(buildTouchCommand(10, 20)).toBe("touch 10 20\n");
    expect(buildPressCommand("a")).toBe("press A\n");
    expect(buildReleaseCommand(" zr ")).toBe("release ZR\n");
    expect(buildStickCommand("left", -100, 200)).toBe("setStick LEFT -100 200\n");
    expect(buildStickCommand("right", 0, 0)).toBe("setStick RIGHT 0 0\n");
    expect(buildGetVersionCommand()).toBe("getVersion\n");
    expect(buildPixelPeekCommand()).toBe("pixelPeek\n");
  });

  it("rejects unknown buttons and out-of-range values", () => {
    expect(() => normalizeSysBotbaseButton("turbo")).toThrow(/Unknown Switch button/);
    expect(() => buildClickCommand(-1, 0)).toThrow(/x must be/);
    expect(() => buildStickCommand("left", 40000, 0)).toThrow(/Stick values/);
  });

  it("parses version replies and JPEG dimensions", () => {
    expect(parseSysBotbaseVersion("sys-botbase 2.4.0\n")).toBe("2.4.0");
    expect(parseSysBotbaseVersion("2.4")).toBe("2.4");
    expect(parseSysBotbaseVersion("no version here")).toBeUndefined();
    expect(jpegSize(JPEG)).toEqual({ width: 1280, height: 720 });
    expect(jpegSize(Buffer.from([1, 2, 3]))).toBeUndefined();
  });
});

describe("sys-botbase TCP client", () => {
  it("reads the version and closes the socket", async () => {
    const socket = new FakeByteSocket({ incoming: "2.4.0\n" });
    const client = new SysBotbaseClient({
      host: "192.168.1.50",
      open: async () => socket,
    });
    await expect(client.getVersion()).resolves.toBe("2.4.0");
    expect(socket.text).toBe("getVersion\n");
    expect(socket.closed).toBe(true);
  });

  it("sends input commands over one connection each", async () => {
    const sockets: FakeByteSocket[] = [];
    const client = new SysBotbaseClient({
      host: "192.168.1.50",
      open: async () => {
        const socket = new FakeByteSocket();
        sockets.push(socket);
        return socket;
      },
    });
    await client.click(100, 200);
    await client.press("HOME");
    await client.release("HOME");
    await client.setStick("right", 1000, -1000);
    await client.touch(5, 6);
    expect(sockets.map((socket) => socket.text)).toEqual([
      "click 100 200\n",
      "press HOME\n",
      "release HOME\n",
      "setStick RIGHT 1000 -1000\n",
      "touch 5 6\n",
    ]);
    expect(sockets.every((socket) => socket.closed)).toBe(true);
  });

  it("reads pixelPeek JPEG data up to the end marker", async () => {
    const socket = new FakeByteSocket({ incoming: Buffer.concat([JPEG, Buffer.from("trailing")]) });
    const client = new SysBotbaseClient({
      host: "192.168.1.50",
      open: async () => socket,
    });
    const image = await client.pixelPeek();
    expect(image.equals(JPEG)).toBe(true);
    expect(socket.text).toBe("pixelPeek\n");
    expect(socket.closed).toBe(true);
    expect(jpegSize(image)).toEqual({ width: 1280, height: 720 });
  });

  it("reports a timeout with a clear next step", async () => {
    const client = new SysBotbaseClient({
      host: "192.168.1.50",
      open: async () => new FakeByteSocket(),
    });
    await expect(client.getVersion()).rejects.toThrow(/timeout|line/i);
  });
});
