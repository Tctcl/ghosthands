import {
  SWITCH_PORTS,
  isSafeSwitchRemotePath,
  switchIpSchema,
  type SwitchFileEntry,
} from "../../../shared/switch.js";
import { openNodeSocket, type ByteSocket, type SocketOpener } from "./tcp.js";

/**
 * Small FTP client for the Switch ftpd sysmodule (default port 5000).
 * Uses one control connection with EPSV (falling back to PASV), TYPE I,
 * LIST, RETR and STOR. No shell, no TLS, no active mode.
 */

export const DEFAULT_FTP_MAX_BYTES = 512 * 1024 * 1024;

export class SwitchFtpError extends Error {
  override name = "SwitchFtpError";

  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

export interface FtpResponse {
  readonly code: number;
  readonly lines: readonly string[];
  readonly text: string;
}

export function parseFtpResponseLines(lines: readonly string[]): FtpResponse | undefined {
  const first = lines[0];
  if (first === undefined) return undefined;
  const match = /^(\d{3})([ -])?(.*)$/.exec(first);
  if (match?.[1] === undefined) return undefined;
  const body = lines.map((line, index) =>
    index === 0 ? (match[3] ?? "") : line.replace(/^\d{3}[ -]?/, ""),
  );
  return {
    code: Number.parseInt(match[1], 10),
    lines: body,
    text: body.join("\n").trim(),
  };
}

export function splitFtpResponse(text: string): FtpResponse | undefined {
  const lines = text.split(/\r?\n/).filter((line) => line !== "");
  return parseFtpResponseLines(lines);
}

function joinRemote(parent: string, name: string): string {
  if (parent === "/") return `/${name}`;
  return `${parent.replace(/\/+$/, "")}/${name}`;
}

function safeEntryName(name: string): boolean {
  if (name === "" || name === "." || name === "..") return false;
  if (name.includes("/") || name.includes("\\") || name.includes("\0")) return false;
  return !Array.from(name).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
}

/** Parses Unix or DOS style `LIST` output into file entries. */
export function parseFtpList(output: string, parent: string): SwitchFileEntry[] {
  const entries: SwitchFileEntry[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (line.trim() === "" || line.startsWith("total ")) continue;
    const unix = /^([dl-])\S{9}\s+\d+\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+\S+\s+(.*)$/.exec(line);
    if (unix !== null) {
      const kind = unix[1] === "d" ? "directory" : "file";
      const size = kind === "file" ? Number.parseInt(unix[2] ?? "0", 10) : undefined;
      const name = unix[3] ?? "";
      if (!safeEntryName(name)) continue;
      entries.push({
        name,
        path: joinRemote(parent, name),
        kind,
        ...(size !== undefined && Number.isFinite(size) ? { size } : {}),
      });
      continue;
    }
    const dos = /^\d{2}-\d{2}-\d{2,4}\s+\d{2}:\d{2}[AP]M\s+(<DIR>|\d+)\s+(.*)$/i.exec(line);
    if (dos !== null) {
      const isDir = (dos[1] ?? "").toUpperCase() === "<DIR>";
      const name = dos[2] ?? "";
      if (!safeEntryName(name)) continue;
      const size = isDir ? undefined : Number.parseInt(dos[1] ?? "0", 10);
      entries.push({
        name,
        path: joinRemote(parent, name),
        kind: isDir ? "directory" : "file",
        ...(size !== undefined && Number.isFinite(size) ? { size } : {}),
      });
    }
  }
  return entries;
}

function assertSafeRemote(path: string): void {
  if (!isSafeSwitchRemotePath(path)) {
    throw new Error("Use an absolute Switch path such as /switch or /Nintendo/Album, with no .. segments.");
  }
}

function parseEpsv(text: string): number | undefined {
  const match = /\((.)\1\1(\d+)\1\)/.exec(text);
  if (match?.[2] === undefined) return undefined;
  const port = Number.parseInt(match[2], 10);
  return port > 0 && port <= 65535 ? port : undefined;
}

function parsePasv(text: string): { readonly host: string; readonly port: number } | undefined {
  const match = /\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/.exec(text);
  if (match === null) return undefined;
  const parts = match.slice(1, 7).map((part) => Number.parseInt(part ?? "", 10));
  if (parts.some((part) => !Number.isFinite(part) || part < 0 || part > 255)) return undefined;
  const [a, b, c, d, p1, p2] = parts;
  if (a === undefined || b === undefined || c === undefined || d === undefined || p1 === undefined || p2 === undefined) {
    return undefined;
  }
  const port = p1 * 256 + p2;
  if (port <= 0 || port > 65535) return undefined;
  return { host: `${a}.${b}.${c}.${d}`, port };
}

export interface FtpClientOptions {
  readonly host: string;
  readonly port?: number;
  readonly timeoutMs?: number;
  readonly dataTimeoutMs?: number;
  readonly open?: SocketOpener;
}

export class FtpClient {
  readonly host: string;
  readonly port: number;
  private readonly timeoutMs: number;
  private readonly dataTimeoutMs: number;
  private readonly open: SocketOpener;
  private control: ByteSocket | undefined;

