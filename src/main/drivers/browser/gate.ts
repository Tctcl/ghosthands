import { lookup } from "node:dns/promises";
import { connect, createServer, isIP, type LookupFunction, type Server, type Socket } from "node:net";
import { placeOf } from "../../../shared/addresses.js";
import { BLOCKED_HOSTS, blockedPlace } from "./address.js";

/** For tests and the benchmark, whose pages come from this computer. The app never sets any of it. */
export interface TestAllowance {
  readonly thisComputer?: boolean;
  /** Names and the IP addresses they lead to. */
  readonly names?: Readonly<Record<string, readonly string[]>>;
}

interface Address {
  readonly address: string;
  readonly family: number;
}

const LEADS_HERE = "leads to this computer or a link-local address, which agents can't open.";
const CONNECT_MS = 20_000;

/** Reads a socket in pieces of a known size. */
class Reader {
  private buffer: Buffer = Buffer.alloc(0);
  private wake: (() => void) | undefined;
  private over = false;
  private readonly onData = (chunk: Buffer): void => {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    this.wake?.();
  };

  constructor(private readonly socket: Socket) {
    socket.on("data", this.onData);
    socket.once("close", () => {
      this.over = true;
      this.wake?.();
    });
  }

  async take(count: number): Promise<Buffer> {
    while (this.buffer.length < count) {
      if (this.over) throw new Error("Closed.");
      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });
    }
    const taken = this.buffer.subarray(0, count);
    this.buffer = this.buffer.subarray(count);
    return taken;
  }

  /** Hands the socket over, with what came too early. */
  end(): void {
    this.socket.pause();
    this.socket.off("data", this.onData);
    if (this.buffer.length > 0) this.socket.unshift(this.buffer);
  }
}

/**
 * The only way from a managed browser to the network: a SOCKS proxy on 127.0.0.1. The browser gives it names, so it is
 * the one that looks them up, and it connects to exactly the address it checked. A name can't change its address in
 * between, and it doesn't matter whether a link, a redirect, a frame, a script or a WebSocket asked.
 */
export class Gate {
  private readonly sockets = new Set<Socket>();
  /** Hosts with a port in the home network that the user allowed, because an agent was allowed to go there. */
  private readonly home = new Set<string>();
  private readonly problems: { readonly host: string; readonly text: string }[] = [];
  private count = 0;

  private constructor(
    private readonly server: Server,
    readonly port: number,
    private readonly allowance: TestAllowance,
  ) {
    server.on("connection", (socket) => void this.serve(socket));
  }

  static async open(allowance: TestAllowance = {}): Promise<Gate> {
    const server = createServer({ allowHalfOpen: true });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("The browser's way to the network couldn't be opened.");
    return new Gate(server, address.port, allowance);
  }

  /** After the user allowed this website. It only matters for the home network, which nothing else can open. */
  allow(address: string): void {
    const url = new URL(address);
    this.home.add(`${bare(url.hostname)}:${url.port === "" ? (url.protocol === "https:" ? 443 : 80) : url.port}`);
  }

  /** How many connections were refused or failed so far. */
  get failures(): number {
    return this.count;
  }

  /** What was wrong with the last one after that many. */
  problemSince(failures: number): string | undefined {
    const problem = this.count > failures ? this.problems.at(-1) : undefined;
    return problem === undefined ? undefined : `${problem.host} ${problem.text}`;
  }

  close(): void {
    this.server.close();
    for (const socket of this.sockets) socket.destroy();
  }

  private keep(socket: Socket): void {
    this.sockets.add(socket);
    socket.on("error", () => socket.destroy());
    socket.once("close", () => this.sockets.delete(socket));
  }

  private async serve(client: Socket): Promise<void> {
    this.keep(client);
    const reader = new Reader(client);
    try {
      const [version, methods = 0] = await reader.take(2);
      if (version !== 5) throw new Error("Not SOCKS 5.");
      await reader.take(methods);
      client.write(Buffer.from([5, 0]));
      const [, command, , type] = await reader.take(4);
      if (command !== 1) throw new Error("Only connections.");
      const host = await readHost(reader, type);
      const port = (await reader.take(2)).readUInt16BE();
      const upstream = await this.connect(host, port);
      if (upstream === undefined || client.destroyed) {
        upstream?.destroy();
        client.end(Buffer.from([5, 4, 0, 1, 0, 0, 0, 0, 0, 0]));
        return;
      }
      reader.end();
      client.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
      client.pipe(upstream);
      upstream.pipe(client);
      client.once("close", () => upstream.destroy());
      upstream.once("close", () => client.destroy());
    } catch {
      client.destroy();
    }
  }

  /** Undefined when nothing was sent, or nobody answered. */
  private async connect(host: string, port: number): Promise<Socket | undefined> {
    const addresses = await this.addressesOf(host, port);
    if (typeof addresses === "string") {
      this.count += 1;
      this.problems.splice(0, this.problems.length, { host, text: addresses });
      return undefined;
    }
    // Only the addresses that were checked. Nothing is looked up a second time.
    const checked = ((_host, _options, done) => done(null, [...addresses])) as LookupFunction;
    const socket = connect({ host: "checked.invalid", port, lookup: checked, autoSelectFamily: true, allowHalfOpen: true, noDelay: true });
    this.keep(socket);
    const connected = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), CONNECT_MS);
      socket.once("connect", () => resolve(true));
      socket.once("close", () => resolve(false));
      socket.once("close", () => clearTimeout(timer));
      socket.once("connect", () => clearTimeout(timer));
    });
    if (connected) return socket;
    socket.destroy();
    this.count += 1;
    this.problems.splice(0, this.problems.length, { host, text: "doesn't answer." });
    return undefined;
  }

  /** The addresses to connect to, or why not. */
  private async addressesOf(host: string, port: number): Promise<readonly Address[] | string> {
    const name = bare(host);
    if (BLOCKED_HOSTS.some((blocked) => blocked === name)) return "can't be opened by agents.";
    const here = this.allowance.thisComputer === true;
    if (!here && blockedPlace(name)) return LEADS_HERE;
    const given = this.allowance.names?.[name];
    let found: readonly Address[];
    if (given !== undefined) found = given.map((address) => ({ address, family: isIP(address) }));
    else if (isIP(name) !== 0) found = [{ address: name, family: isIP(name) }];
    else found = await lookup(name, { all: true }).catch(() => []);
    if (found.length === 0) return "wasn't found. Check the address.";
    // One bad address is enough. A name with a good and a bad one is a known trick.
    if (!here && found.some(({ address }) => blockedPlace(address))) return LEADS_HERE;
    if (!here && found.some(({ address }) => placeOf(address) === "home-network") && !this.home.has(`${name}:${port}`)) {
      return `(port ${port}) is in the user's own network. Use goto with its full address, so the user is asked.`;
    }
    return found;
  }
}

const bare = (host: string): string => host.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();

async function readHost(reader: Reader, type: number | undefined): Promise<string> {
  if (type === 1) return [...(await reader.take(4))].join(".");
  if (type === 3) return (await reader.take((await reader.take(1))[0] ?? 0)).toString("latin1");
  if (type !== 4) throw new Error("Unknown kind of address.");
  const bytes = await reader.take(16);
  const groups = Array.from({ length: 8 }, (_, index) => bytes.readUInt16BE(index * 2).toString(16)).join(":");
  return bare(new URL(`http://[${groups}]/`).hostname);
}
