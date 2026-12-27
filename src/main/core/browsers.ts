import type { AgentAction, AgentsState } from "../../shared/agents.js";
import type { BrowsersEvent, OpenBrowser } from "../../shared/browsers.js";
import type { AgentHub } from "../agents/hub.js";
import type { AgentSession } from "../agents/identity.js";
import { riskyButton } from "../agents/risky.js";
import type { Action, Observation, ObserveRequest, StopStream } from "../drivers/contract.js";
import type { BrowserDriver } from "../drivers/browser/driver.js";
import { shortAddress } from "../drivers/browser/address.js";
import { FIELDS } from "../drivers/browser/snapshot.js";
import { describeAction, DriverHost, type ActionLogEntry, type HostActResult, type StepContext, type TargetRef } from "../drivers/host.js";

export interface BrowsersDeps {
  readonly driver: BrowserDriver;
  readonly hub: Pick<AgentHub, "assertAgentCanAct" | "hasSession" | "askForBrowser" | "askForBrowserClick" | "noteBrowser">;
  readonly send: (event: BrowsersEvent) => void;
  readonly draw: (action: AgentAction) => void;
  readonly appendLog: (line: string) => void;
  /** How long a cursor needs to be seen before the action runs. */
  readonly drawMs?: number;
  /** How long the window may take to show a new browser. */
  readonly showMs?: number;
}

const KIND = "browser";
const RISKS = { buy: "it spends money", delete_account: "it deletes an account", erase: "it erases data" } as const;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => void setTimeout(resolve, ms));
const ref = (id: string): TargetRef => ({ kind: KIND, id });

/** Lets agents use browsers that Ghosthands starts: permissions, the panel in the window, the cursor and the log. */
export class Browsers {
  private readonly host: DriverHost;
  private readonly agents = new Map<string, AgentSession>();
  /** Each browser belongs to the agent that opened it. Another one never gets it with what is signed in there. */
  private readonly owners = new Map<string, { readonly agentId: string; readonly browser: OpenBrowser }>();
  /** The windows that show a browser right now. */
  private readonly shown = new Map<string, Set<number>>();
  private readonly streams = new Map<string, StopStream>();
  private readonly pausedAgents = new Set<string>();
  private readonly sending = new Map<string, { readonly agent: AgentSession; readonly id: string; readonly action: string }>();
  private paused = false;

  constructor(private readonly deps: BrowsersDeps) {
    this.host = new DriverHost({
      drivers: [deps.driver],
      onSession: ({ id }) => this.stream(id),
      rules: {
        permission: ({ agent, capability, scope }) => this.permission(agent.id, capability, scope),
        risk: (context) => {
          const risk = this.risk(context);
          return risk === undefined ? undefined : RISKS[risk.kind];
        },
        confirm: (context) => this.confirm(context),
        watched: (_agent, target) => (this.shown.get(target.id)?.size ?? 0) > 0,
        draw: async (context) => {
          this.draw(context);
          await sleep(deps.drawMs ?? 200);
        },
        log: (entry) => this.log(entry),
      },
    });
  }

  list(): OpenBrowser[] {
    return [...this.owners.values()].map(({ browser }) => browser);
  }