  constructor(options: FtpClientOptions) {
    this.host = switchIpSchema.parse(options.host);
    this.port = options.port ?? SWITCH_PORTS.ftpd;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.dataTimeoutMs = options.dataTimeoutMs ?? 60_000;
    this.open = options.open ?? openNodeSocket;
  }

  private async connectControl(): Promise<ByteSocket> {
    if (this.control !== undefined) return this.control;
    const socket = await this.open({
      host: this.host,
      port: this.port,
      timeoutMs: this.timeoutMs,
      label: "ftpd",
    });
    const greeting = await this.readResponse(socket);
    if (greeting.code !== 220) {
      socket.close();
      throw new SwitchFtpError(greeting.code, `ftpd answered with ${greeting.code}: ${greeting.text || "no greeting"}`);
    }
    this.control = socket;
    return socket;
  }

  private async readResponse(socket: ByteSocket = this.controlOrThrow()): Promise<FtpResponse> {
    const lines: string[] = [];
    let expectedCode: number | undefined;
    for (let index = 0; index < 200; index++) {
      const line = await socket.readLine(8192, this.timeoutMs);
      lines.push(line);
      const match = /^(\d{3})([ -])/.exec(line);
      if (match?.[1] === undefined) {
        if (expectedCode === undefined) {
          const response = parseFtpResponseLines(lines);
          if (response !== undefined) return response;
        }
        continue;
      }
      const code = Number.parseInt(match[1], 10);
      if (expectedCode === undefined) {
        if (match[2] !== "-") {
          const response = parseFtpResponseLines(lines);
          if (response === undefined) throw new Error("ftpd sent an unreadable reply.");
          return response;
        }
        expectedCode = code;
      } else if (code === expectedCode && match[2] === " ") {
        const response = parseFtpResponseLines(lines);
        if (response === undefined) throw new Error("ftpd sent an unreadable reply.");
        return response;
      }
    }
    throw new Error("ftpd sent a reply that was too long.");
  }

  private controlOrThrow(): ByteSocket {
    if (this.control === undefined) throw new Error("Not connected to ftpd.");
    return this.control;
  }

  private sanitizeCommand(command: string): void {
    if (/[\r\n\0]/.test(command)) throw new Error("A command cannot contain line breaks.");
  }

  private async sendCommand(command: string): Promise<FtpResponse> {
    const socket = this.controlOrThrow();
    this.sanitizeCommand(command);
    await socket.write(Buffer.from(`${command}\r\n`, "utf8"), this.timeoutMs);
    return this.readResponse(socket);
  }

  private expectOk(response: FtpResponse, allowed: readonly number[], what: string): void {
    if (!allowed.includes(response.code)) {
      throw new SwitchFtpError(
        response.code,
        `${what} failed on ftpd (${response.code}). ${response.text}`.trim(),
      );
    }
  }

