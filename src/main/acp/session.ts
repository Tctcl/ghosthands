import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  classifyAdbGuard,
  extractPanelTokens,
  extractToolCommand,
  extractToolDetail,
  mergeAdbGuardResults,
  visiblePermissionOptions,
  type AcpAgentInfo,
  type AcpEvent,
  type AcpGuardInfo,
  type AcpPermissionOption,
  type AcpPermissionRequest,
  type AcpPlanEntry,
  type AcpPromptResult,
  type AcpSessionSnapshot,
  type AcpSessionStatus,
  type AcpToolCallInfo,
} from "../../shared/acp.js";
import { JsonRpcClient, JsonRpcError } from "./jsonrpc.js";
import type { AcpProcess, AcpSpawner } from "./process.js";

/** A named Ghosthands token created for one in-app agent. */
export interface AcpAgentToken {
  readonly id: string;
  readonly name: string;
  readonly slot: number;
  readonly token: string;
}

/** The stdio bridge to Ghosthands' HTTP MCP endpoint, when built in the repo. */
export interface AcpStdioBridge {
  readonly command: string;
  readonly args: readonly string[];
  readonly env?: readonly { readonly name: string; readonly value: string }[];
}

export interface AcpSessionOptions {
  readonly id: string;
  readonly agent: AcpAgentInfo;
  readonly cwd: string;
  readonly spawn: AcpSpawner;
  readonly mcpPort: number;
  readonly stdioBridge?: AcpStdioBridge | undefined;
  readonly createToken: (name: string) => AcpAgentToken;
  readonly revokeToken: (tokenId: string) => void;
  readonly resolveDeviceName?: ((serial: string) => Promise<string | undefined>) | undefined;
  /** When false (the default), allow_always options are never offered or accepted. */
  readonly allowAlways?: boolean | undefined;
  readonly timeoutMs?: number | undefined;
  readonly newRequestId?: (() => string) | undefined;
  readonly send: (event: AcpEvent) => void;
}

const initializeResultSchema = z.object({
  protocolVersion: z.number().optional(),
  agentCapabilities: z
    .object({
      mcpCapabilities: z
        .object({
          http: z.boolean().optional(),
        })
        .optional(),
    })
    .optional(),
});

const sessionNewResultSchema = z.object({
  sessionId: z.string().min(1),
});

const promptResultSchema = z.object({
  stopReason: z.string().min(1),
});

const sessionUpdateParamsSchema = z.object({
  sessionId: z.string().min(1),
  update: z.record(z.string(), z.unknown()),
});

const contentBlockSchema = z.object({
  type: z.string(),
  text: z.string().optional(),
});

const planEntrySchema = z.object({
  content: z.string(),
  priority: z.string().optional(),
  status: z.string().optional(),
});

const toolCallSchema = z.object({
  toolCallId: z.string().min(1),
  title: z.string().optional(),
  kind: z.string().optional(),
  status: z.string().optional(),
  rawInput: z.unknown().optional(),
});

const permissionToolCallSchema = z.object({
  toolCallId: z.string().min(1),
  title: z.string().optional(),
  kind: z.string().optional(),
  rawInput: z.unknown().optional(),
});

const permissionParamsSchema = z.object({
  sessionId: z.string().min(1),
  toolCall: permissionToolCallSchema,
  options: z.array(z.unknown()),
});

const rawPermissionOptionSchema = z.object({
  optionId: z.string().min(1),
  name: z.string().min(1),
  kind: z.string().min(1),
});

type PermissionOutcome =
  | { readonly outcome: { readonly outcome: "selected"; readonly optionId: string } }
  | { readonly outcome: { readonly outcome: "cancelled" } };

interface PendingPermission {
  readonly resolve: (outcome: PermissionOutcome) => void;
  readonly options: readonly AcpPermissionOption[];
}

interface McpServerEntry {
  readonly [key: string]: unknown;
}

function cancelledOutcome(): PermissionOutcome {
  return { outcome: { outcome: "cancelled" } };
}

