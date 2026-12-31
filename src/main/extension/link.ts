import { randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { EXTENSION_PATH, EXTENSION_VERSION, extensionHandshakeSchema, fromExtensionSchema, type AppHandshake, type BrowserKind, type FromExtension, type HandedTab, type ToExtension } from "../../shared/extension-protocol.js";
import { PageRefused } from "../drivers/browser/firefox.js";
import { ConnectionLost } from "../drivers/browser/pipe.js";
import type { ExtensionPairing } from "./pairing.js";

const PROVE_MS = 10_000;
const ANSWER_MS = 15_000;
const QUIET_MS = 50_000;
/** A page with a picture and 20,000 elements fits. */
const MAX_BYTES = 32 * 1024 * 1024;
const MAX_UNPROVEN = 8;
const EXTENSION_ORIGIN = /^(?:chrome-extension|moz-extension):\/\/[\w-]+$/;

type Ask = ToExtension extends infer Each ? (Each extends { readonly id: number } ? Omit<Each, "id"> : never) : never;
export type TabEvent = Extract<FromExtension, { readonly kind: "event" | "detached" | "user" }>;

interface Waiting {
  readonly timer: NodeJS.Timeout;
  resolve(value: unknown): void;
  reject(error: Error): void;
}

/** One of the user's own browsers, connected and proven. */
export class ConnectedBrowser {
  tabs: readonly HandedTab[] = [];
  open = true;
  private lastId = 0;
  private readonly waiting = new Map<number, Waiting>();
  private readonly listeners = new Set<(event: TabEvent) => void>();
  private readonly closers = new Set<() => void>();

  constructor(
    readonly id: string,
    readonly kind: BrowserKind,
    private readonly socket: Pick<WebSocket, "send" | "close">,
  ) {}

  ask<T>(ask: Ask): Promise<T> {
    if (!this.open) return Promise.reject(new ConnectionLost("Your browser isn't connected any more."));
    this.lastId += 1;
    const id = this.lastId;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new ConnectionLost("Your browser didn't answer in time."));
      }, ANSWER_MS);
      this.waiting.set(id, { timer, resolve, reject });
      this.socket.send(JSON.stringify({ ...ask, id }));
    }) as Promise<T>;
  }

  onEvent(listener: (event: TabEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onClose(listener: () => void): () => void {
    this.closers.add(listener);
    return () => this.closers.delete(listener);
  }

  handle(message: FromExtension): void {
    if (message.kind === "alive") return;
    if (message.kind === "tabs") {
      this.tabs = message.tabs;
      return;
    }
    if (message.kind === "answer" || message.kind === "error") {
      const waiting = this.waiting.get(message.id);
      if (waiting === undefined) return;
      this.waiting.delete(message.id);
      clearTimeout(waiting.timer);
      if (message.kind === "answer") waiting.resolve(message.result);
      else waiting.reject(message.lost === true ? new ConnectionLost(message.message) : new PageRefused(message.stale === true, message.message));
      return;
    }
    for (const listener of this.listeners) listener(message);
  }

  end(): void {
    if (!this.open) return;
    this.open = false;
    this.tabs = [];
    for (const { timer, reject } of this.waiting.values()) {
      clearTimeout(timer);
      reject(new ConnectionLost("Your browser isn't connected any more."));
    }
    this.waiting.clear();
    this.socket.close();
    for (const close of this.closers) close();
  }
}

/** Lets the extension in the user's own browsers connect. Nothing else gets past the first message. */
export class ExtensionLink {
  private readonly server = new WebSocketServer({ noServer: true, maxPayload: MAX_BYTES });
  private readonly browsers = new Map<string, ConnectedBrowser>();
  private unproven = 0;

  constructor(
    private readonly pairing: ExtensionPairing,
    private readonly port: number,
    /** A browser came, went, or changed its tabs. */
    private readonly changed: () => void,
  ) {}

  list(): readonly ConnectedBrowser[] {
    return [...this.browsers.values()];
  }

  /** For the "upgrade" event of the local server. A web page can't get here: its Origin says what it is. */
  readonly upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer): void => {
    const { host, origin } = request.headers;
    const local = host === `127.0.0.1:${this.port}`;
    if (request.url !== EXTENSION_PATH || !local || origin === undefined || !EXTENSION_ORIGIN.test(origin) || this.unproven >= MAX_UNPROVEN) {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    this.server.handleUpgrade(request, socket, head, (client) => this.meet(client));
  };

  /** The user took the pairing back. */
  forget(id: string): void {
    this.pairing.forget(id);
    this.browsers.get(id)?.end();
  }

  stop(): void {
    for (const browser of this.browsers.values()) browser.end();
    this.server.close();
  }

  private meet(socket: WebSocket): void {
    this.unproven += 1;
    let counted = true;
    const done = (): void => {
      if (counted) this.unproven -= 1;
      counted = false;
    };
    const say = (message: AppHandshake): void => socket.send(JSON.stringify(message));
    const nonce = randomBytes(32).toString("hex");
    let browser: ConnectedBrowser | undefined;
    let asked = false;
    let quiet = setTimeout(() => socket.close(), PROVE_MS);
    socket.on("error", () => socket.close());
    socket.on("close", () => {
      clearTimeout(quiet);
      done();
      if (browser === undefined) return;
      if (this.browsers.get(browser.id) === browser) this.browsers.delete(browser.id);
      browser.end();
      this.changed();
    });
    const first = async (raw: unknown): Promise<void> => {
      // One try for each connection, also while the first is still being checked.
      if (asked) return socket.close();
      asked = true;
      const message = extensionHandshakeSchema.safeParse(raw);
      if (!message.success) {
        say({ kind: "refused", message: "This version of the extension doesn't fit. Update Ghosthands and the extension." });
        return socket.close();
      }
      // The proof check starts now, so the time before the message was mostly the browser starting or pairing.
      clearTimeout(quiet);
      quiet = setTimeout(() => socket.close(), PROVE_MS);
      const answer = await this.pairing.answer(message.data, nonce);
      if (socket.readyState !== socket.OPEN) return;
      if (!answer.ok) {
        say({ kind: "refused", message: answer.message });
        return socket.close();
      }
      done();
      browser = new ConnectedBrowser(answer.id, answer.browser, socket);
      this.browsers.get(answer.id)?.end();
      this.browsers.set(answer.id, browser);
      say({ kind: "welcome", proof: answer.proof, ...(answer.paired === undefined ? {} : { paired: answer.paired }) });
      // It proved itself, so it gets the same quiet time as later before its first message after the welcome.
      clearTimeout(quiet);
      quiet = setTimeout(() => socket.close(), QUIET_MS);
      this.changed();
    };
    socket.on("message", (data, binary) => {
      let raw: unknown;
      try {
        if (binary) throw new Error("not text");
        raw = JSON.parse((data as Buffer).toString("utf8"));
      } catch {
        return socket.close();
      }
      if (browser === undefined) return void first(raw).catch(() => socket.close());
      const message = fromExtensionSchema.safeParse(raw);
      if (!message.success) return socket.close();
      clearTimeout(quiet);
      quiet = setTimeout(() => socket.close(), QUIET_MS);
      browser.handle(message.data);
      if (message.data.kind === "tabs") this.changed();
    });
    say({ kind: "hello", version: EXTENSION_VERSION, nonce });
  }
}
