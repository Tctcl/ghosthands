import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import type { DeviceVideoFrame } from "../../../shared/devices.js";
import {
  SYSDVR_CONTENT_DATA,
  SYSDVR_CONTENT_ERROR,
  SYSDVR_CONTENT_MULTINAL,
  SYSDVR_PACKET_MAGIC,
  SYSDVR_TYPE_AUDIO,
  SYSDVR_TYPE_VIDEO,
  SysDvrClient,
  checkSysDvrHello,
  encodeSysDvrHandshakeRequest,
  ffmpegRtspArgs,
  handshakeResultMessage,
  parseSysDvrErrorPacket,
  parseSysDvrPacketHeader,
  rtspUrl,
  type SysDvrChild,
} from "./sysdvr.js";
import { FakeByteSocket } from "./test-socket.js";

function packet(data: Buffer, meta: number, timestampUs = 1_500_000n): Buffer {
  const header = Buffer.alloc(18);
  header.writeUInt32LE(SYSDVR_PACKET_MAGIC, 0);
  header.writeUInt32LE(data.length, 4);
  header.writeBigUInt64LE(timestampUs, 8);
  header.writeUInt8(meta, 16);
  header.writeUInt8(0xff, 17);
  return Buffer.concat([header, data]);
}

function handshakeOk(): Buffer {
  const result = Buffer.alloc(4);
  result.writeUInt32LE(6, 0);
  return result;
}

function streamSocket(payloads: readonly Buffer[]): FakeByteSocket {
  const socket = new FakeByteSocket({
    incoming: "SysDVR|02\0",
    onWrite: () => {
      socket.push(Buffer.concat([handshakeOk(), ...payloads]));
    },
  });
  return socket;
}

class FakeChild implements SysDvrChild {
  readonly stdout = new EventEmitter();
  readonly stderr = new EventEmitter();
  private readonly exitListeners: Array<(code: number | null) => void> = [];
  private readonly errorListeners: Array<(error: Error) => void> = [];
  killed = false;

  once(event: "exit", listener: (code: number | null) => void): this;
  once(event: "error", listener: (error: Error) => void): this;
  once(
    event: "exit" | "error",
    listener: ((code: number | null) => void) | ((error: Error) => void),
  ): this {
    if (event === "exit") this.exitListeners.push(listener as (code: number | null) => void);
    else this.errorListeners.push(listener as (error: Error) => void);
    return this;
  }

  kill(): boolean {
    this.killed = true;
    return true;
  }
}

describe("SysDVR protocol helpers", () => {
  it("encodes the 16-byte handshake request", () => {
    const video = encodeSysDvrHandshakeRequest("video");
    expect(video.length).toBe(16);
    expect(video.readUInt32LE(0)).toBe(0xaaaaaaaa);
    expect(video.subarray(4, 6).toString("ascii")).toBe("02");
    expect(video.readUInt8(6)).toBe(SYSDVR_TYPE_VIDEO);
    expect(video.readUInt8(7)).toBe(0x02);
    expect(video.readUInt8(8)).toBe(0);
    const audio = encodeSysDvrHandshakeRequest("audio");
    expect(audio.readUInt8(6)).toBe(SYSDVR_TYPE_AUDIO);
    expect(audio.readUInt8(7)).toBe(0);
    expect(audio.readUInt8(8)).toBe(3);
    expect(handshakeResultMessage(6)).toMatch(/accepted/);
    expect(handshakeResultMessage(1)).toMatch(/protocol/);
  });

  it("parses packet headers and rejects bad streams", () => {
    const header = packet(Buffer.from("abc"), SYSDVR_TYPE_VIDEO | SYSDVR_CONTENT_DATA | SYSDVR_CONTENT_MULTINAL).subarray(0, 18);
    const parsed = parseSysDvrPacketHeader(header, "video");
    expect(parsed.dataSize).toBe(3);
    expect(parsed.timestampUs).toBe(1_500_000n);
    expect(parsed.metaData).toBe(0x15);
    expect(() => parseSysDvrPacketHeader(header, "audio")).toThrow(/audio socket/);
    const badMagic = Buffer.from(header);
    badMagic.writeUInt32LE(0x12345678, 0);
    expect(() => parseSysDvrPacketHeader(badMagic)).toThrow(/magic/);
    const huge = Buffer.from(header);
    huge.writeUInt32LE(0x54001, 4);
    expect(() => parseSysDvrPacketHeader(huge, "video")).toThrow(/too large/);
  });

  it("describes error packets and hello strings", () => {
    const error = Buffer.alloc(32);
    error.writeUInt32LE(1, 0);
    error.writeUInt32LE(42, 4);
    expect(parseSysDvrErrorPacket(error)).toContain("capture error (code 42)");
    expect(checkSysDvrHello(Buffer.from("SysDVR|02\0", "ascii"))).toBe(true);
    expect(checkSysDvrHello(Buffer.from("HTTP/1.1", "ascii"))).toBe(false);
    expect(rtspUrl("192.168.1.50")).toBe("rtsp://192.168.1.50:6666/");
    const args = ffmpegRtspArgs("rtsp://192.168.1.50:6666/");
    expect(args).toContain("-rtsp_transport");
    expect(args).toContain("pipe:1");
  });
});

