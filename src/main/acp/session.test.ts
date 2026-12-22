import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { AcpEvent, AcpPermissionRequest, AcpSessionSnapshot } from "../../shared/acp.js";
import { AcpManager } from "./host.js";
import { JsonRpcClient } from "./jsonrpc.js";
import type { AcpProcess, AcpSpawner } from "./process.js";
import type { AcpAgentToken, AcpStdioBridge } from "./session.js";

type RequestParams = Record<string, unknown>;

const OPEN_OPTIONS = [
  { optionId: "allow", name: "Allow once", kind: "allow_once" },
  { optionId: "always", name: "Always allow", kind: "allow_always" },
  { optionId: "deny", name: "Deny", kind: "reject_once" },
  { optionId: "never", name: "Never", kind: "reject_always" },
];

interface PromptContext {
  readonly agent: FakeAgent;
  readonly params: RequestParams;
}

class FakeAgent {
  readonly toAgent = new PassThrough();
  readonly fromAgent = new PassThrough();
  readonly stderr = new PassThrough();
  readonly rpc: JsonRpcClient;
  readonly requests: Array<{ method: string; params: unknown }> = [];
  readonly notifications: Array<{ method: string; params: unknown }> = [];
  readonly order: string[] = [];
  http = true;
  promptScript: ((context: PromptContext) => void) | undefined;
  promptResult: unknown = { stopReason: "end_turn" };
  private resolvePrompt: ((value: unknown) => void) | undefined;
  private cancelHandler: (() => void) | undefined;

  constructor() {
    this.rpc = new JsonRpcClient(this.toAgent, this.fromAgent, {
      request: (method, params) => this.handleRequest(method, params),
      notification: (method, params) => {
        this.order.push(`notify:${method}`);
        this.notifications.push({ method, params });
        if (method === "session/cancel") this.cancelHandler?.();
      },
    });
  }

  private handleRequest(method: string, params: unknown): unknown {
    this.requests.push({ method, params });
    if (method === "initialize") {
      return {
        protocolVersion: 1,
        agentCapabilities: { mcpCapabilities: { http: this.http } },
      };
    }
    if (method === "session/new") return { sessionId: "agent-session-1" };
    if (method === "session/prompt") {
      const context: PromptContext = { agent: this, params: (params ?? {}) as RequestParams };
      return new Promise((resolve) => {
        let settled = false;
        const finish = (value: unknown): void => {
          if (settled) return;
          settled = true;
          this.resolvePrompt = undefined;
          this.cancelHandler = undefined;
          resolve(value);
        };
        this.resolvePrompt = finish;
        this.cancelHandler = () => finish({ stopReason: "cancelled" });
        try {
          this.promptScript?.(context);
        } catch {
          finish({ stopReason: "end_turn" });
        }
      });
    }
    throw new Error(`Unexpected request ${method}`);
  }

  finishPrompt(value: unknown = this.promptResult): void {
    this.resolvePrompt?.(value);
  }

  sendUpdate(sessionId: string, update: Record<string, unknown>): void {
    this.rpc.notify("session/update", { sessionId, update });
  }

  askPermission(toolCall: Record<string, unknown>, options: readonly Record<string, unknown>[] = OPEN_OPTIONS): Promise<unknown> {
    return this.rpc.request("session/request_permission", {
      sessionId: "agent-session-1",
      toolCall,
      options,
    });
  }

  dispose(): void {
    this.rpc.close();
  }
}

class FakeChild implements AcpProcess {
  readonly stdin;
  readonly stdout;
  readonly stderr;
  killed = false;
  private readonly exitListeners: Array<(code: number | null) => void> = [];
  private readonly errorListeners: Array<(error: Error) => void> = [];

  constructor(readonly agent: FakeAgent) {
    this.stdin = agent.toAgent;
    this.stdout = agent.fromAgent;
    this.stderr = agent.stderr;
  }

  onExit(listener: (code: number | null) => void): void {
    this.exitListeners.push(listener);
  }

  onError(listener: (error: Error) => void): void {
    this.errorListeners.push(listener);
  }

  kill(): void {
    if (this.killed) return;
    this.killed = true;
    this.agent.order.push("kill");
    this.agent.dispose();
    for (const listener of this.exitListeners) listener(0);
  }
}