  async connect(): Promise<void> {
    const socket = await this.connectControl();
    void socket;
    const user = await this.sendCommand("USER anonymous");
    if (user.code === 331) {
      const pass = await this.sendCommand("PASS ghosthands@");
      this.expectOk(pass, [230, 202], "Login");
    } else {
      this.expectOk(user, [230], "Login");
    }
    const type = await this.sendCommand("TYPE I");
    this.expectOk(type, [200], "Setting binary mode");
  }

  async close(): Promise<void> {
    const socket = this.control;
    this.control = undefined;
    socket?.close();
  }

  private async openPassive(): Promise<ByteSocket> {
    const epsv = await this.sendCommand("EPSV");
    let port: number | undefined;
    if (epsv.code === 229) port = parseEpsv(epsv.text);
    if (port === undefined) {
      const pasv = await this.sendCommand("PASV");
      if (pasv.code !== 227) {
        throw new SwitchFtpError(pasv.code, `ftpd refused passive mode (${pasv.code}). ${pasv.text}`.trim());
      }
      const parsed = parsePasv(pasv.text);
      if (parsed === undefined) throw new Error("ftpd sent an unreadable PASV reply. Try again.");
      port = parsed.port;
    }
    return this.open({
      host: this.host,
      port,
      timeoutMs: this.timeoutMs,
      label: "ftpd data",
    });
  }

  private async withPassive(
    command: string,
    what: string,
    work: (data: ByteSocket) => Promise<void>,
  ): Promise<void> {
    await this.connect();
    const data = await this.openPassive();
    try {
      const started = await this.sendCommand(command);
      this.expectOk(started, [125, 150], what);
      await work(data);
    } finally {
      data.close();
    }
    const finished = await this.readResponse();
    this.expectOk(finished, [226, 250], what);
  }

  async list(path: string): Promise<SwitchFileEntry[]> {
    assertSafeRemote(path);
    let outputText = "";
    await this.withPassive(`LIST ${path}`, "Listing files", async (data) => {
      const output = await data.readToEnd(8 * 1024 * 1024, this.dataTimeoutMs);
      outputText = output.toString("utf8");
    });
    return parseFtpList(outputText, path);
  }

  async download(
    remotePath: string,
    onChunk: (chunk: Buffer) => void | Promise<void>,
    maxBytes: number = DEFAULT_FTP_MAX_BYTES,
  ): Promise<number> {
    assertSafeRemote(remotePath);
    let total = 0;
    await this.withPassive(`RETR ${remotePath}`, "Copying a file from the Switch", async (data) => {
      for (;;) {
        const chunk = await data.readChunk(this.dataTimeoutMs);
        if (chunk === undefined) break;
        total += chunk.length;
        if (total > maxBytes) throw new Error(`The file is larger than ${maxBytes} bytes.`);
        await onChunk(chunk);
      }
    });
    return total;
  }

  async downloadBuffer(remotePath: string, maxBytes: number = DEFAULT_FTP_MAX_BYTES): Promise<Buffer> {
    const chunks: Buffer[] = [];
    const total = await this.download(
      remotePath,
      (chunk) => {
        chunks.push(Buffer.from(chunk));
      },
      maxBytes,
    );
    return Buffer.concat(chunks, total);
  }

  async getTextFile(remotePath: string, maxBytes = 64 * 1024): Promise<string | undefined> {
    try {
      return (await this.downloadBuffer(remotePath, maxBytes)).toString("utf8");
    } catch (error) {
      if (error instanceof SwitchFtpError && error.code === 550) return undefined;
      return undefined;
    }
  }

  async upload(remotePath: string, data: Buffer): Promise<void> {
    assertSafeRemote(remotePath);
    await this.withPassive(`STOR ${remotePath}`, "Copying a file to the Switch", async (socket) => {
      await socket.write(data, Math.max(this.dataTimeoutMs, this.timeoutMs));
    });
  }

  async makeDirectory(remotePath: string): Promise<void> {
    assertSafeRemote(remotePath);
    if (remotePath === "/") return;
    const response = await this.sendCommand(`MKD ${remotePath}`);
    if (response.code >= 400 && response.code !== 521 && response.code !== 550) {
      throw new SwitchFtpError(response.code, `Could not create ${remotePath} on the Switch (${response.code}). ${response.text}`);
    }
  }
}
