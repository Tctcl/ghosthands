/** The right to write to one target. Everyone else may only look. */
interface Lease {
  readonly agentId: string;
  usedAt: number;
  /** A batch is running, which can wait for the user for minutes. */
  busy: boolean;
}

/** One writer for each target, and a line for agents that wait for any free one. */
export class WriteLeases {
  private readonly leases = new Map<string, Lease>();
  private readonly lines = new Map<string, { agentId: string; askedAt: number }[]>();

  constructor(
    private readonly quietMs: number,
    private readonly now: () => number,
  ) {}

  /** The agent that may write. A lease nobody used for a while is over. */
  holder(target: string): string | undefined {
    const lease = this.leases.get(target);
    if (lease === undefined) return undefined;
    if (lease.busy || this.now() - lease.usedAt < this.quietMs) return lease.agentId;
    this.leases.delete(target);
    return undefined;
  }

  /** False when another agent has it. */
  take(target: string, agentId: string): boolean {
    const holder = this.holder(target);
    if (holder !== undefined && holder !== agentId) return false;
    const lease = this.leases.get(target);
    if (lease === undefined) this.leases.set(target, { agentId, usedAt: this.now(), busy: false });
    else lease.usedAt = this.now();
    return true;
  }

  setBusy(target: string, agentId: string, busy: boolean): void {
    const lease = this.leases.get(target);
    if (lease?.agentId !== agentId) return;
    lease.busy = busy;
    lease.usedAt = this.now();
  }

  end(target: string): void {
    this.leases.delete(target);
  }

  /** Every target someone may write to right now. */
  targets(): string[] {
    return [...this.leases.keys()].filter((target) => this.holder(target) !== undefined);
  }

  /** The agent is gone: its leases and its places in line. */
  forget(agentId: string): void {
    for (const [target, lease] of this.leases) if (lease.agentId === agentId) this.leases.delete(target);
    for (const [kind, line] of this.lines) this.lines.set(kind, line.filter((entry) => entry.agentId !== agentId));
  }

  /** Puts the agent in line, or keeps its place, and says how many are ahead. Who stops asking loses the place. */
  queue(kind: string, agentId: string): number {
    const line = (this.lines.get(kind) ?? []).filter(
      (entry) => entry.agentId === agentId || this.now() - entry.askedAt < this.quietMs,
    );
    this.lines.set(kind, line);
    const place = line.findIndex((entry) => entry.agentId === agentId);
    const mine = line[place];
    if (mine === undefined) return line.push({ agentId, askedAt: this.now() }) - 1;
    mine.askedAt = this.now();
    return place;
  }

  leaveLine(kind: string, agentId: string): void {
    this.lines.set(kind, (this.lines.get(kind) ?? []).filter((entry) => entry.agentId !== agentId));
  }
}
