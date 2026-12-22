import { spawn } from "node:child_process";
import { SWITCH_PORTS, switchIpSchema, type SwitchDvrMode } from "../../../shared/switch.js";
import type { DeviceVideoFrame, DeviceVideoSource } from "../../../shared/devices.js";
import { findFfmpeg } from "../../camera/detect.js";
import { openNodeSocket, type ByteSocket, type OpenSocketOptions, type SocketOpener } from "./tcp.js";

/**
 * SysDVR stream client (protocol version 02, as documented by exelix11/SysDVR).
 *
 * TCP bridge mode uses two independent sockets: video on port 9911 and audio on
 * port 9922. On each socket the console sends the 10-byte hello "SysDVR|02\0",
 * then the client sends a 16-byte little-endian ProtoHandshakeRequest:
 *   u32 magic 0xAAAAAAAA, u16 protocol bytes "02", u8 MetaFlags (video 0x01,
 *   audio 0x02), u8 VideoFlags (InjectPPSSPS 0x02), u8 AudioBatching (3),
 *   u8 FeatureFlags (0), 6 reserved zero bytes.
 * The console answers with a u32 result code (6 = Handshake_Ok).
 *
 * After the handshake each packet is an 18-byte little-endian header followed by
 * DataSize bytes: u32 magic 0xCCCCCCCC, u32 DataSize, u64 timestamp in us,
 * u8 MetaData (bits 0-1 type: video 1, audio 2; bit 2 data, bit 3 replay,
 * bit 4 multi-NAL, bit 5 error) and u8 ReplaySlot. Video payloads are H.264 NAL
 * units; audio is 16-bit PCM at 48000 Hz stereo. Maximum DataSize is 0x54000 for
 * video and 0x6000 for audio. Error payloads are 32 bytes (u32 ErrorType,
 * u32 ErrorCode, three u64 context values).
 *
 * RTSP mode (simple network mode) serves rtsp://<ip>:6666/. Because decoding
 * RTSP needs a demuxer, Ghosthands pipes it through the user's ffmpeg with an
 * argument array (never a shell) and emits MPEG-TS chunks as video frames.
 */

export const SYSDVR_PROTOCOL_VERSION = "02";
export const SYSDVR_HELLO = `SysDVR|${SYSDVR_PROTOCOL_VERSION}\0`;
export const SYSDVR_REQUEST_MAGIC = 0xaaaaaaaa;
export const SYSDVR_PACKET_MAGIC = 0xcccccccc;
export const SYSDVR_HANDSHAKE_OK = 6;
export const SYSDVR_HEADER_BYTES = 18;
export const SYSDVR_MAX_VIDEO_BYTES = 0x54000;
export const SYSDVR_MAX_AUDIO_BYTES = 0x1000 * (1 + 5);

export const SYSDVR_TYPE_MASK = 0x03;
export const SYSDVR_TYPE_VIDEO = 0x01;
export const SYSDVR_TYPE_AUDIO = 0x02;
export const SYSDVR_CONTENT_DATA = 0x04;
export const SYSDVR_CONTENT_REPLAY = 0x08;
export const SYSDVR_CONTENT_MULTINAL = 0x10;
export const SYSDVR_CONTENT_ERROR = 0x20;

export type SysDvrStream = "video" | "audio";

export interface SysDvrPacketHeader {
  readonly magic: number;
  readonly dataSize: number;
  readonly timestampUs: bigint;
  readonly metaData: number;
  readonly replaySlot: number;
}

export function encodeSysDvrHandshakeRequest(stream: SysDvrStream): Buffer {
  const request = Buffer.alloc(16);
  request.writeUInt32LE(SYSDVR_REQUEST_MAGIC, 0);
  request.writeUInt16LE(Buffer.from(SYSDVR_PROTOCOL_VERSION, "ascii").readUInt16LE(0), 4);
  request.writeUInt8(stream === "video" ? SYSDVR_TYPE_VIDEO : SYSDVR_TYPE_AUDIO, 6);
  request.writeUInt8(stream === "video" ? 0x02 : 0x00, 7);
  request.writeUInt8(stream === "audio" ? 3 : 0, 8);
  request.writeUInt8(0, 9);
  return request;
}