function openCode(): Parameters<AcpManager["start"]>["0"] {
  return "opencode";
}

function setup(options: {
  http?: boolean;
  taken?: string[];
  stdioBridge?: AcpStdioBridge;
  script?: (context: PromptContext) => void;
} = {}): {
  manager: AcpManager;
  agent: FakeAgent;
  child: FakeChild;
  events: AcpEvent[];
  tokens: AcpAgentToken[];
  revoked: string[];
  taken: Set<string>;
} {
  const agent = new FakeAgent();
  agent.http = options.http ?? true;
  if (options.script !== undefined) agent.promptScript = options.script;
  const child = new FakeChild(agent);
  const events: AcpEvent[] = [];
  const tokens: AcpAgentToken[] = [];
  const revoked: string[] = [];
  const taken = new Set(options.taken ?? []);
  const spawn = vi.fn<AcpSpawner>(() => child);
  const manager = new AcpManager({
    detect: () => [
      {
        id: "opencode",
        name: "OpenCode",
        installed: true,
        command: "opencode",
        args: ["acp"],
        installHelpUrl: "https://opencode.ai/docs/acp/",
      },
    ],
    spawn,
    createToken: (name) => {
      if (taken.has(name)) throw new Error(`A token named ${name} already exists. Pick another name.`);
      taken.add(name);
      const token: AcpAgentToken = {
        id: `token-${tokens.length + 1}`,
        name,
        slot: tokens.length + 1,
        token: `gh_test_${tokens.length + 1}`,
      };
      tokens.push(token);
      return token;
    },
    revokeToken: (id) => {
      revoked.push(id);
      const token = tokens.find((item) => item.id === id);
      if (token !== undefined) taken.delete(token.name);
    },
    mcpPort: 47110,
    ...(options.stdioBridge === undefined ? {} : { stdioBridge: options.stdioBridge }),
    cwd: () => "C:\\Projects\\demo",
    resolveDeviceName: async (serial) => (serial === "emulator-5554" ? "Pixel 7 Pro" : undefined),
    send: (event) => events.push(event),
    timeoutMs: 1000,
  });
  return { manager, agent, child, events, tokens, revoked, taken };
}