function sentence(text: string, fallback: string): string {
  const trimmed = text.trim();
  if (trimmed === "") return fallback;
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function contentText(value: unknown): string | undefined {
  const parsed = contentBlockSchema.safeParse(value);
  if (!parsed.success || parsed.data.type !== "text") return undefined;
  return parsed.data.text;
}

function parsePlanEntries(value: unknown): AcpPlanEntry[] | undefined {
  const parsed = z.array(z.unknown()).safeParse(value);
  if (!parsed.success) return undefined;
  const entries: AcpPlanEntry[] = [];
  for (const item of parsed.data) {
    const entry = planEntrySchema.safeParse(item);
    if (!entry.success) continue;
    const priority = entry.data.priority === "high" || entry.data.priority === "low" ? entry.data.priority : "medium";
    const status =
      entry.data.status === "in_progress" || entry.data.status === "completed" ? entry.data.status : "pending";
    entries.push({ content: entry.data.content, priority, status });
  }
  return entries;
}

function parsePermissionOptions(raw: readonly unknown[]): AcpPermissionOption[] {
  const options: AcpPermissionOption[] = [];
  for (const item of raw) {
    const parsed = rawPermissionOptionSchema.safeParse(item);
    if (!parsed.success) continue;
    const kind = parsed.data.kind;
    if (kind === "allow_once" || kind === "allow_always" || kind === "reject_once" || kind === "reject_always") {
      options.push({ optionId: parsed.data.optionId, name: parsed.data.name, kind });
    }
  }
  return options;
}

function rawInputCwd(rawInput: unknown): string | undefined {
  if (typeof rawInput !== "object" || rawInput === null || Array.isArray(rawInput)) return undefined;
  const value = (rawInput as Record<string, unknown>)["cwd"];
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function buildMcpServers(
  supportsHttp: boolean,
  token: string,
  port: number,
  bridge: AcpStdioBridge | undefined,
): McpServerEntry[] {
  const url = `http://127.0.0.1:${port}/mcp`;
  if (supportsHttp) {
    return [
      {
        type: "http",
        name: "ghosthands",
        url,
        headers: [{ name: "Authorization", value: `Bearer ${token}` }],
      },
    ];
  }
  if (bridge === undefined) return [];
  const env = [
    ...(bridge.env ?? []).filter(
      (entry) => entry.name !== "GHOSTHANDS_TOKEN" && entry.name !== "GHOSTHANDS_MCP_URL",
    ),
    { name: "GHOSTHANDS_TOKEN", value: token },
    { name: "GHOSTHANDS_MCP_URL", value: url },
  ].map((entry) => ({ name: entry.name, value: entry.value }));
  return [
    {
      name: "ghosthands",
      command: bridge.command,
      args: [...bridge.args],
      env,
    },
  ];
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/**
 * One ACP connection to an in-app agent: starts the process, initializes it,
 * creates a session with the Ghosthands MCP server (HTTP or the stdio bridge),
 * forwards updates, and asks the user before the agent's own PC tools run.
 */
export class AcpSession {
  private child: AcpProcess | undefined;
  private rpc: JsonRpcClient | undefined;
  private acpSessionId: string | undefined;
  private token: AcpAgentToken | undefined;
  private status: AcpSessionStatus = "starting";
  private statusError: string | undefined;
  private stopReason: string | undefined;
  private request = "";
  private turn = 0;
  private plan: AcpPlanEntry[] = [];
  private toolCalls: AcpToolCallInfo[] = [];
  private panels: string[] = [];
  private stopped = false;
  private started = false;
  private spawnError: Error | undefined;
  private readonly pendingPermissions = new Map<string, PendingPermission>();

  constructor(private readonly options: AcpSessionOptions) {}

  snapshot(): AcpSessionSnapshot {
    const token = this.token;
    return {
      sessionId: this.options.id,
      agentId: this.options.agent.id,
      agentName: this.options.agent.name,
      tokenName: token?.name ?? this.options.agent.id,
      slot: token?.slot ?? 1,
      turn: this.turn,
      status: this.status,
      request: this.request,
      plan: this.plan.map((entry) => ({ ...entry })),
      toolCalls: this.toolCalls.map((entry) => ({ ...entry })),
      panels: [...this.panels],
      ...(this.stopReason === undefined ? {} : { stopReason: this.stopReason }),
      ...(this.statusError === undefined ? {} : { error: this.statusError }),
    };
  }

  async start(): Promise<AcpSessionSnapshot> {
    const agent = this.options.agent;
    try {
      let child: AcpProcess;
      try {
        child = this.options.spawn(agent.command, agent.args, { cwd: this.options.cwd });
      } catch {
        throw new Error(`Could not start ${agent.name}. Check that it is installed, then try again.`);
      }
      this.child = child;
      child.onExit(() => this.handleExit());
      child.onError((error) => {
        this.spawnError = error;
        this.handleExit();
      });
      if (child.stdin === null || child.stdout === null) {
        throw new Error(`Could not start ${agent.name}. Check that it is installed, then try again.`);
      }
      this.rpc = new JsonRpcClient(child.stdout, child.stdin, {
        request: (method, params) => this.handleClientRequest(method, params),
        notification: (method, params) => this.handleNotification(method, params),
      });
      const timeoutMs = this.options.timeoutMs ?? 30_000;
      const initRaw = await withTimeout(
        this.rpc.request("initialize", {
          protocolVersion: 1,
          clientCapabilities: {
            fs: { readTextFile: false, writeTextFile: false },
            terminal: false,
          },
          clientInfo: { name: "Ghosthands", version: "0.1.0" },
        }),
        timeoutMs,
        `${agent.name} did not answer in time. Check that it runs in a terminal, then try again.`,
      );
      const init = initializeResultSchema.safeParse(initRaw);
      if (!init.success) {
        throw new Error(`${agent.name} sent an invalid reply. Check the agent version, then try again.`);
      }
      const supportsHttp = init.data.agentCapabilities?.mcpCapabilities?.http === true;
      const bridge = this.options.stdioBridge;
      if (!supportsHttp && bridge === undefined) {
        throw new Error(
          "This agent cannot reach Ghosthands because it does not support HTTP MCP servers and the stdio bridge is not built. Build the bridge with pnpm --filter ghosthands-mcp build, then try again.",
        );
      }
      const token = this.allocateToken(agent);
      this.token = token;
      const mcpServers = buildMcpServers(supportsHttp, token.token, this.options.mcpPort, bridge);
      const newRaw = await withTimeout(
        this.rpc.request("session/new", { cwd: this.options.cwd, mcpServers }),
        timeoutMs,
        `${agent.name} did not open a session in time. Check that it runs in a terminal, then try again.`,
      );
      const newSession = sessionNewResultSchema.safeParse(newRaw);
      if (!newSession.success) {
        throw new Error(`${agent.name} did not return a session. Check the agent version, then try again.`);
      }
      this.acpSessionId = newSession.data.sessionId;
      this.status = "ready";
      this.started = true;
      this.emit();
      return this.snapshot();
    } catch (error) {
      this.abortStart();
      if (error instanceof Error && error.message !== "") throw error;
      throw new Error(`Could not start ${agent.name}. Check that it is installed, then try again.`, { cause: error });
    }
  }

  async prompt(text: string): Promise<AcpPromptResult> {
    if (this.rpc === undefined || this.acpSessionId === undefined || this.stopped) {
      return { ok: false, error: "This agent session is not running. Start the agent again." };
    }
    if (this.status === "running" || this.status === "cancelling" || this.status === "starting") {
      return {
        ok: false,
        error: `${this.options.agent.name} is still working on the previous request. Stop it or wait for it to finish.`,
      };
    }
    if (this.status !== "ready" && this.status !== "done" && this.status !== "cancelled") {
      return { ok: false, error: "This agent session has ended. Start it again to continue." };
    }
    this.turn += 1;
    const turn = this.turn;
    this.request = text;
    this.status = "running";
    this.statusError = undefined;
    this.stopReason = undefined;
    this.plan = [];
    this.toolCalls = [];
    this.panels = [];
    this.emit();
    try {
      const raw = await this.rpc.request("session/prompt", {
        sessionId: this.acpSessionId,
        prompt: [{ type: "text", text }],
      });
      const finishedStatus = this.currentStatus();
      if (finishedStatus === "stopped") return { ok: false, error: "The agent was stopped." };
      if (this.turn !== turn) return { ok: true, stopReason: "cancelled" };
      const parsed = promptResultSchema.safeParse(raw);
      const stopReason = parsed.success ? parsed.data.stopReason : "end_turn";
      this.stopReason = stopReason;
      this.status = stopReason === "cancelled" ? "cancelled" : "done";
      this.emit();
      return { ok: true, stopReason };
    } catch (error) {
      const failedStatus = this.currentStatus();
      if (failedStatus === "stopped") return { ok: false, error: "The agent was stopped." };
      if (failedStatus === "error") {
        return { ok: false, error: this.statusError ?? "The agent stopped before finishing." };
      }
      const message = error instanceof Error ? error.message : "";
      this.statusError = sentence(message, "The agent stopped before finishing.");
      this.status = "error";
      this.emit();
      return { ok: false, error: this.statusError };
    }
  }

  private currentStatus(): AcpSessionStatus {
    return this.status;
  }

  /** Sends session/cancel for the current turn and cancels pending permission prompts. */
  cancel(): void {
    if (this.stopped || this.rpc === undefined || this.acpSessionId === undefined) return;
    if (this.status !== "running") return;
    this.cancelPendingPermissions();
    this.status = "cancelling";
    this.emit();
    try {
      this.rpc.notify("session/cancel", { sessionId: this.acpSessionId });
    } catch {
      // The process may have exited in the same tick; handleExit reports it.
    }
  }

  /** Sends session/cancel when a session is open, then kills the agent process and drops its token. */
  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.cancelPendingPermissions();
    if (this.acpSessionId !== undefined) {
      try {
        this.rpc?.notify("session/cancel", { sessionId: this.acpSessionId });
      } catch {
        // The process may already be gone.
      }
    }
    this.status = "stopped";
    this.statusError = undefined;
    this.emit();
    try {
      this.rpc?.close(new Error("The agent was stopped."));
    } catch {
      // Already closed.
    }
    this.killChild();
    this.revokeTokenOnce();
  }

  /** Answers a pending session/request_permission. An unknown or hidden option cancels it. */
  respondPermission(requestId: string, optionId?: string): boolean {
    const pending = this.pendingPermissions.get(requestId);
    if (pending === undefined) return false;
    this.pendingPermissions.delete(requestId);
    const option = optionId === undefined ? undefined : pending.options.find((item) => item.optionId === optionId);
    const outcome: PermissionOutcome =
      option === undefined
        ? cancelledOutcome()
        : { outcome: { outcome: "selected", optionId: option.optionId } };
    this.options.send({ kind: "permission-done", requestId });
    pending.resolve(outcome);
    return true;
  }

  private allocateToken(agent: AcpAgentInfo): AcpAgentToken {
    const base = agent.id;
    let lastError: unknown;
    for (let index = 1; index <= 32; index++) {
      const name = index === 1 ? base : `${base}-${index}`;
      try {
        return this.options.createToken(name);
      } catch (error) {
        lastError = error;
      }
    }
    const detail = lastError instanceof Error && lastError.message.trim() !== "" ? ` ${sentence(lastError.message, "")}` : "";
    throw new Error(`Could not create a Ghosthands token for ${agent.name}.${detail} Check Agents settings, then try again.`);
  }

  private abortStart(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.cancelPendingPermissions();
    try {
      this.rpc?.close(new Error("The agent could not start."));
    } catch {
      // Already closed.
    }
    this.killChild();
    this.revokeTokenOnce();
  }

  private handleExit(): void {
    if (this.stopped) return;
    this.stopped = true;
    const previousStatus = this.status;
    this.cancelPendingPermissions();
    try {
      this.rpc?.close(new Error("The agent process exited."));
    } catch {
      // Already closed.
    }
    this.revokeTokenOnce();
    if (!this.started) return;
    if (previousStatus === "done" || previousStatus === "cancelled") {
      this.status = "stopped";
      this.emit();
      return;
    }
    if (
      previousStatus !== "running" &&
      previousStatus !== "cancelling" &&
      previousStatus !== "ready" &&
      previousStatus !== "starting"
    ) {
      return;
    }
    this.status = "error";
    const spawnCode = this.spawnError === undefined ? undefined : (this.spawnError as NodeJS.ErrnoException).code;
    if (spawnCode === "ENOENT") {
      this.statusError = `Could not start ${this.options.agent.name}. Install it, then try again.`;
    } else if (previousStatus === "running" || previousStatus === "cancelling") {
      this.statusError = "The agent process exited before finishing. Start it again to continue.";
    } else {
      this.statusError = "The agent process exited. Start it again to continue.";
    }
    this.emit();
  }

  private killChild(): void {
    const child = this.child;
    this.child = undefined;
    if (child === undefined) return;
    try {
      child.kill();
    } catch {
      // Already gone.
    }
  }

  private revokeTokenOnce(): void {
    const token = this.token;
    this.token = undefined;
    if (token === undefined) return;
    try {
      this.options.revokeToken(token.id);
    } catch {
      // The token store may be unavailable during shutdown.
    }
  }

  private emit(): void {
    this.options.send({ kind: "session", session: this.snapshot() });
  }

  private cancelPendingPermissions(): void {
    for (const requestId of this.pendingPermissions.keys()) {
      this.respondPermission(requestId, undefined);
    }
  }

  private handleClientRequest(method: string, params: unknown): Promise<unknown> | unknown {
    if (method === "session/request_permission") return this.handlePermissionRequest(params);
    throw new JsonRpcError(-32601, `Ghosthands does not support the agent's ${method} request.`);
  }

  private handleNotification(method: string, params: unknown): void {
    if (method === "session/update") this.handleSessionUpdate(params);
  }

  private handleSessionUpdate(params: unknown): void {
    const parsed = sessionUpdateParamsSchema.safeParse(params);
    if (!parsed.success) return;
    if (this.acpSessionId === undefined || parsed.data.sessionId !== this.acpSessionId) return;
    const update = parsed.data.update;
    const kind = update["sessionUpdate"];
    if (typeof kind !== "string") return;
    switch (kind) {
      case "agent_message_chunk": {
        const text = contentText(update["content"]);
        if (text !== undefined && text !== "") {
          this.options.send({
            kind: "message",
            sessionId: this.options.id,
            turn: this.turn,
            text,
          });
        }
        return;
      }
      case "agent_thought_chunk": {
        const text = contentText(update["content"]);
        if (text !== undefined && text !== "") {
          this.options.send({
            kind: "thought",
            sessionId: this.options.id,
            turn: this.turn,
            text,
          });
        }
        return;
      }
      case "plan": {
        const entries = parsePlanEntries(update["entries"]);
        if (entries === undefined) return;
        this.plan = entries;
        this.emit();
        return;
      }
      case "tool_call": {
        this.applyToolCall(update, true);
        return;
      }
      case "tool_call_update": {
        this.applyToolCall(update, false);
        return;
      }
      default:
        return;
    }
  }

  private applyToolCall(update: Record<string, unknown>, isNew: boolean): void {
    const parsed = toolCallSchema.safeParse(update);
    if (!parsed.success) return;
    const data = parsed.data;
    const existingIndex = this.toolCalls.findIndex((item) => item.toolCallId === data.toolCallId);
    const existing = existingIndex === -1 ? undefined : this.toolCalls[existingIndex];
    if (!isNew && existing === undefined && data.title === undefined && data.status === undefined) return;
    const title = data.title ?? existing?.title ?? "Tool call";
    const kind = data.kind ?? existing?.kind;
    const status = data.status ?? existing?.status;
    const info: AcpToolCallInfo = {
      toolCallId: data.toolCallId,
      title,
      ...(kind === undefined ? {} : { kind }),
      ...(status === undefined ? {} : { status }),
    };
    if (existingIndex === -1) this.toolCalls = [...this.toolCalls, info];
    else this.toolCalls = this.toolCalls.map((item, index) => (index === existingIndex ? info : item));
    for (const token of extractPanelTokens(data.rawInput)) {
      if (!this.panels.includes(token)) this.panels = [...this.panels, token];
    }
    this.emit();
  }

  private async handlePermissionRequest(params: unknown): Promise<PermissionOutcome> {
    const parsed = permissionParamsSchema.safeParse(params);
    if (!parsed.success) throw new JsonRpcError(-32602, "Invalid session/request_permission parameters.");
    if (this.acpSessionId === undefined || parsed.data.sessionId !== this.acpSessionId) {
      return cancelledOutcome();
    }
    const toolCall = parsed.data.toolCall;
    const allOptions = parsePermissionOptions(parsed.data.options);
    if (allOptions.length === 0) return cancelledOutcome();
    const visibleOptions = visiblePermissionOptions(allOptions, this.options.allowAlways === true);
    const title = toolCall.title ?? "Use a tool";
    const kind = toolCall.kind ?? "other";
    const command = extractToolCommand(toolCall.rawInput);
    const guard = mergeAdbGuardResults([
      ...(command === undefined ? [] : [classifyAdbGuard(command)]),
      ...(title === "" ? [] : [classifyAdbGuard(title)]),
    ]);
    let guardInfo: AcpGuardInfo | undefined;
    if (guard.bypassesGhosthands) {
      const names: string[] = [];
      if (this.options.resolveDeviceName !== undefined) {
        for (const serial of guard.serials) {
          try {
            const name = await this.options.resolveDeviceName(serial);
            if (name !== undefined && name.trim() !== "" && !names.includes(name)) names.push(name);
          } catch {
            // Fall back to showing the serial.
          }
        }
      }
      const deviceName = names.length > 0 ? names.join(", ") : guard.serials.length > 0 ? guard.serials.join(", ") : undefined;
      guardInfo = {
        tools: [...guard.tools],
        serials: [...guard.serials],
        ...(deviceName === undefined ? {} : { deviceName }),
      };
    }
    if (this.stopped) return cancelledOutcome();
    const detail = extractToolDetail(toolCall.rawInput);
    const cwd = rawInputCwd(toolCall.rawInput) ?? this.options.cwd;
    const requestId = this.options.newRequestId?.() ?? randomUUID();
    const request: AcpPermissionRequest = {
      requestId,
      sessionId: this.options.id,
      agentId: this.options.agent.id,
      agentName: this.options.agent.name,
      tokenName: this.token?.name ?? this.options.agent.id,
      slot: this.token?.slot ?? 1,
      toolCallId: toolCall.toolCallId,
      title,
      kind,
      ...(detail === undefined ? {} : { detail }),
      ...(cwd === "" ? {} : { cwd }),
      options: visibleOptions,
      bypassesGhosthands: guard.bypassesGhosthands,
      ...(guardInfo === undefined ? {} : { guard: guardInfo }),
    };
    return await new Promise<PermissionOutcome>((resolve) => {
      if (this.stopped) {
        resolve(cancelledOutcome());
        return;
      }
      this.pendingPermissions.set(requestId, { resolve, options: visibleOptions });
      this.options.send({ kind: "permission", request });
    });
  }
}