export function handshakeResultMessage(code: number): string {
  switch (code) {
    case SYSDVR_HANDSHAKE_OK:
      return "SysDVR accepted the stream.";
    case 1:
      return "SysDVR rejected the protocol version. Update the SysDVR sysmodule and SysDVR-Client to the same release.";
    case 2:
      return "SysDVR rejected the handshake arguments. Update the SysDVR sysmodule, then try again.";
    case 3:
      return "SysDVR rejected the handshake size. Update the SysDVR sysmodule, then try again.";
    case 4:
      return "SysDVR rejected the stream type. Use video on port 9911 or audio on port 9922.";
    case 5:
      return "SysDVR rejected the handshake magic. Check that the IP belongs to a Switch running SysDVR.";
    case 7:
      return "SysDVR rejected the channel. Check the TCP bridge ports in SysDVR settings.";
    default:
      return `SysDVR refused the stream with code ${code}. Check SysDVR settings on the Switch, then try again.`;
  }
}

export function parseSysDvrPacketHeader(
  bytes: Buffer,
  stream?: SysDvrStream,
): SysDvrPacketHeader {
  if (bytes.length < SYSDVR_HEADER_BYTES) {
    throw new Error(`SysDVR packet header is ${bytes.length} bytes, expected ${SYSDVR_HEADER_BYTES}.`);
  }
  const magic = bytes.readUInt32LE(0);
  if (magic !== SYSDVR_PACKET_MAGIC) {
    throw new Error("SysDVR packet header has the wrong magic. The stream is out of sync.");
  }
  const dataSize = bytes.readUInt32LE(4);
  const timestampUs = bytes.readBigUInt64LE(8);
  const metaData = bytes.readUInt8(16);
  const replaySlot = bytes.readUInt8(17);
  const type = metaData & SYSDVR_TYPE_MASK;
  if (type !== SYSDVR_TYPE_VIDEO && type !== SYSDVR_TYPE_AUDIO) {
    throw new Error(`SysDVR packet has an unknown stream type (${type}).`);
  }
  if (stream === "video" && type !== SYSDVR_TYPE_VIDEO) {
    throw new Error("SysDVR sent an audio packet on the video socket.");
  }
  if (stream === "audio" && type !== SYSDVR_TYPE_AUDIO) {
    throw new Error("SysDVR sent a video packet on the audio socket.");
  }
  const maxSize = type === SYSDVR_TYPE_VIDEO ? SYSDVR_MAX_VIDEO_BYTES : SYSDVR_MAX_AUDIO_BYTES;
  if (dataSize > maxSize) {
    throw new Error(`SysDVR packet is too large (${dataSize} bytes, limit ${maxSize}).`);
  }
  return { magic, dataSize, timestampUs, metaData, replaySlot };
}

export function parseSysDvrErrorPacket(data: Buffer): string {
  if (data.length < 8) return "SysDVR reported an unknown capture error.";
  const errorType = data.readUInt32LE(0);
  const errorCode = data.readUInt32LE(4);
  const label =
    errorType === 1
      ? "video capture"
      : errorType === 2 || errorType === 3
        ? "audio capture"
        : errorType === 4
          ? "video initialization"
          : errorType === 5
            ? "audio initialization"
            : `error type ${errorType}`;
  return `SysDVR reported a ${label} error (code ${errorCode}). Start a game or close SysDVR overlays, then try again.`;
}

export function rtspUrl(host: string, port: number = SWITCH_PORTS.sysDvrRtsp): string {
  return `rtsp://${host}:${port}/`;
}

/** ffmpeg arguments for the SysDVR RTSP server, writing MPEG-TS to stdout. */
export function ffmpegRtspArgs(url: string): string[] {
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-rtsp_transport",
    "tcp",
    "-i",
    url,
    "-c",
    "copy",
    "-f",
    "mpegts",
    "pipe:1",
  ];
}

