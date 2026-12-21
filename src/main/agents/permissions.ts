import type { AgentCapability } from "../../shared/agents.js";

/** What an agent may do on a device. "view" covers screenshots and the UI tree; "control" covers input. */
export type Capability = AgentCapability;

export interface PermissionRequest {
  readonly agentId: string;
  readonly serial: string;
  readonly capability: Capability;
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
  private readonly answers = new Map<string, Answer>();
  private readonly pending = new Map<string, Promise<Answer>>();

  constructor(
    private readonly ask: (request: PermissionRequest) => Promise<Answer>,
    private readonly waitMs = 50_000,
    /** Checks persistent "always allow" grants stored between runs. */
    private readonly isAllowed?: (request: PermissionRequest) => boolean,
  ) {}

  async check(request: PermissionRequest): Promise<CheckResult> {
    if (this.isAllowed?.(request) === true) return "allow";
    if (request.capability === "view" && this.answers.get(key({ ...request, capability: "control" })) === "allow") {
      return "allow";
    }
    const k = key(request);
    const known = this.answers.get(k);
    if (known !== undefined) return known;
    let pending = this.pending.get(k);
    if (pending === undefined) {
      pending = this.ask(request)
        .catch((): Answer => "deny")
        .then((answer) => {
          this.answers.set(k, answer);
          this.pending.delete(k);
          return answer;
        });
      this.pending.set(k, pending);
    }
    return raceTimeout(pending, this.waitMs);
  }

  /** Forgets everything an agent was allowed, e.g. when it is removed. */
  forgetAgent(agentId: string): void {
    for (const k of this.answers.keys()) if (k.startsWith(`${agentId}\n`)) this.answers.delete(k);
  }

  /** Forgets one agent, device and capability answer after a persistent grant is revoked. */
  forget(request: PermissionRequest): void {
    this.answers.delete(key(request));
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
