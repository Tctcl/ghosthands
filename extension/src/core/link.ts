import {
  EXTENSION_PATH,
  EXTENSION_VERSION,
  extensionHandshakeSchema,
  type BrowserKind,
  type FromExtension,
  type ToExtension,
} from "../shared/protocol.js";
import type { StorageArea, TimerApi } from "./browser.js";
import {
  decryptAesGcm,
  fromHex,
  hmacHex,
  pbkdf2,
  randomHex,
  sameHex,
  toHex,
  webCrypto,
  type CryptoLike,
} from "./crypto.js";
import { appHandshakeSchema, toExtensionSchema } from "./schemas.js";
import type { Socket, SocketFactory } from "./socket.js";
import { DEFAULT_PORT, ID_KEY, PORT_KEY, SECRET_KEY } from "./storage-keys.js";

export interface LinkStatus {
  readonly paired: boolean;
  readonly connected: boolean;
  readonly port: number;
  readonly error?: string;
}

export interface LinkOptions {
  readonly storage: StorageArea;
  readonly socketFactory: SocketFactory;
  readonly timers: TimerApi;
  readonly browser: BrowserKind;
  readonly crypto?: CryptoLike;
  readonly onConnected: () => void;
  readonly onDisconnected: () => void;
  readonly onRequest: (message: ToExtension) => void;
  readonly onStateChanged?: () => void;
  /** Every 20 seconds while connected, to keep the browser from putting the extension to sleep. */
  readonly onAlive?: () => void;
}

type HandshakeMode = "none" | "prove" | "pair" | "verifying";

/** Pairing runs 600,000 rounds of PBKDF2 twice, which takes longer on a busy or slow computer. */
const HANDSHAKE_TIMEOUT_MS = 30_000;
const ALIVE_INTERVAL_MS = 20_000;
const MAX_EARLY = 20;
const RECONNECT_DELAYS = [1_000, 2_000, 5_000];

export class Link {
  private readonly storage: StorageArea;
  private readonly socketFactory: SocketFactory;
  private readonly timers: TimerApi;
  private readonly browser: BrowserKind;
  private readonly crypto: CryptoLike;
  private readonly onConnected: () => void;
  private readonly onDisconnected: () => void;
  private readonly onRequest: (message: ToExtension) => void;
  private readonly onStateChanged: () => void;
  private readonly onAlive: () => void;

  private port = DEFAULT_PORT;
  private secret: string | undefined;
  private extensionId: string | undefined;
  private socket: Socket | undefined;
  private connected = false;
  private error: string | undefined;
  private appNonce: string | undefined;
  private ownNonce: string | undefined;
  private mode: HandshakeMode = "none";
  private pairKey: Uint8Array | undefined;
  private pairCode: string | undefined;
  private pairSalt: string | undefined;
  private pendingCode: string | undefined;
  private attempt = 0;
  private reconnectTimer: number | undefined;
  private handshakeTimer: number | undefined;
  private aliveTimer: number | undefined;
  /** What Ghosthands sent right after its welcome, while that is still being checked. */
  private early: string[] = [];
  private stopped = false;
  private started = false;

  constructor(options: LinkOptions) {
    this.storage = options.storage;
    this.socketFactory = options.socketFactory;
    this.timers = options.timers;
    this.browser = options.browser;
    this.crypto = options.crypto ?? webCrypto();
    this.onConnected = options.onConnected;
    this.onDisconnected = options.onDisconnected;
    this.onRequest = options.onRequest;
    this.onStateChanged = options.onStateChanged ?? (() => undefined);
    this.onAlive = options.onAlive ?? (() => undefined);
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.stopped = false;
    const stored = await this.storage.get([SECRET_KEY, ID_KEY, PORT_KEY]);
    const secret = stored[SECRET_KEY];
    const id = stored[ID_KEY];
    const port = stored[PORT_KEY];
    if (typeof secret === "string" && secret.length > 0 && typeof id === "string" && id.length > 0) {
      this.secret = secret;
      this.extensionId = id;
    }
    if (typeof port === "number" && Number.isInteger(port) && port >= 1 && port <= 65_535) this.port = port;
    this.connect();
  }

  /** Called by the alarm when the browser wakes the worker. */
  ensureConnected(): void {
    if (this.stopped) return;
    if (this.socket !== undefined || this.reconnectTimer !== undefined) return;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    this.clearHandshake();
    const socket = this.socket;
    this.socket = undefined;
    if (socket !== undefined) socket.close();
    this.connected = false;
    this.started = false;
  }

