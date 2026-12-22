import { SWITCH_PORTS, switchIpSchema } from "../../../shared/switch.js";
import { openNodeSocket, type ByteSocket, type SocketOpener } from "./tcp.js";

/**
 * sys-botbase TCP client (port 6000). Protocol: one UTF-8 text command per line,
 * terminated by "\n". Input commands send no reply; getVersion replies with the
 * version line; pixelPeek replies with a complete JPEG (FF D8 ... FF D9).
 * Coordinates are Switch screen pixels (1280x720); sticks use -32767..32767.
 */

export const SYS_BOTBASE_BUTTONS = [
  "A",
  "B",
  "X",
  "Y",
  "L",
  "R",
  "ZL",
  "ZR",
  "PLUS",
  "MINUS",
  "HOME",
  "CAPTURE",
  "DUP",
  "DDOWN",
  "DLEFT",
  "DRIGHT",
  "L_STICK",
  "R_STICK",
  "SL",
  "SR",
] as const;

const BUTTON_SET = new Set<string>(SYS_BOTBASE_BUTTONS);
const MAX_JPEG_BYTES = 8 * 1024 * 1024;

export function parseSysBotbaseVersion(output: string): string | undefined {
  const match = /(\d+\.\d+(?:\.\d+)?)/.exec(output);
  return match?.[1];
}

export function normalizeSysBotbaseButton(button: string): string {
  const normalized = button.trim().toUpperCase();
  if (!BUTTON_SET.has(normalized)) {
    throw new Error(`Unknown Switch button ${JSON.stringify(button)}. Use one of: ${SYS_BOTBASE_BUTTONS.join(", ")}.`);
  }
  return normalized;
}

function coordinate(value: number, max: number, what: string): number {
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new Error(`${what} must be a whole number from 0 to ${max}.`);
  }
  return value;
}

function stickValue(value: number): number {
  if (!Number.isInteger(value) || value < -32767 || value > 32767) {
    throw new Error("Stick values must be whole numbers from -32767 to 32767.");
  }
  return value;
}

export function buildClickCommand(x: number, y: number): string {
  return `click ${coordinate(x, 32767, "x")} ${coordinate(y, 32767, "y")}\n`;
}

export function buildTouchCommand(x: number, y: number): string {
  return `touch ${coordinate(x, 32767, "x")} ${coordinate(y, 32767, "y")}\n`;
}

export function buildPressCommand(button: string): string {
  return `press ${normalizeSysBotbaseButton(button)}\n`;
}

export function buildReleaseCommand(button: string): string {
  return `release ${normalizeSysBotbaseButton(button)}\n`;
}

export function buildStickCommand(stick: "left" | "right", x: number, y: number): string {
  return `setStick ${stick === "left" ? "LEFT" : "RIGHT"} ${stickValue(x)} ${stickValue(y)}\n`;
}

export function buildClickButtonCommand(button: string): string {
  return `click ${normalizeSysBotbaseButton(button)}\n`;
}

export function buildGetVersionCommand(): string {
  return "getVersion\n";
}

export function buildPixelPeekCommand(): string {
  return "pixelPeek\n";
}

/** Reads JPEG dimensions from the SOF marker. Returns undefined for a malformed image. */
export function jpegSize(data: Uint8Array): { width: number; height: number } | undefined {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return undefined;
  let offset = 2;
  while (offset + 9 < data.length) {
    if (data[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    let marker = data[offset + 1] ?? 0;
    while (marker === 0xff) {
      offset += 1;
      marker = data[offset + 1] ?? 0;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return undefined;
    const length = ((data[offset + 2] ?? 0) << 8) | (data[offset + 3] ?? 0);
    if (length < 2) return undefined;
    const isSof =
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc;
    if (isSof) {
      const height = ((data[offset + 5] ?? 0) << 8) | (data[offset + 6] ?? 0);
      const width = ((data[offset + 7] ?? 0) << 8) | (data[offset + 8] ?? 0);
      if (width <= 0 || height <= 0) return undefined;
      return { width, height };
    }
    offset += 2 + length;
  }
  return undefined;
}

export interface SysBotbaseOptions {
  readonly host: string;
  readonly port?: number;
  readonly timeoutMs?: number;
  readonly screenshotTimeoutMs?: number;
  readonly open?: SocketOpener;
}

export class SysBotbaseClient {
  readonly host: string;
  readonly port: number;
  private readonly timeoutMs: number;
  private readonly screenshotTimeoutMs: number;
  private readonly open: SocketOpener;

  constructor(options: SysBotbaseOptions) {
    this.host = switchIpSchema.parse(options.host);
    this.port = options.port ?? SWITCH_PORTS.sysBotbase;
    this.timeoutMs = options.timeoutMs ?? 4_000;
    this.screenshotTimeoutMs = options.screenshotTimeoutMs ?? 8_000;
    this.open = options.open ?? openNodeSocket;
  }

  private async connect(): Promise<ByteSocket> {
    return this.open({
      host: this.host,
      port: this.port,
      timeoutMs: this.timeoutMs,
      label: "sys-botbase",
    });
  }

  private async send(command: string): Promise<void> {
    const socket = await this.connect();
    try {
      await socket.write(Buffer.from(command, "utf8"), this.timeoutMs);
    } finally {
      socket.close();
    }
  }

  async getVersion(): Promise<string> {
    const socket = await this.connect();
    try {
      await socket.write(Buffer.from(buildGetVersionCommand(), "utf8"), this.timeoutMs);
      const line = await socket.readLine(256, this.timeoutMs);
      const version = parseSysBotbaseVersion(line);
      if (version === undefined) {
        throw new Error("sys-botbase answered with an unexpected version. Update sys-botbase on the Switch, then try again.");
      }
      return version;
    } finally {
      socket.close();
    }
  }

  async click(x: number, y: number): Promise<void> {
    await this.send(buildClickCommand(x, y));
  }

  async clickButton(button: string): Promise<void> {
    await this.send(buildClickButtonCommand(button));
  }

  async touch(x: number, y: number): Promise<void> {
    await this.send(buildTouchCommand(x, y));
  }

  async press(button: string): Promise<void> {
    await this.send(buildPressCommand(button));
  }

  async release(button: string): Promise<void> {
    await this.send(buildReleaseCommand(button));
  }

  async setStick(stick: "left" | "right", x: number, y: number): Promise<void> {
    await this.send(buildStickCommand(stick, x, y));
  }

  async pixelPeek(): Promise<Buffer> {
    const socket = await this.connect();
    try {
      await socket.write(Buffer.from(buildPixelPeekCommand(), "utf8"), this.timeoutMs);
      const jpeg = await socket.readUntilMarker(
        Buffer.from([0xff, 0xd9]),
        MAX_JPEG_BYTES,
        this.screenshotTimeoutMs,
      );
      if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
        throw new Error("sys-botbase returned data that is not a JPEG screenshot. Try again.");
      }
      return jpeg;
    } finally {
      socket.close();
    }
  }
}
