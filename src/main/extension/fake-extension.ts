import { createDecipheriv, pbkdf2Sync, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket } from "ws";
import type { AppHandshake, FromExtension, ToExtension } from "../../shared/extension-protocol.js";
import type { ExtensionLink } from "./link.js";
import { proofOf } from "./pairing.js";

/** For tests: the other end of the link, written from the protocol. */
export class FakeExtension {
  id = "";
  secret = Buffer.alloc(0);
  refused: string | undefined;
  appProven = false;
  closed = false;
  readonly asked: ToExtension[] = [];
  private socket: WebSocket | undefined;

  constructor(
    private readonly port: number,
    private readonly answer: (ask: ToExtension) => unknown = () => ({}),
    private readonly kind: "chrome" | "firefox" = "chrome",
  ) {}

  /** Resolves when it is let in, or not. */
  connect(code?: string, origin = "chrome-extension://abcdefghijklmnopabcdefghijklmnop"): Promise<boolean> {
    this.closed = false;
    this.refused = undefined;
    return new Promise((resolve) => {
      const socket = new WebSocket(`ws://127.0.0.1:${this.port}/extension`, { origin });
      this.socket = socket;
      const nonce = randomBytes(32).toString("hex");
      let hello = "";
      let key = this.secret;
      socket.on("error", () => resolve(false));
      socket.on("close", () => {
        this.closed = true;
        resolve(false);
      });
      socket.on("message", (data: Buffer) => {
        const message = JSON.parse(data.toString("utf8")) as AppHandshake | ToExtension;
        switch (message.kind) {
          case "hello": {
            hello = message.nonce;
            if (code !== undefined) key = pbkdf2Sync(code.replaceAll("-", ""), `${hello}${nonce}`, 600_000, 32, "sha256");
            const proof = proofOf(key, "extension", hello, nonce);
            const same = { version: 1, browser: this.kind, nonce, proof };
            socket.send(JSON.stringify(code === undefined ? { kind: "prove", id: this.id, ...same } : { kind: "pair", ...same }));
            return;
          }
          case "refused":
            this.refused = message.message;
            return;
          case "welcome": {
            this.appProven = message.proof === proofOf(key, "app", nonce, hello);
            if (message.paired !== undefined && code !== undefined) {
              const locked = Buffer.from(message.paired.secret, "hex");
              const open = createDecipheriv("aes-256-gcm", pbkdf2Sync(code.replaceAll("-", ""), `wrap:${hello}${nonce}`, 600_000, 32, "sha256"), Buffer.from(message.paired.iv, "hex"));
              open.setAuthTag(locked.subarray(-16));
              this.secret = Buffer.concat([open.update(locked.subarray(0, -16)), open.final()]);
              this.id = message.paired.id;
            }
            return resolve(true);
          }
          default:
            this.asked.push(message);
            void Promise.resolve()
              .then(() => this.answer(message))
              .then(
                (result) => this.say({ kind: "answer", id: message.id, result: result ?? {} }),
                (error: unknown) => this.say({ kind: "error", id: message.id, message: error instanceof Error ? error.message : String(error) }),
              );
        }
      });
    });
  }

  say(message: FromExtension): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  raw(text: string): void {
    this.socket?.send(text);
  }

  close(): void {
    this.socket?.close();
  }
}

/** A local server with only the link on it. */
export async function serveLink(make: (port: number) => ExtensionLink): Promise<{ readonly link: ExtensionLink; readonly port: number; stop(): void }> {
  const server: Server = createServer((_request, response) => response.end());
  await new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const link = make(port);
  server.on("upgrade", link.upgrade);
  return {
    link,
    port,
    stop: () => {
      link.stop();
      server.closeAllConnections();
      server.close();
    },
  };
}