  status(): LinkStatus {
    const base = { paired: this.secret !== undefined && this.extensionId !== undefined, connected: this.connected, port: this.port };
    return this.error === undefined ? base : { ...base, error: this.error };
  }

  async pair(code: string): Promise<void> {
    const trimmed = code.replaceAll(/[\s-]/g, "").toUpperCase();
    if (trimmed.length === 0) throw new Error("Type the code Ghosthands shows.");
    if (this.secret !== undefined) throw new Error("This browser is already paired. Remove the pairing first to pair again.");
    this.error = undefined;
    this.pendingCode = trimmed;
    this.notify();
    if (this.socket !== undefined && this.appNonce !== undefined && this.mode === "none" && this.ownNonce === undefined) {
      void this.sendPair(this.pendingCode);
    } else if (this.socket === undefined) {
      if (this.reconnectTimer !== undefined) {
        this.timers.clearTimeout(this.reconnectTimer);
        this.reconnectTimer = undefined;
      }
      this.connect();
    }
  }

  async setPort(port: number): Promise<void> {
    if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("Use a port from 1 to 65535.");
    if (port === this.port) return;
    this.port = port;
    await this.storage.set({ [PORT_KEY]: port });
    this.attempt = 0;
    if (this.reconnectTimer !== undefined) {
      this.timers.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    const socket = this.socket;
    if (socket !== undefined) this.dropSocket(socket);
    if (!this.stopped) this.connect();
  }

  async unpair(): Promise<void> {
    await this.storage.remove([SECRET_KEY, ID_KEY]);
    this.secret = undefined;
    this.extensionId = undefined;
    this.error = undefined;
    this.attempt = 0;
    const socket = this.socket;
    if (socket !== undefined) this.dropSocket(socket);
    this.notify();
  }

  send(message: FromExtension): void {
    if (!this.connected) return;
    const socket = this.socket;
    if (socket === undefined) return;
    try {
      socket.send(JSON.stringify(message));
    } catch {
      this.dropSocket(socket, "Lost the connection to Ghosthands.");
    }
  }

  private connect(): void {
    if (this.stopped || this.socket !== undefined) return;
    if (this.reconnectTimer !== undefined) {
      this.timers.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    let socket: Socket;
    try {
      socket = this.socketFactory(`ws://127.0.0.1:${this.port}${EXTENSION_PATH}`);
    } catch {
      this.error = "Ghosthands isn't running on 127.0.0.1:" + this.port + ".";
      this.handleNoSocket();
      return;
    }
    this.socket = socket;
    this.mode = "none";
    this.appNonce = undefined;
    this.ownNonce = undefined;
    this.connected = false;
    socket.onOpen(() => {
      if (this.socket !== socket) return;
      this.armHandshakeTimeout(socket);
    });
    socket.onMessage((text) => {
      if (this.socket !== socket) return;
      this.handleMessage(socket, text);
    });
    socket.onClose(() => {
      this.handleClosed(socket);
    });
    socket.onError(() => {
      // A close event follows an error in the browser. Do nothing here.
    });
  }

  private handleNoSocket(): void {
    const wasConnected = this.connected;
    this.connected = false;
    this.clearHandshake();
    if (wasConnected) this.onDisconnected();
    this.scheduleReconnect();
    this.notify();
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer !== undefined) return;
    const delay = RECONNECT_DELAYS[this.attempt] ?? 5_000;
    this.attempt++;
    this.reconnectTimer = this.timers.setTimeout(() => {
      this.reconnectTimer = undefined;
      this.connect();
    }, delay);
  }

  private armHandshakeTimeout(socket: Socket): void {
    if (this.handshakeTimer !== undefined) this.timers.clearTimeout(this.handshakeTimer);
    this.handshakeTimer = this.timers.setTimeout(() => {
      this.handshakeTimer = undefined;
      if (this.socket === socket && !this.connected) this.dropSocket(socket, "Ghosthands did not answer.");
    }, HANDSHAKE_TIMEOUT_MS);
  }

  private clearHandshakeTimer(): void {
    if (this.handshakeTimer !== undefined) {
      this.timers.clearTimeout(this.handshakeTimer);
      this.handshakeTimer = undefined;
    }
  }

  private clearHandshake(): void {
    this.early = [];
    this.appNonce = undefined;
    this.ownNonce = undefined;
    this.mode = "none";
    this.pairKey = undefined;
    this.pairCode = undefined;
    this.pairSalt = undefined;
    this.pendingCode = undefined;
    this.clearHandshakeTimer();
  }

  private clearTimers(): void {
    this.clearHandshakeTimer();
    if (this.reconnectTimer !== undefined) {
      this.timers.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    if (this.aliveTimer !== undefined) {
      this.timers.clearInterval(this.aliveTimer);
      this.aliveTimer = undefined;
    }
  }

  private dropSocket(socket: Socket, message?: string): void {
    if (message !== undefined) this.error = message;
    try {
      socket.close();
    } catch {
      // Already closed.
    }
    this.handleClosed(socket);
  }

  private handleClosed(socket: Socket): void {
    if (this.socket !== socket) return;
    this.socket = undefined;
    this.clearTimers();
    const wasConnected = this.connected;
    this.connected = false;
    this.clearHandshake();
    if (wasConnected) this.onDisconnected();
    this.scheduleReconnect();
    this.notify();
  }

  private handleMessage(socket: Socket, text: string): void {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      this.dropSocket(socket, "Ghosthands sent something that wasn't JSON.");
      return;
    }

    if (this.mode === "verifying" && !this.connected && this.early.length < MAX_EARLY) {
      this.early.push(text);
      return;
    }

    if (this.connected) {
      const parsed = toExtensionSchema.safeParse(raw);
      if (!parsed.success) {
        this.dropSocket(socket, "Ghosthands sent a request the extension doesn't understand.");
        return;
      }
      this.onRequest(parsed.data);
      return;
    }

    const parsed = appHandshakeSchema.safeParse(raw);
    if (!parsed.success) {
      this.dropSocket(socket, "Ghosthands sent a handshake the extension doesn't understand.");
      return;
    }
    const message = parsed.data;
    if (message.kind === "hello") {
      if (message.version !== EXTENSION_VERSION) {
        this.dropSocket(socket, "Ghosthands speaks an extension protocol this extension doesn't know.");
        return;
      }
      if (this.appNonce !== undefined) {
        this.dropSocket(socket, "Ghosthands sent hello twice.");
        return;
      }
      this.appNonce = message.nonce;
      this.armHandshakeTimeout(socket);
      if (this.pendingCode !== undefined) {
        const code = this.pendingCode;
        void this.sendPair(code);
      } else if (this.secret !== undefined && this.extensionId !== undefined) {
        void this.sendProve();
      }
      this.notify();
      return;
    }
    if (message.kind === "refused") {
      const reason = message.message.trim();
      this.error = reason.length > 0 ? reason : "Ghosthands refused the connection.";
      this.dropSocket(socket);
      return;
    }
    if (message.kind === "welcome") {
      void this.handleWelcome(socket, message);
    }
  }

  private async sendProve(): Promise<void> {
    const socket = this.socket;
    const appNonce = this.appNonce;
    const secret = this.secret;
    const id = this.extensionId;
    if (socket === undefined || appNonce === undefined || secret === undefined || id === undefined) return;
    if (this.mode !== "none" || this.ownNonce !== undefined) return;
    const ownNonce = randomHex(this.crypto, 32);
    this.mode = "prove";
    this.ownNonce = ownNonce;
    try {
      const proof = await hmacHex(this.crypto, fromHex(secret), `extension:${appNonce}:${ownNonce}`);
      if (this.socket !== socket || this.appNonce !== appNonce || this.mode !== "prove") return;
      const message = extensionHandshakeSchema.parse({
        kind: "prove",
        version: EXTENSION_VERSION,
        browser: this.browser,
        id,
        nonce: ownNonce,
        proof,
      });
      socket.send(JSON.stringify(message));
    } catch {
      if (this.socket === socket) this.dropSocket(socket, "Couldn't prove the connection to Ghosthands.");
    }
  }

  private async sendPair(code: string): Promise<void> {
    const socket = this.socket;
    const appNonce = this.appNonce;
    if (socket === undefined || appNonce === undefined) return;
    if (this.mode !== "none" || this.ownNonce !== undefined) return;
    const ownNonce = randomHex(this.crypto, 32);
    const salt = `${appNonce}${ownNonce}`;
    this.mode = "pair";
    this.ownNonce = ownNonce;
    this.pairCode = code;
    this.pairSalt = salt;
    this.pendingCode = undefined;
    try {
      const pairKey = await pbkdf2(this.crypto, code, salt);
      if (this.socket !== socket || this.appNonce !== appNonce || this.mode !== "pair" || this.ownNonce !== ownNonce) return;
      this.pairKey = pairKey;
      const proof = await hmacHex(this.crypto, pairKey, `extension:${appNonce}:${ownNonce}`);
      if (this.socket !== socket || this.appNonce !== appNonce || this.mode !== "pair" || this.ownNonce !== ownNonce) return;
      const message = extensionHandshakeSchema.parse({
        kind: "pair",
        version: EXTENSION_VERSION,
        browser: this.browser,
        nonce: ownNonce,
        proof,
      });
      socket.send(JSON.stringify(message));
    } catch {
      if (this.socket === socket) this.dropSocket(socket, "Couldn't pair with Ghosthands.");
    }
  }

  private async handleWelcome(
    socket: Socket,
    welcome: { readonly proof: string; readonly paired?: { readonly id: string; readonly iv: string; readonly secret: string } },
  ): Promise<void> {
    const appNonce = this.appNonce;
    const ownNonce = this.ownNonce;
    if (this.mode !== "prove" && this.mode !== "pair") {
      this.dropSocket(socket, "Ghosthands sent welcome before the extension proved itself.");
      return;
    }
    if (appNonce === undefined || ownNonce === undefined) {
      this.dropSocket(socket, "Ghosthands sent welcome before the extension proved itself.");
      return;
    }
    const mode = this.mode;
    this.mode = "verifying";
    try {
      if (mode === "prove") {
        const secret = this.secret;
        if (secret === undefined) {
          this.dropSocket(socket, "This browser hasn't been paired yet.");
          return;
        }
        const expected = await hmacHex(this.crypto, fromHex(secret), `app:${ownNonce}:${appNonce}`);
        if (this.socket !== socket) return;
        if (!sameHex(welcome.proof, expected)) {
          this.dropSocket(socket, "Ghosthands couldn't prove it knows the pairing.");
          return;
        }
        this.finishConnected(socket);
        return;
      }

      const pairKey = this.pairKey;
      const pairCode = this.pairCode;
      const pairSalt = this.pairSalt;
      if (pairKey === undefined || pairCode === undefined || pairSalt === undefined) {
        this.dropSocket(socket, "The pairing expired. Start again.");
        return;
      }
      const expected = await hmacHex(this.crypto, pairKey, `app:${ownNonce}:${appNonce}`);
      if (this.socket !== socket) return;
      if (!sameHex(welcome.proof, expected)) {
        this.dropSocket(socket, "Ghosthands couldn't prove it knows the code.");
        return;
      }
      if (welcome.paired === undefined) {
        this.dropSocket(socket, "Ghosthands didn't finish pairing.");
        return;
      }
      const wrapKey = await pbkdf2(this.crypto, pairCode, `wrap:${pairSalt}`);
      if (this.socket !== socket) return;
      const iv = fromHex(welcome.paired.iv);
      const ciphertext = fromHex(welcome.paired.secret);
      const plain = await decryptAesGcm(this.crypto, wrapKey, iv, ciphertext);
      if (this.socket !== socket) return;
      if (plain.length !== 32) throw new Error("The secret has the wrong length.");
      const secret = toHex(plain);
      const id = welcome.paired.id;
      if (secret.length === 0 || id.length === 0) {
        this.dropSocket(socket, "Ghosthands sent an empty pairing.");
        return;
      }
      await this.storage.set({ [SECRET_KEY]: secret, [ID_KEY]: id });
      if (this.socket !== socket) return;
      this.secret = secret;
      this.extensionId = id;
      this.finishConnected(socket);
    } catch {
      if (this.socket === socket) this.dropSocket(socket, "The pairing answer from Ghosthands was invalid.");
    }
  }

  private finishConnected(socket: Socket): void {
    if (this.socket !== socket) return;
    this.connected = true;
    this.error = undefined;
    this.attempt = 0;
    this.clearHandshakeTimer();
    this.appNonce = undefined;
    this.ownNonce = undefined;
    this.mode = "none";
    this.pairKey = undefined;
    this.pairCode = undefined;
    this.pairSalt = undefined;
    this.pendingCode = undefined;
    this.startAlive();
    this.notify();
    this.onConnected();
    for (const text of this.early.splice(0)) this.handleMessage(socket, text);
  }

  private startAlive(): void {
    if (this.aliveTimer !== undefined) this.timers.clearInterval(this.aliveTimer);
    this.aliveTimer = this.timers.setInterval(() => {
      this.send({ kind: "alive" });
      this.onAlive();
    }, ALIVE_INTERVAL_MS);
  }

  private notify(): void {
    this.onStateChanged();
  }
}
