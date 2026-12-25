import type { ServerDescription } from "../mcp/describe.js";

/** One JSON-RPC message as it travels between the agent and Ghosthands. */
export interface RpcMessage {
  readonly jsonrpc: "2.0";
  readonly id?: string | number;
  readonly method?: string;
  readonly params?: unknown;
  readonly result?: unknown;
  readonly error?: unknown;
}

export interface RelayReply {
  readonly status: number;
  readonly sessionId?: string | undefined;
  readonly body: string;
}

export interface RelayDeps {
  /** Sends one message to the app. Rejects with a NotRunningError when nothing listens there. */
  readonly post: (message: RpcMessage, sessionId: string | undefined) => Promise<RelayReply>;
  /** Tells the app that this agent is gone. */
  readonly end: (sessionId: string) => Promise<void>;
  /** Starts Ghosthands with its live view. */
  readonly launch: () => void;
  /** What the app last said about its tools, so an agent can start without starting the app. */
  readonly description: () => ServerDescription | undefined;
  readonly write: (message: RpcMessage) => void;
  readonly sleep: (ms: number) => Promise<void>;
}

export class NotRunningError extends Error {}

const START_TRIES = 60;
const START_STEP_MS = 500;
const CLOSED = "The user closed Ghosthands. Ask them to open it again if you still need the phone.";
const LOST = "The connection to Ghosthands was lost, so it isn't known whether this worked. Look at the screen before you try it again.";
const NO_START = "Ghosthands did not start. Ask the user to open it.";

/** Reads the JSON body, or the last message of an event stream. */
function parseBody(body: string): RpcMessage | undefined {
  const lines = body.split("\n").filter((line) => line.startsWith("data: "));
  try {
    return JSON.parse(lines.at(-1)?.slice(6) ?? body) as RpcMessage;
  } catch {
    return undefined;
  }
}

/**
 * Passes messages between an agent's stdio and the app. The app is started only when the agent
 * wants to do something, never just because the agent itself was opened.
 */
export class Relay {
  private session: string | undefined;
  /** Once connected, a closed app stays closed: the user may have quit it to stop this agent. */
  private wasConnected = false;
  private hello: unknown;
  private connecting: Promise<void> | undefined;

  constructor(private readonly deps: RelayDeps) {}

  async handle(message: RpcMessage): Promise<void> {
    if (message.method === undefined) return;
    if (message.id === undefined) {
      if (this.session !== undefined) await this.deps.post(message, this.session).catch(() => undefined);
      return;
    }
    try {
      this.deps.write({ ...(await this.answer(message, message.method)), id: message.id });
    } catch (error) {
      this.deps.write(this.failure(message.id, message.method, error instanceof Error ? error.message : String(error)));
    }
  }

  async close(): Promise<void> {
    const session = this.session;
    this.session = undefined;
    if (session !== undefined) await this.deps.end(session).catch(() => undefined);
  }

  private async answer(message: RpcMessage, method: string): Promise<RpcMessage> {
    if (method === "ping") return { jsonrpc: "2.0", result: {} };
    if (method === "initialize") {
      this.hello = message.params;
      try {
        return await this.open(message);
      } catch (error) {
        if (!(error instanceof NotRunningError)) throw error;
        const known = this.described();
        const asked = (message.params as { protocolVersion?: unknown } | undefined)?.protocolVersion;
        return {
          jsonrpc: "2.0",
          result: {
            protocolVersion: typeof asked === "string" ? asked : "2025-06-18",
            capabilities: known.capabilities,
            serverInfo: known.serverInfo,
            ...(known.instructions === undefined ? {} : { instructions: known.instructions }),
          },
        };
      }
    }
    if (method === "tools/list" && this.session === undefined) return { jsonrpc: "2.0", result: { tools: this.described().tools } };
    if (this.session === undefined) await this.connect();
    return this.forward(message);
  }

  private described(): ServerDescription {
    const known = this.deps.description();
    if (known === undefined) throw new Error("Open Ghosthands once, then start this agent again.");
    return known;
  }

  private async forward(message: RpcMessage): Promise<RpcMessage> {
    const reply = await this.send(message);
    // The app restarted and doesn't know this session. It refused before doing anything, so asking again is safe.
    if (reply.status === 404) {
      this.session = undefined;
      await this.connect();
      return this.read(await this.send(message));
    }
    return this.read(reply);
  }

  private async send(message: RpcMessage): Promise<RelayReply> {
    try {
      return await this.deps.post(message, this.session);
    } catch (error) {
      this.session = undefined;
      throw new Error(error instanceof NotRunningError ? CLOSED : LOST, { cause: error });
    }
  }

  private read(reply: RelayReply): RpcMessage {
    const message = parseBody(reply.body);
    if (message?.jsonrpc !== "2.0") throw new Error(reply.body.trim() || `Ghosthands answered with status ${reply.status}.`);
    return message;
  }

  /** Starts a session with the running app. */
  private async open(message: RpcMessage): Promise<RpcMessage> {
    const reply = await this.deps.post(message, undefined);
    const answer = this.read(reply);
    if (reply.sessionId === undefined) {
      // For example a token that was replaced. Without a session no step can work.
      const said = (answer.error as { message?: unknown } | undefined)?.message;
      throw new Error(typeof said === "string" ? said : `Ghosthands refused the connection with status ${reply.status}.`);
    }
    this.session = reply.sessionId;
    this.wasConnected = true;
    return answer;
  }

  private connect(): Promise<void> {
    this.connecting ??= this.reach().finally(() => {
      this.connecting = undefined;
    });
    return this.connecting;
  }

  private async reach(): Promise<void> {
    const hello: RpcMessage = {
      jsonrpc: "2.0",
      id: "ghosthands-connect",
      method: "initialize",
      params: this.hello ?? { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "agent", version: "1" } },
    };
    for (let tried = 0; tried <= START_TRIES; tried++) {
      try {
        await this.open(hello);
        await this.deps.post({ jsonrpc: "2.0", method: "notifications/initialized" }, this.session);
        return;
      } catch (error) {
        if (!(error instanceof NotRunningError)) throw error;
        if (this.wasConnected) throw new Error(CLOSED, { cause: error });
        if (tried === 0) this.deps.launch();
        await this.deps.sleep(START_STEP_MS);
      }
    }
    throw new Error(NO_START);
  }

  private failure(id: string | number, method: string, text: string): RpcMessage {
    // A tool's error is something the agent reads and can act on.
    if (method === "tools/call") return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text }], isError: true } };
    return { jsonrpc: "2.0", id, error: { code: -32000, message: text } };
  }
}