  async open(agent: AgentSession): Promise<{ readonly id: string; readonly observation: Observation }> {
    const result = await this.host.pool(this.known(agent), KIND, ({ id }) => (this.owners.get(id)?.agentId ?? agent.id) === agent.id);
    if (!result.ok) throw new Error(result.message);
    const { id, name } = result.target;
    const browser: OpenBrowser = { id, name, agentName: agent.nickname, slot: agent.slot };
    this.owners.set(id, { agentId: agent.id, browser });
    this.deps.send({ kind: "open", browser });
    const until = Date.now() + (this.deps.showMs ?? 5_000);
    while ((this.shown.get(id)?.size ?? 0) === 0 && Date.now() < until) await sleep(50);
    try {
      return { id, observation: await this.look(agent, id) };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`${id} is open, but you can't see it yet. ${reason} Then use browser_look with ${id}.`, { cause: error });
    }
  }

  async look(agent: AgentSession, id: string, request: ObserveRequest = {}): Promise<Observation> {
    const known = this.known(agent);
    this.checkOwner(agent, id);
    const result = await this.host.observe(known, ref(id), request);
    if (!result.ok) throw new Error(result.message);
    return result.observation;
  }

  async act(agent: AgentSession, id: string, state: string, actions: readonly Action[]): Promise<HostActResult> {
    const known = this.known(agent);
    this.checkOwner(agent, id);
    return this.host.act(known, ref(id), state, actions);
  }

  async close(agent: AgentSession, id: string): Promise<void> {
    this.known(agent);
    this.checkOwner(agent, id);
    await this.end(id);
  }

  /** The user closes it, or its agent is gone. */
  async end(id: string): Promise<void> {
    if (!this.owners.has(id)) return;
    this.streams.get(id)?.();
    this.streams.delete(id);
    this.shown.delete(id);
    await this.host.close(ref(id)).catch(() => undefined);
    await this.deps.driver.quit(id).catch(() => undefined);
    // Only now can the next agent get this number.
    this.owners.delete(id);
    this.deps.send({ kind: "closed", id });
  }

  /** A window shows a browser, or doesn't any more. Agents can only use one that is shown. */
  watch(window: number, id: string, shows: boolean): void {
    if (!this.owners.has(id)) return;
    const windows = this.shown.get(id) ?? new Set<number>();
    if (shows) windows.add(window);
    else windows.delete(window);
    this.shown.set(id, windows);
    if (windows.size > 0) this.stream(id);
    else {
      this.streams.get(id)?.();
      this.streams.delete(id);
    }
  }

  /** The window reloaded, crashed or closed. */
  forgetWindow(window: number): void {
    for (const [id, windows] of this.shown) if (windows.has(window)) this.watch(window, id, false);
  }

  /** Follows the hub: pause, resume and agents that left. */
  sync(state: AgentsState): void {
    if (state.paused !== this.paused) {
      this.paused = state.paused;
      if (state.paused) void this.host.pause();
      else this.host.resume();
    }
    for (const [id, agent] of this.agents) {
      if (!this.deps.hub.hasSession(id)) {
        this.agents.delete(id);
        this.pausedAgents.delete(id);
        void this.host.agentLeft(id);
        for (const [browser, owner] of this.owners) if (owner.agentId === id) void this.end(browser);
        continue;
      }
      const paused = state.connected.some((other) => other.nickname === agent.nickname && other.paused === true);
      if (paused === this.pausedAgents.has(id)) continue;
      if (paused) {
        this.pausedAgents.add(id);
        void this.host.pause(id);
      } else {
        this.pausedAgents.delete(id);
        this.host.resume(id);
      }
    }
  }

  stop(): void {
    this.deps.driver.killAll();
  }

  /** Also for looking: the page may show what its agent is signed in to. */
  private checkOwner(agent: AgentSession, id: string): void {
    if (this.owners.get(id)?.agentId !== agent.id) throw new Error(`${id} isn't a browser you opened. Open one with browser_open.`);
  }

  private known(agent: AgentSession): { readonly id: string; readonly name: string } {
    this.deps.hub.assertAgentCanAct(agent);
    this.agents.set(agent.id, agent);
    return { id: agent.id, name: agent.nickname };
  }

  private stream(id: string): void {
    this.streams.get(id)?.();
    this.streams.delete(id);
    if ((this.shown.get(id)?.size ?? 0) === 0) return;
    const stop = this.host.stream(ref(id), "picture", ({ data }) => this.deps.send({ kind: "picture", id, data }));
    if (stop !== undefined) this.streams.set(id, stop);
  }

  private async permission(agentId: string, capability: "view" | "control", site: string | undefined): Promise<boolean | "pending"> {
    const agent = this.agents.get(agentId);
    if (agent === undefined) return false;
    const answer = await this.deps.hub.askForBrowser(agent, capability, site);
    return answer === "pending" ? "pending" : answer === "allow";
  }

  /** Goes by the words on the button and around it. A key counts when it presses the button that has the focus. */
  private risk({ action, step }: StepContext): ReturnType<typeof riskyButton> {
    const presses = action.do === "click" || (action.do === "press" && (action.key === "Enter" || action.key === "Space"));
    if (!presses || step.element === undefined || FIELDS.has(step.element.role)) return undefined;
    return riskyButton(step.element.name, step.around ?? []);
  }

  private async confirm(context: StepContext): Promise<boolean | "pending"> {
    const { agent, step, target } = context;
    const session = this.agents.get(agent.id);
    const risk = this.risk(context);
    if (session === undefined || risk === undefined) return false;
    const high = step.at !== undefined && step.size !== undefined && step.at.y < step.size.height / 2;
    const answer = await this.deps.hub.askForBrowserClick(session, target.id, { ...risk, app: step.scope ?? "", high });
    return answer === "pending" ? "pending" : answer === "allow";
  }

  private draw({ agent, target, action, step }: StepContext): void {
    const session = this.agents.get(agent.id);
    if (session === undefined) return;
    const label = labelOf(action);
    this.deps.draw({
      serial: target.id,
      agentName: session.nickname,
      slot: session.slot,
      kind: action.do === "click" || action.do === "select" ? "tap" : action.do === "fill" ? "text" : action.do === "goto" ? "launch" : "key",
      points: step.at === undefined ? [] : [step.at],
      durationMs: 200,
      ...(label === undefined ? {} : { label }),
    });
  }

  private log(entry: ActionLogEntry): void {
    this.deps.appendLog(JSON.stringify(entry));
    if (entry.phase === "sending") {
      const agent = [...this.agents.values()].find((other) => other.nickname === entry.agent);
      if (agent !== undefined) this.sending.set(entry.id, { agent, id: entry.target, action: entry.action });
    }
    if (entry.phase !== "ended") return;
    const sent = this.sending.get(entry.id);
    this.sending.delete(entry.id);
    if (sent === undefined) return;
    const summary = entry.outcome === "done" ? sent.action : `${sent.action} (${entry.outcome})`;
    this.deps.hub.noteBrowser(sent.agent, sent.id, summary, entry.outcome === "done");
  }
}

function labelOf(action: Action): string | undefined {
  switch (action.do) {
    case "click":
      return undefined;
    case "goto":
      return shortAddress(action.address);
    case "fill":
      return "typing";
    case "select":
      return "choosing";
    default:
      return describeAction(action);
  }
}