export function checkSysDvrHello(hello: Buffer): boolean {
  return hello.length >= 9 && hello.subarray(0, 7).toString("ascii") === "SysDVR|";
}

async function readHandshake(socket: ByteSocket, stream: SysDvrStream, timeoutMs: number): Promise<void> {
  const hello = await socket.readExact(10, timeoutMs);
  if (!checkSysDvrHello(hello)) {
    throw new Error("The service answered with something other than a SysDVR hello. Check that SysDVR is running in TCP bridge mode.");
  }
  const version = hello.subarray(7, 9).toString("ascii");
  if (version !== SYSDVR_PROTOCOL_VERSION) {
    throw new Error(`SysDVR uses protocol ${version}, but Ghosthands supports ${SYSDVR_PROTOCOL_VERSION}. Update SysDVR on the Switch, then try again.`);
  }
  await socket.write(encodeSysDvrHandshakeRequest(stream), timeoutMs);
  const result = await socket.readExact(4, timeoutMs);
  const code = result.readUInt32LE(0);
  if (code !== SYSDVR_HANDSHAKE_OK) throw new Error(handshakeResultMessage(code));
}

export interface SysDvrChild {
  readonly stdout: { on(event: "data", listener: (chunk: Buffer) => void): unknown } | null;
  readonly stderr: { on(event: "data", listener: (chunk: Buffer) => void): unknown } | null;
  once(event: "exit", listener: (code: number | null) => void): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
  kill(): boolean;
}

export type SysDvrSpawner = (command: string, args: readonly string[]) => SysDvrChild;