async function waitFor<T>(check: () => T | undefined, timeoutMs = 1500): Promise<T> {
  const started = Date.now();
  for (;;) {
    const value = check();
    if (value !== undefined) return value;
    if (Date.now() - started > timeoutMs) throw new Error("Timed out waiting for test condition.");
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

function snapshots(events: readonly AcpEvent[]): AcpSessionSnapshot[] {
  return events.filter((event): event is Extract<AcpEvent, { kind: "session" }> => event.kind === "session").map((event) => event.session);
}

describe("AcpManager session flow", () => {
  it("initializes, injects the HTTP Ghosthands MCP server with its own token, and streams updates", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { manager, agent, child, events, tokens, revoked } = setup({ taken: ["opencode"] });
    const started = await manager.start(openCode());
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const sessionId = started.session.sessionId;
    expect(started.session).toMatchObject({
      agentId: "opencode",
      agentName: "OpenCode",
      tokenName: "opencode-2",
      status: "ready",
      turn: 0,
    });
    expect(tokens).toHaveLength(1);
    expect(tokens[0]).toMatchObject({ name: "opencode-2", slot: 1, token: "gh_test_1" });

    const initialize = agent.requests.find((request) => request.method === "initialize");
    expect(initialize?.params).toMatchObject({
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    });
    const newSession = agent.requests.find((request) => request.method === "session/new");
    expect(newSession?.params).toMatchObject({
      cwd: "C:\\Projects\\demo",
      mcpServers: [
        {
          type: "http",
          name: "ghosthands",
          url: "http://127.0.0.1:47110/mcp",
          headers: [{ name: "Authorization", value: "Bearer gh_test_1" }],
        },
      ],
    });

    let permissionOutcome: unknown;
    let permissionRequest: AcpPermissionRequest | undefined;
    agent.promptScript = ({ agent: fake }) => {
      fake.sendUpdate("agent-session-1", {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "Checking the phone." },
      });
      fake.sendUpdate("agent-session-1", {
        sessionUpdate: "agent_thought_chunk",
        content: { type: "text", text: "Need to tap the button." },
      });
      fake.sendUpdate("agent-session-1", {
        sessionUpdate: "plan",
        entries: [
          { content: "Read the screen", priority: "high", status: "completed" },
          { content: "Collect rewards", priority: "high", status: "in_progress" },
          { content: "Check the mailbox", priority: "medium", status: "pending" },
        ],
      });
      fake.sendUpdate("agent-session-1", {
        sessionUpdate: "tool_call",
        toolCallId: "call-1",
        title: "ghosthands_screenshot",
        kind: "read",
        status: "in_progress",
        rawInput: { serial: "emulator-5554", display: "main" },
      });
      void fake
        .askPermission({ toolCallId: "call-2", title: "Run the tests", kind: "execute", rawInput: { command: "npm test" } })
        .then((outcome) => {
          permissionOutcome = outcome;
          fake.sendUpdate("agent-session-1", {
            sessionUpdate: "tool_call_update",
            toolCallId: "call-1",
            status: "completed",
          });
          fake.sendUpdate("agent-session-1", {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "All done." },
          });
          fake.finishPrompt({ stopReason: "end_turn" });
        });
    };

    const promptPromise = manager.prompt(sessionId, "Collect daily rewards");
    permissionRequest = await waitFor(() =>
      events
        .filter((event): event is Extract<AcpEvent, { kind: "permission" }> => event.kind === "permission")
        .map((event) => event.request)[0],
    );
    expect(permissionRequest).toMatchObject({
      agentId: "opencode",
      agentName: "OpenCode",
      tokenName: "opencode-2",
      slot: 1,
      title: "Run the tests",
      kind: "execute",
      detail: "npm test",
      cwd: "C:\\Projects\\demo",
      bypassesGhosthands: false,
    });
    expect(permissionRequest.options.map((option) => option.optionId)).toEqual(["allow", "deny", "never"]);

    manager.respondPermission(permissionRequest.requestId, "allow");
    await expect(promptPromise).resolves.toEqual({ ok: true, stopReason: "end_turn" });
    expect(permissionOutcome).toEqual({ outcome: { outcome: "selected", optionId: "allow" } });

    const promptRequest = agent.requests.find((request) => request.method === "session/prompt");
    expect(promptRequest?.params).toEqual({
      sessionId: "agent-session-1",
      prompt: [{ type: "text", text: "Collect daily rewards" }],
    });

    const messages = events.filter((event) => event.kind === "message").map((event) => event.text);
    expect(messages).toEqual(["Checking the phone.", "All done."]);
    const thoughts = events.filter((event) => event.kind === "thought").map((event) => event.text);
    expect(thoughts).toEqual(["Need to tap the button."]);

    const final = snapshots(events).at(-1);
    expect(final).toMatchObject({ status: "done", turn: 1, request: "Collect daily rewards", stopReason: "end_turn" });
    expect(final?.plan).toHaveLength(3);
    expect(final?.plan[1]).toEqual({ content: "Collect rewards", priority: "high", status: "in_progress" });
    expect(final?.toolCalls).toEqual([
      { toolCallId: "call-1", title: "ghosthands_screenshot", kind: "read", status: "completed" },
    ]);
    expect(final?.panels).toEqual(["emulator-5554", "main"]);
    expect(events.some((event) => event.kind === "permission-done" && event.requestId === permissionRequest?.requestId)).toBe(true);

    manager.stop(sessionId);
    expect(agent.notifications.some((item) => item.method === "session/cancel")).toBe(true);
    expect(agent.order.indexOf("notify:session/cancel")).toBeLessThan(agent.order.indexOf("kill"));
    expect(child.killed).toBe(true);
    expect(revoked).toEqual(["token-1"]);
    expect(snapshots(events).at(-1)?.status).toBe("stopped");

    const logged = [...consoleSpy.mock.calls, ...errorSpy.mock.calls].flat().join(" ");
    expect(logged).not.toContain("Collect daily rewards");
    expect(logged).not.toContain("Checking the phone.");
    consoleSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it("marks adb permission requests as bypassing Ghosthands and never accepts allow_always", async () => {
    const { manager, agent, events } = setup();
    const started = await manager.start(openCode());
    if (!started.ok) throw new Error(started.error);
    const sessionId = started.session.sessionId;
    expect(agent.http).toBe(true);

    let outcome: unknown;
    agent.promptScript = ({ agent: fake }) => {
      fake.sendUpdate("agent-session-1", {
        sessionUpdate: "tool_call",
        toolCallId: "shell-1",
        title: "Run a command",
        kind: "execute",
      });
      void fake
        .askPermission({
          toolCallId: "call-adb",
          title: "Tap the screen with adb",
          kind: "execute",
          rawInput: { command: "adb -s emulator-5554 shell input tap 10 20" },
        })
        .then((response) => {
          outcome = response;
          fake.finishPrompt({ stopReason: "end_turn" });
        });
    };
    const first = manager.prompt(sessionId, "Tap once");
    const request = await waitFor(() =>
      events
        .filter((event): event is Extract<AcpEvent, { kind: "permission" }> => event.kind === "permission")
        .map((event) => event.request)[0],
    );
    expect(request.bypassesGhosthands).toBe(true);
    expect(request.guard).toEqual({
      tools: ["adb"],
      serials: ["emulator-5554"],
      deviceName: "Pixel 7 Pro",
    });
    expect(request.options.map((option) => option.kind)).toEqual(["allow_once", "reject_once", "reject_always"]);
    manager.respondPermission(request.requestId, "allow");
    await expect(first).resolves.toEqual({ ok: true, stopReason: "end_turn" });
    expect(outcome).toEqual({ outcome: { outcome: "selected", optionId: "allow" } });

    // A second turn: trying to pick the hidden allow_always option cancels the request instead.
    agent.promptScript = ({ agent: fake }) => {
      void fake
        .askPermission(
          { toolCallId: "call-fastboot", title: "Fastboot", kind: "execute", rawInput: { command: "fastboot -s R58M flash boot boot.img" } },
        )
        .then((response) => {
          outcome = response;
          fake.finishPrompt({ stopReason: "end_turn" });
        });
    };
    const eventsBefore = events.length;
    const second = manager.prompt(sessionId, "Flash boot");
    const secondRequest = await waitFor(() =>
      events
        .slice(eventsBefore)
        .filter((event): event is Extract<AcpEvent, { kind: "permission" }> => event.kind === "permission")
        .map((event) => event.request)[0],
    );
    expect(secondRequest.bypassesGhosthands).toBe(true);
    expect(secondRequest.guard).toEqual({ tools: ["fastboot"], serials: ["R58M"], deviceName: "R58M" });
    manager.respondPermission(secondRequest.requestId, "always");
    await expect(second).resolves.toEqual({ ok: true, stopReason: "end_turn" });
    expect(outcome).toEqual({ outcome: { outcome: "cancelled" } });
    manager.stop(sessionId);
  });

  it("keeps cancellation and stopping separate: cancel ends the turn, stop kills and revokes", async () => {
    const { manager, agent, child, events, revoked } = setup();
    const started = await manager.start(openCode());
    if (!started.ok) throw new Error(started.error);
    const sessionId = started.session.sessionId;

    let permissionOutcome: unknown;
    agent.promptScript = ({ agent: fake }) => {
      fake.sendUpdate("agent-session-1", {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "Waiting." },
      });
      void fake
        .askPermission({ toolCallId: "call-wait", title: "Run a command", kind: "execute", rawInput: { command: "npm test" } })
        .then(
          (response) => {
            permissionOutcome = response;
          },
          () => undefined,
        );
    };
    const first = manager.prompt(sessionId, "Wait for me");
    await waitFor(() =>
      events
        .filter((event): event is Extract<AcpEvent, { kind: "permission" }> => event.kind === "permission")
        .map((event) => event.request)[0],
    );
    manager.cancel(sessionId);
    await expect(first).resolves.toEqual({ ok: true, stopReason: "cancelled" });
    expect(permissionOutcome).toEqual({ outcome: { outcome: "cancelled" } });
    expect(snapshots(events).at(-1)?.status).toBe("cancelled");
    expect(child.killed).toBe(false);
    expect(agent.notifications.at(-1)).toEqual({ method: "session/cancel", params: { sessionId: "agent-session-1" } });

    // Starting a new turn in the same session works, then Stop cancels and kills the process.
    let secondPermission: AcpPermissionRequest | undefined;
    agent.promptScript = ({ agent: fake }) => {
      void fake
        .askPermission({ toolCallId: "call-stop", title: "Run a command", kind: "execute", rawInput: { command: "npm run build" } })
        .then(
          () => undefined,
          () => undefined,
        );
    };
    const before = events.length;
    const second = manager.prompt(sessionId, "Build it");
    secondPermission = await waitFor(() =>
      events
        .slice(before)
        .filter((event): event is Extract<AcpEvent, { kind: "permission" }> => event.kind === "permission")
        .map((event) => event.request)[0],
    );
    expect(secondPermission).toBeDefined();
    manager.stop(sessionId);
    await expect(second).resolves.toEqual({ ok: false, error: "The agent was stopped." });
    expect(child.killed).toBe(true);
    expect(revoked).toEqual(["token-1"]);
    expect(agent.order.indexOf("notify:session/cancel")).toBeLessThan(agent.order.indexOf("kill"));
    const last = snapshots(events).at(-1);
    expect(last?.status).toBe("stopped");
    expect(events.some((event) => event.kind === "permission-done" && event.requestId === secondPermission?.requestId)).toBe(true);
    // Stopping again or prompting a stopped session returns a clear error.
    manager.stop(sessionId);
    await expect(manager.prompt(sessionId, "again")).resolves.toMatchObject({ ok: false });
  });

  it("uses the stdio bridge only when the agent has no HTTP MCP support", async () => {
    const bridge: AcpStdioBridge = {
      command: "C:\\Ghosthands\\ghosthands.exe",
      args: ["C:\\Ghosthands\\packages\\mcp-bridge\\dist\\index.js"],
      env: [{ name: "ELECTRON_RUN_AS_NODE", value: "1" }],
    };
    const { manager, agent } = setup({ http: false, stdioBridge: bridge });
    const started = await manager.start(openCode());
    expect(started.ok).toBe(true);
    const newSession = agent.requests.find((request) => request.method === "session/new");
    expect(newSession?.params).toMatchObject({
      mcpServers: [
        {
          name: "ghosthands",
          command: bridge.command,
          args: bridge.args,
          env: [
            { name: "ELECTRON_RUN_AS_NODE", value: "1" },
            { name: "GHOSTHANDS_TOKEN", value: "gh_test_1" },
            { name: "GHOSTHANDS_MCP_URL", value: "http://127.0.0.1:47110/mcp" },
          ],
        },
      ],
    });
    const servers = (newSession?.params as { mcpServers?: Array<Record<string, unknown>> } | undefined)?.mcpServers ?? [];
    expect(servers[0]).not.toHaveProperty("type");
    if (started.ok) manager.stop(started.session.sessionId);
  });

  it("reports an agent that can reach neither HTTP MCP nor a stdio bridge", async () => {
    const { manager, agent, child, events, tokens } = setup({ http: false });
    const started = await manager.start(openCode());
    expect(started).toEqual({
      ok: false,
      error:
        "This agent cannot reach Ghosthands because it does not support HTTP MCP servers and the stdio bridge is not built. Build the bridge with pnpm --filter ghosthands-mcp build, then try again.",
    });
    expect(tokens).toEqual([]);
    expect(child.killed).toBe(true);
    expect(snapshots(events)).toEqual([]);
    expect(agent.requests.map((request) => request.method)).toEqual(["initialize"]);
  });

  it("reports exit and invalid replies with plain errors", async () => {
    const { manager, agent, child, events, revoked } = setup();
    agent.promptScript = ({ agent: fake }) => {
      fake.sendUpdate("agent-session-1", {
        sessionUpdate: "tool_call",
        toolCallId: "call-1",
        title: "Run a command",
        kind: "execute",
        status: "in_progress",
        rawInput: { command: "ls" },
      });
      child.kill();
    };
    const started = await manager.start(openCode());
    if (!started.ok) throw new Error(started.error);
    const prompt = manager.prompt(started.session.sessionId, "Run ls");
    await expect(prompt).resolves.toEqual({
      ok: false,
      error: "The agent process exited before finishing. Start it again to continue.",
    });
    expect(revoked).toEqual(["token-1"]);
    expect(snapshots(events).at(-1)).toMatchObject({
      status: "error",
      error: "The agent process exited before finishing. Start it again to continue.",
    });
    expect(agent.requests.length).toBeGreaterThan(0);
  });
});