describe("SysDVR TCP bridge stream client", () => {
  it("handshakes the video socket and emits H.264 packets", async () => {
    const videoPayload = Buffer.from([0x00, 0x00, 0x00, 0x01, 0x65]);
    const videoSocket = streamSocket([packet(videoPayload, SYSDVR_TYPE_VIDEO | SYSDVR_CONTENT_DATA)]);
    const frames: DeviceVideoFrame[] = [];
    const client = new SysDvrClient({
      host: "192.168.1.50",
      open: async ({ port }) => {
        if (port === 9911) return videoSocket;
        throw new Error("audio is off");
      },
    });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("No frame arrived.")), 1_000);
      void client.start((frame) => {
        frames.push(frame);
        clearTimeout(timer);
        resolve();
      }).catch(reject);
    });
    expect(client.running).toBe(true);
    expect(frames[0]?.kind).toBe("video");
    expect(Buffer.from(frames[0]?.data ?? []).equals(videoPayload)).toBe(true);
    expect(frames[0]?.timestampMs).toBe(1500);
    expect(videoSocket.text).toBe(encodeSysDvrHandshakeRequest("video").toString("utf8"));
    client.stop();
    expect(client.running).toBe(false);
    expect(videoSocket.closed).toBe(true);
  });

  it("emits audio and video when both sockets are open", async () => {
    const videoSocket = streamSocket([
      packet(Buffer.from([1, 2, 3]), SYSDVR_TYPE_VIDEO | SYSDVR_CONTENT_DATA),
    ]);
    const audioSocket = streamSocket([
      packet(Buffer.from([4, 5, 6, 7]), SYSDVR_TYPE_AUDIO | SYSDVR_CONTENT_DATA),
    ]);
    const frames: DeviceVideoFrame[] = [];
    const client = new SysDvrClient({
      host: "192.168.1.50",
      open: async ({ port }) => (port === 9911 ? videoSocket : audioSocket),
    });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("No frames arrived.")), 1_000);
      void client
        .start((frame) => {
          frames.push(frame);
          if (frames.length === 2) {
            clearTimeout(timer);
            resolve();
          }
        })
        .catch(reject);
    });
    expect(frames.map((frame) => frame.kind).toSorted()).toEqual(["audio", "video"]);
    expect(audioSocket.text).toBe(encodeSysDvrHandshakeRequest("audio").toString("utf8"));
    client.stop();
  });

  it("reports an error packet through onError", async () => {
    const errorData = Buffer.alloc(32);
    errorData.writeUInt32LE(4, 0);
    errorData.writeUInt32LE(7, 4);
    const socket = streamSocket([
      packet(errorData, SYSDVR_TYPE_VIDEO | SYSDVR_CONTENT_ERROR),
    ]);
    const errors: string[] = [];
    const client = new SysDvrClient({
      host: "192.168.1.50",
      open: async ({ port }) => {
        if (port === 9911) return socket;
        throw new Error("audio is off");
      },
      onError: (message) => errors.push(message),
    });
    await client.start();
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
    expect(errors[0]).toContain("video initialization");
    client.stop();
  });
});

describe("SysDVR RTSP mode", () => {
  it("spawns ffmpeg with an argument array and emits its stdout chunks", async () => {
    const child = new FakeChild();
    const calls: Array<{ command: string; args: readonly string[] }> = [];
    const frames: DeviceVideoFrame[] = [];
    const client = new SysDvrClient({
      host: "192.168.1.50",
      mode: "rtsp",
      ffmpegPath: "/usr/bin/ffmpeg",
      spawn: (command, args) => {
        calls.push({ command, args });
        return child;
      },
    });
    await client.start((frame) => frames.push(frame));
    child.stdout.emit("data", Buffer.from("mpegts"));
    expect(calls[0]?.command).toBe("/usr/bin/ffmpeg");
    expect(calls[0]?.args).toEqual(ffmpegRtspArgs("rtsp://192.168.1.50:6666/"));
    expect(frames).toHaveLength(1);
    expect(Buffer.from(frames[0]?.data ?? []).toString("utf8")).toBe("mpegts");
    client.stop();
    expect(child.killed).toBe(true);
  });

  it("refuses RTSP mode when ffmpeg is not found", async () => {
    const client = new SysDvrClient({
      host: "192.168.1.50",
      mode: "rtsp",
      platform: "linux",
      pathEnv: "",
      exists: () => false,
    });
    await expect(client.start()).rejects.toThrow(/ffmpeg/);
  });
});
