import { randomUUID } from "node:crypto";
import type {
  AcpAgentId,
  AcpAgentInfo,
  AcpEvent,
  AcpPromptResult,
  AcpStartResult,
} from "../../shared/acp.js";
import type { AcpSpawner } from "./process.js";
import { AcpSession, type AcpAgentToken, type AcpStdioBridge } from "./session.js";

export interface AcpManagerOptions {
  /** Runs detection against the current PATH. */
  readonly detect: () => readonly AcpAgentInfo[];
  readonly spawn: AcpSpawner;
  /** Creates a named token in the Ghosthands agent registry. Throws when the name is taken. */
  readonly createToken: (name: string) => AcpAgentToken;
  readonly revokeToken: (tokenId: string) => void;
  readonly mcpPort: number;
  readonly stdioBridge?: AcpStdioBridge | undefined;
  /** Working folder for the agent's session/new request. */
  readonly cwd: () => string;
  readonly resolveDeviceName?: ((serial: string) => Promise<string | undefined>) | undefined;
  readonly allowAlways?: boolean | undefined;
  readonly timeoutMs?: number | undefined;
  readonly newSessionId?: (() => string) | undefined;
  readonly newRequestId?: (() => string) | undefined;
  readonly send: (event: AcpEvent) => void;
}

/** Owns every in-app ACP agent session in the main process. */
export class AcpManager {
  private readonly sessions = new Map<string, AcpSession>();
  private readonly starting = new Set<AcpSession>();

  constructor(private readonly options: AcpManagerOptions) {}

  detect(): AcpAgentInfo[] {
    return this.options.detect().map((agent) => ({ ...agent, args: [...agent.args] }));
  }

  async start(agentId: AcpAgentId): Promise<AcpStartResult> {
    const agent = this.options.detect().find((item) => item.id === agentId);
    if (agent === undefined) {
      return { ok: false, error: "That agent is not in Ghosthands' list. Pick another agent." };
    }
    if (!agent.installed) {
      return {
        ok: false,
        error: agent.reason ?? `${agent.name} is not installed. Install it, then try again.`,
      };
    }
    if (agent.supported === false) {
      return { ok: false, error: agent.reason ?? `${agent.name} cannot be started here. Install a native build, then try again.` };
    }
    if (agent.command.trim() === "") {
      return { ok: false, error: `${agent.name} is not installed. Install it, then try again.` };
    }
    const sessionId = this.options.newSessionId?.() ?? randomUUID();
    const session = new AcpSession({
      id: sessionId,
      agent,
      cwd: this.options.cwd(),
      spawn: this.options.spawn,
      mcpPort: this.options.mcpPort,
      ...(this.options.stdioBridge === undefined ? {} : { stdioBridge: this.options.stdioBridge }),
      createToken: this.options.createToken,
      revokeToken: this.options.revokeToken,
      ...(this.options.resolveDeviceName === undefined
        ? {}
        : { resolveDeviceName: this.options.resolveDeviceName }),
      ...(this.options.allowAlways === undefined ? {} : { allowAlways: this.options.allowAlways }),
      ...(this.options.timeoutMs === undefined ? {} : { timeoutMs: this.options.timeoutMs }),
      ...(this.options.newRequestId === undefined ? {} : { newRequestId: this.options.newRequestId }),
      send: this.options.send,
    });
    this.starting.add(session);
    try {
      const snapshot = await session.start();
      this.sessions.set(sessionId, session);
      return { ok: true, session: snapshot };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      this.starting.delete(session);
    }
  }

  async prompt(sessionId: string, text: string): Promise<AcpPromptResult> {
    const session = this.sessions.get(sessionId);
    if (session === undefined) {
      return { ok: false, error: "This agent session is not running. Start the agent again." };
    }
    return session.prompt(text);
  }

  cancel(sessionId: string): void {
    this.sessions.get(sessionId)?.cancel();
  }

  stop(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session === undefined) return;
    this.sessions.delete(sessionId);
    session.stop();
  }

  respondPermission(requestId: string, optionId?: string): void {
    for (const session of this.sessions.values()) {
      if (session.respondPermission(requestId, optionId)) return;
    }
  }

  stopAll(): void {
    const sessions = [...this.sessions.values(), ...this.starting];
    this.sessions.clear();
    for (const session of sessions) session.stop();
  }
}