export const spawnSysDvrFfmpeg: SysDvrSpawner = (command, args) => {
  const child = spawn(command, [...args], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  return child;
};

export interface SysDvrClientOptions {
  readonly host: string;
  readonly mode?: SwitchDvrMode;
  readonly videoPort?: number;
  readonly audioPort?: number;
  readonly rtspPort?: number;
  readonly timeoutMs?: number;
  readonly open?: SocketOpener;
  readonly ffmpegPath?: string;
  readonly platform?: string;
  readonly pathEnv?: string;
  readonly exists?: (path: string) => boolean;
  readonly spawn?: SysDvrSpawner;
  readonly onError?: (message: string) => void;
  readonly log?: (line: string) => void;
}

export class SysDvrClient implements DeviceVideoSource {
  readonly kind: string;
  readonly host: string;
  private readonly mode: SwitchDvrMode;
  private readonly options: SysDvrClientOptions;
  private readonly open: SocketOpener;
  private readonly timeoutMs: number;
  private readonly sockets: ByteSocket[] = [];
  private child: SysDvrChild | undefined;
  private active = false;
  private lastError: string | undefined;

  constructor(options: SysDvrClientOptions) {
    this.options = options;
    this.host = switchIpSchema.parse(options.host);
    this.mode = options.mode ?? "tcp-bridge";
    this.kind = this.mode === "rtsp" ? "sysdvr-rtsp" : "sysdvr-tcp";
    this.open = options.open ?? openNodeSocket;
    this.timeoutMs = options.timeoutMs ?? 5_000;
  }

  get running(): boolean {
    return this.active;
  }

  get error(): string | undefined {
    return this.lastError;
  }

  private findFfmpegPath(): string | undefined {
    if (this.options.ffmpegPath !== undefined) return this.options.ffmpegPath;
    const platform = this.options.platform ?? process.platform;
    const exists = this.options.exists ?? (() => false);
    return findFfmpeg(this.options.pathEnv, platform, exists);
  }

  async start(onFrame?: (frame: DeviceVideoFrame) => void): Promise<void> {
    if (this.active) return;
    this.lastError = undefined;
    if (this.mode === "rtsp") {
      this.startRtsp(onFrame);
      return;
    }
    const video = await this.open({
      host: this.host,
      port: this.options.videoPort ?? SWITCH_PORTS.sysDvrVideo,
      timeoutMs: this.timeoutMs,
      label: "SysDVR video",
    });
    this.sockets.push(video);
    try {
      await readHandshake(video, "video", this.timeoutMs);
    } catch (error) {
      this.stop();
      throw error;
    }
    let audio: ByteSocket | undefined;
    try {
      audio = await this.open({
        host: this.host,
        port: this.options.audioPort ?? SWITCH_PORTS.sysDvrAudio,
        timeoutMs: this.timeoutMs,
        label: "SysDVR audio",
      });
      this.sockets.push(audio);
      await readHandshake(audio, "audio", this.timeoutMs);
      this.active = true;
      void this.pump(audio, "audio", onFrame);
    } catch (error) {
      // Protocol: video can continue when the audio socket fails.
      const message = error instanceof Error ? error.message : String(error);
      this.options.log?.(`SysDVR audio is unavailable: ${message}`);
      if (audio !== undefined) {
        const index = this.sockets.indexOf(audio);
        if (index >= 0) this.sockets.splice(index, 1);
        audio.close();
      }
      this.active = true;
    }
    void this.pump(video, "video", onFrame);
  }

  private startRtsp(onFrame?: (frame: DeviceVideoFrame) => void): void {
    const ffmpeg = this.findFfmpegPath();
    if (ffmpeg === undefined) {
      throw new Error(
        "SysDVR RTSP mode needs ffmpeg to demux the stream. Install ffmpeg on PATH, or switch SysDVR to TCP bridge mode.",
      );
    }
    const url = rtspUrl(this.host, this.options.rtspPort ?? SWITCH_PORTS.sysDvrRtsp);
    const spawner = this.options.spawn ?? spawnSysDvrFfmpeg;
    const child = spawner(ffmpeg, ffmpegRtspArgs(url));
    this.child = child;
    this.active = true;
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      if (!this.active) return;
      onFrame?.({ kind: "video", data: chunk });
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString("utf8")}`.slice(-2000);
    });
    child.once("error", (error) => {
      this.lastError = `Could not start ffmpeg for SysDVR: ${error.message}`;
      this.options.onError?.(this.lastError);
      this.stop();
    });
    child.once("exit", (code) => {
      if (!this.active) return;
      this.active = false;
      this.child = undefined;
      const detail = stderr.trim() === "" ? "" : ` ${stderr.trim().split(/\r?\n/).at(-1) ?? ""}`;
      this.lastError = `The SysDVR RTSP stream ended (ffmpeg exit code ${code ?? "unknown"}).${detail}`;
      this.options.onError?.(this.lastError);
    });
  }

  private async pump(
    socket: ByteSocket,
    stream: SysDvrStream,
    onFrame: ((frame: DeviceVideoFrame) => void) | undefined,
  ): Promise<void> {
    try {
      while (this.active) {
        const headerBytes = await socket.readExact(SYSDVR_HEADER_BYTES, this.timeoutMs);
        const header = parseSysDvrPacketHeader(headerBytes, stream);
        const data =
          header.dataSize === 0
            ? Buffer.alloc(0)
            : await socket.readExact(header.dataSize, this.timeoutMs);
        if ((header.metaData & SYSDVR_CONTENT_ERROR) !== 0) {
          throw new Error(parseSysDvrErrorPacket(data));
        }
        if ((header.metaData & SYSDVR_CONTENT_REPLAY) !== 0) continue;
        const content = header.metaData & (SYSDVR_CONTENT_DATA | SYSDVR_CONTENT_MULTINAL);
        if (content === 0 || data.length === 0) continue;
        onFrame?.({
          kind: stream,
          data,
          timestampMs: Number(header.timestampUs / 1000n),
        });
      }
    } catch (error) {
      if (!this.active) return;
      this.lastError = error instanceof Error ? error.message : String(error);
      this.options.onError?.(this.lastError);
      this.stop();
    }
  }

  stop(): void {
    this.active = false;
    for (const socket of this.sockets.splice(0)) socket.close();
    if (this.child !== undefined) {
      this.child.kill();
      this.child = undefined;
    }
  }
}

export type { OpenSocketOptions };
