import type { DeviceDoctor, DeviceDriver, DeviceFileEntry, DeviceInputSink, DeviceVideoSource } from "../../../shared/devices.js";
import { switchIpSchema } from "../../../shared/switch.js";
import { FtpClient } from "./ftp.js";
import { SysBotbaseClient } from "./sys-botbase.js";
import { SysDvrClient, type SysDvrClientOptions } from "./sysdvr.js";
import type { SocketOpener } from "./tcp.js";

/** The Switch driver: sys-botbase input, SysDVR video and audio, and ftpd files. */

export interface SwitchDriverOptions {
  readonly host: string;
  readonly inputTimeoutMs?: number;
  readonly ftpTimeoutMs?: number;
  readonly open?: SocketOpener;
  readonly video?: Omit<SysDvrClientOptions, "host">;
  readonly doctor?: DeviceDoctor;
}

class SwitchInputSink implements DeviceInputSink {
  private readonly client: SysBotbaseClient;

  constructor(client: SysBotbaseClient) {
    this.client = client;
  }

  tap(x: number, y: number): Promise<void> {
    return this.client.click(x, y);
  }

  pressButton(button: string): Promise<void> {
    return this.client.press(button);
  }

  releaseButton(button: string): Promise<void> {
    return this.client.release(button);
  }

  setStick(stick: "left" | "right", x: number, y: number): Promise<void> {
    return this.client.setStick(stick, x, y);
  }

  touch(x: number, y: number): Promise<void> {
    return this.client.touch(x, y);
  }
}

class SwitchFtpFiles {
  constructor(
    private readonly host: string,
    private readonly timeoutMs: number,
    private readonly open: SocketOpener | undefined,
  ) {}

  private client(): FtpClient {
    return new FtpClient({
      host: this.host,
      ...(this.timeoutMs === 0 ? {} : { timeoutMs: this.timeoutMs }),
      ...(this.open === undefined ? {} : { open: this.open }),
    });
  }

  async list(path: string): Promise<DeviceFileEntry[]> {
    const ftp = this.client();
    try {
      await ftp.connect();
      return await ftp.list(path);
    } finally {
      await ftp.close();
    }
  }

  async download(remotePath: string, onChunk: (chunk: Uint8Array) => void | Promise<void>): Promise<number> {
    const ftp = this.client();
    try {
      await ftp.connect();
      return await ftp.download(remotePath, (chunk) => onChunk(chunk));
    } finally {
      await ftp.close();
    }
  }

  async upload(remotePath: string, data: Uint8Array): Promise<void> {
    const ftp = this.client();
    try {
      await ftp.connect();
      await ftp.upload(remotePath, Buffer.from(data));
    } finally {
      await ftp.close();
    }
  }
}

export class SwitchDriver implements DeviceDriver {
  readonly kind = "switch" as const;
  readonly id: string;
  readonly input: DeviceInputSink;
  readonly video: DeviceVideoSource;
  readonly files: {
    list(path: string): Promise<DeviceFileEntry[]>;
    download(remotePath: string, onChunk: (chunk: Uint8Array) => void | Promise<void>): Promise<number>;
    upload(remotePath: string, data: Uint8Array): Promise<void>;
  };
  readonly sysBotbase: SysBotbaseClient;
  readonly doctor?: DeviceDoctor;

  constructor(options: SwitchDriverOptions) {
    this.id = switchIpSchema.parse(options.host);
    if (options.doctor !== undefined) this.doctor = options.doctor;
    this.sysBotbase = new SysBotbaseClient({
      host: this.id,
      ...(options.inputTimeoutMs === undefined ? {} : { timeoutMs: options.inputTimeoutMs }),
      ...(options.open === undefined ? {} : { open: options.open }),
    });
    this.input = new SwitchInputSink(this.sysBotbase);
    this.video = new SysDvrClient({
      ...(options.video === undefined ? {} : options.video),
      host: this.id,
      ...(options.open === undefined ? {} : { open: options.open }),
    });
    this.files = new SwitchFtpFiles(this.id, options.ftpTimeoutMs ?? 10_000, options.open);
  }
}

export function createSwitchDriver(options: SwitchDriverOptions): SwitchDriver {
  return new SwitchDriver(options);
}
