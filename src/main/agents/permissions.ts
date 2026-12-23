import type { AgentCapability } from "../../shared/agents.js";

/** What an agent may do on a device. "view" covers screenshots and the UI tree; "control" covers input. */
export type Capability = AgentCapability;

export interface PermissionRequest {
  readonly agentId: string;
  readonly serial: string;
  readonly capability: Capability;
}

/** One remembered answer for the current app run. */
export interface SessionPermission {
  readonly agentId: string;
  readonly serial: string;
  readonly capability: Capability;
  readonly answer: Answer;
}

export type Answer = "allow" | "deny";

/** "pending" means the user hasn't answered yet; the prompt stays open and a later call gets the answer. */
export type CheckResult = Answer | "pending";

/**
 * Remembers the user's answers until the app restarts and asks once per agent, device and
 * capability. Concurrent requests for the same thing share one prompt. Control implies view.
 *
 * A call waits at most `waitMs` for the answer (MCP clients time out after about a minute),
 * but the prompt stays open: when the user answers later, the answer is remembered.
 */
export class PermissionBroker {
  private readonly answers = new Map<string, { readonly request: PermissionRequest; readonly answer: Answer }>();
  private readonly pending = new Map<string, Promise<Answer>>();

  constructor(
    private readonly ask: (request: PermissionRequest) => Promise<Answer>,
    private readonly waitMs = 50_000,
    /** Checks persistent "always allow" grants stored between runs. */
    private readonly isAllowed?: (request: PermissionRequest) => boolean,
  ) {}

  async check(request: PermissionRequest): Promise<CheckResult> {
    if (this.isAllowed?.(request) === true) return "allow";
    if (
      request.capability === "view" &&
      this.answers.get(key({ ...request, capability: "control" }))?.answer === "allow"
    ) {
      return "allow";
    }
    const k = key(request);
    const known = this.answers.get(k);
    if (known !== undefined) return known.answer;
    let pending = this.pending.get(k);
    if (pending === undefined) {
      pending = this.ask(request)
        .catch((): Answer => "deny")
        .then((answer) => {
          if (this.pending.get(k) === pending) {
            this.answers.set(k, { request, answer });
            this.pending.delete(k);
          }
          return answer;
        });
      this.pending.set(k, pending);
    }
    return raceTimeout(pending, this.waitMs);
  }

  /** Every remembered session answer, for the agent's details in the window. */
  list(): SessionPermission[] {
    return [...this.answers.values()].map((entry) => ({
      agentId: entry.request.agentId,
      serial: entry.request.serial,
      capability: entry.request.capability,
      answer: entry.answer,
    }));
  }

  /** Forgets everything an agent was allowed, e.g. when it is removed or disconnected. */
  forgetAgent(agentId: string): void {
    for (const [k, entry] of this.answers) {
      if (entry.request.agentId === agentId) this.answers.delete(k);
    }
    for (const k of this.pending.keys()) if (k.startsWith(`${agentId}\n`)) this.pending.delete(k);
  }

  /** Forgets one agent, device and capability answer after a persistent grant is revoked. */
  forget(request: PermissionRequest): void {
    const k = key(request);
    this.answers.delete(k);
    this.pending.delete(k);
  }
}

function key(request: PermissionRequest): string {
  return `${request.agentId}\n${request.serial}\n${request.capability}`;
}

function raceTimeout(promise: Promise<Answer>, ms: number): Promise<CheckResult> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve("pending"), ms);
    void promise.then((answer) => {
      clearTimeout(timer);
      resolve(answer);
    });
  });
}
