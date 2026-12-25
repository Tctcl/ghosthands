import { describe, expect, it, vi } from "vitest";
import { NotRunningError, Relay, type RelayReply, type RpcMessage } from "./relay.js";

const HELLO: RpcMessage = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name: "Codex" } } };
const TAP: RpcMessage = { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "tap" } };

function setup(options: { running?: boolean; starts?: boolean; described?: boolean } = {}) {
  const app = { running: options.running ?? false, sessions: new Set<string>(), count: 0, fail: undefined as Error | undefined, refuse: false };
  const posted: RpcMessage[] = [];
  const written: RpcMessage[] = [];
  const launch = vi.fn<() => void>(() => {
    if (options.starts !== false) app.running = true;
  });
  const relay = new Relay({
    post: async (message, sessionId): Promise<RelayReply> => {
      if (!app.running) throw new NotRunningError("no");
      if (app.fail !== undefined) throw app.fail;
      if (message.method === "initialize" && app.refuse) return { status: 401, body: JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "The token is not valid." } }) };
      if (message.method === "initialize") {
        const id = `s${++app.count}`;
        app.sessions.add(id);
        return { status: 200, sessionId: id, body: JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { from: "app" } }) };
      }
      if (sessionId === undefined || !app.sessions.has(sessionId)) return { status: 404, body: "Session not found." };
      posted.push(message);
      return { status: 200, body: JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { did: message.method } }) };
    },
    end: async (id) => void app.sessions.delete(id),
    launch,
    description: () => (options.described === false ? undefined : { capabilities: { tools: {} }, serverInfo: { name: "ghosthands" }, instructions: "Look first.", tools: [{ name: "tap" }] }),
    write: (message) => written.push(message),
    sleep: async () => undefined,
  });
  return { relay, app, posted, written, launch };
}

describe("Relay", () => {
  it("introduces itself and lists tools without starting the app", async () => {
    const { relay, written, launch } = setup();
    await relay.handle(HELLO);
    await relay.handle({ jsonrpc: "2.0", method: "notifications/initialized" });
    await relay.handle({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    expect(written[0]).toMatchObject({ id: 1, result: { protocolVersion: "2025-06-18", instructions: "Look first." } });
    expect(written[1]).toEqual({ jsonrpc: "2.0", id: 2, result: { tools: [{ name: "tap" }] } });
    expect(launch).not.toHaveBeenCalled();
  });

  it("starts the app once for the first steps and passes them on", async () => {
    const { relay, written, launch, app } = setup();
    await relay.handle(HELLO);
    await Promise.all([relay.handle(TAP), relay.handle({ ...TAP, id: 3 })]);
    expect(launch).toHaveBeenCalledTimes(1);
    expect(app.count).toBe(1);
    expect(written.slice(1).map((message) => message.id).toSorted()).toEqual([2, 3]);
    expect(written[1]).toMatchObject({ result: { did: "tools/call" } });
  });

  it("uses an app that is already open", async () => {
    const { relay, written, launch } = setup({ running: true });
    await relay.handle(HELLO);
    await relay.handle(TAP);
    expect(written[0]).toMatchObject({ id: 1, result: { from: "app" } });
    expect(launch).not.toHaveBeenCalled();
  });

  it("does not bring back an app that the user closed", async () => {
    const { relay, written, launch, app } = setup({ running: true });
    await relay.handle(HELLO);
    app.running = false;
    await relay.handle(TAP);
    await relay.handle({ ...TAP, id: 3 });
    expect(launch).not.toHaveBeenCalled();
    for (const message of written.slice(1)) expect(JSON.stringify(message)).toContain("The user closed Ghosthands");
  });

  it("joins an app that was restarted, without doing a step twice", async () => {
    const { relay, posted, app } = setup({ running: true });
    await relay.handle(HELLO);
    app.sessions.clear();
    await relay.handle(TAP);
    expect(posted.filter((message) => message.method === "tools/call")).toHaveLength(1);
  });

  it("says that a step may have worked when the connection breaks", async () => {
    const { relay, written, app } = setup({ running: true });
    await relay.handle(HELLO);
    app.fail = new Error("reset");
    await relay.handle(TAP);
    expect(written[1]).toMatchObject({ id: 2, result: { isError: true } });
    expect(JSON.stringify(written[1])).toContain("isn't known whether this worked");
  });

  it("gives up when the app doesn't start, and says what to do without a tool list", async () => {
    const { relay, written } = setup({ starts: false });
    await relay.handle(TAP);
    expect(JSON.stringify(written[0])).toContain("did not start");
    const fresh = setup({ described: false });
    await fresh.relay.handle(HELLO);
    expect(fresh.written[0]).toMatchObject({ id: 1, error: { message: expect.stringContaining("Open Ghosthands once") } });
  });

  it("passes on why the app refused the connection", async () => {
    const { relay, written, app, posted } = setup();
    app.refuse = true;
    await relay.handle(HELLO);
    await relay.handle(TAP);
    expect(written[1]).toMatchObject({ id: 2, result: { isError: true, content: [{ text: "The token is not valid." }] } });
    expect(posted).toEqual([]);
  });

  it("tells the app when the agent leaves", async () => {
    const { relay, app } = setup({ running: true });
    await relay.handle(HELLO);
    await relay.close();
    expect(app.sessions.size).toBe(0);
  });
});
