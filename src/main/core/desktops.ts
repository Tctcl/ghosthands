import type { AgentsState } from "../../shared/agents.js";
import { HOLD_MS } from "../../shared/control.js";
import type { AgentHub } from "../agents/hub.js";
import type { AgentSession } from "../agents/identity.js";
import { riskyButton, sendButton } from "../agents/risky.js";
import { appLabel } from "../drivers/desktop/apps.js";
import { FIELDS, type DesktopDriver } from "../drivers/desktop/driver.js";
import type { DesktopHelper, Place } from "../drivers/desktop/helper.js";
import type { Action, Observation, ObserveRequest } from "../drivers/contract.js";
import { DriverHost, type ActionLogEntry, type HostActResult, type StepContext } from "../drivers/host.js";

export interface DesktopsDeps {
  readonly driver: DesktopDriver;
  readonly helper: () => DesktopHelper;
  readonly hub: Pick<AgentHub, "assertAgentCanAct" | "hasSession" | "askForDesktop" | "askForDesktopClick" | "noteDesktop">;
  readonly appendLog: (line: string) => void;
  readonly drawMs?: number;
  readonly holdMs?: number;
  readonly now?: () => number;
}

const KIND = "desktop";
const COLORS = ["#7cf2c4", "#ffc65c", "#ff8fb8", "#7cc8ff"] as const;
/** There is one mouse and one keyboard, so another agent waits this long after the last one was done. */
const IDLE_MS = 60_000;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => void setTimeout(resolve, ms));

/** Lets agents use the apps on this computer: permissions, taking turns, the cursor and the log. */
export class Desktops {
  private readonly host: DriverHost;
  private readonly agents = new Map<string, AgentSession>();
  private readonly pausedAgents = new Set<string>();
  /** Apps an agent has seen, to give them back all at once. */
  private readonly used = new Set<string>();
  private readonly sending = new Map<string, { readonly agent: AgentSession; readonly app: string; readonly action: string }>();
  private turn: { readonly agentId: string; last: number } | undefined;
  private hold: NodeJS.Timeout | undefined;
  private listening: DesktopHelper | undefined;
  private paused = false;
  /** Where the cursor was drawn last. */
  private drawn: Place | undefined;

  constructor(private readonly deps: DesktopsDeps) {
    this.host = new DriverHost({
      drivers: [deps.driver],
      rules: {
        permission: async ({ agent, capability, scope }) => {
          const session = this.agents.get(agent.id);
          if (session === undefined) return false;
          const answer = await deps.hub.askForDesktop(session, capability, scope);
          return answer === "pending" ? "pending" : answer === "allow";
        },
        risk: (context) => (this.risk(context) === undefined ? undefined : "its button is on the list of things you are asked about"),
        confirm: async (context) => {
          const session = this.agents.get(context.agent.id);
          const risk = this.risk(context);
          if (session === undefined || risk === undefined) return false;
          const answer = await deps.hub.askForDesktopClick(session, context.step.scope ?? "", risk);
          return answer === "pending" || answer === "skipped" ? answer : answer === "allow";
        },
        // An action only runs in the window in front, so it is always on the screen.
        watched: () => true,
        draw: async (context) => {
          await this.draw(context);
          await sleep(deps.drawMs ?? 350);
        },
        log: (entry) => this.log(entry),
      },
    });
  }

  async apps(agent: AgentSession): Promise<readonly { readonly id: string; readonly name: string; readonly titles: readonly string[]; readonly front: boolean }[]> {
    this.known(agent);
    const answer = await this.deps.hub.askForDesktop(agent, "view", undefined);
    if (answer === "pending") throw new Error("The user hasn't answered the question in Ghosthands yet. Wait a moment, then try again.");
    if (answer !== "allow") throw new Error("The user did not allow you to use apps on this computer.");
    return (await this.deps.driver.apps()).map(({ id, exe, windows }) => ({
      id,
      name: appLabel(exe),
      titles: windows.map(({ title }) => title.slice(0, 120)),
      front: windows.some(({ front }) => front),
    }));
  }

  async look(agent: AgentSession, app: string, request: ObserveRequest = {}): Promise<Observation> {
    const known = this.known(agent);
    if (this.hold !== undefined && !this.used.has(app)) void this.host.takeOver({ kind: KIND, id: app });
    this.used.add(app);
    const result = await this.host.observe(known, { kind: KIND, id: app }, request);
    if (!result.ok) throw new Error(result.message);
    return result.observation;
  }

  async act(agent: AgentSession, app: string, state: string, actions: readonly Action[]): Promise<HostActResult> {
    const known = this.known(agent);
    const now = this.deps.now ?? Date.now;
    if (this.turn !== undefined && this.turn.agentId !== agent.id && now() - this.turn.last < IDLE_MS) {
      throw new Error("Another agent is using the mouse and keyboard. Try again in a minute.");
    }
    const turn = { agentId: agent.id, last: Infinity };
    this.turn = turn;
    try {
      return await this.host.act(known, { kind: KIND, id: app }, state, actions);
    } finally {
      turn.last = now();
      if (this.drawn !== undefined) void this.deps.helper().cursor(this.drawn, undefined, "", COLORS[0]).catch(() => undefined);
      this.drawn = undefined;
    }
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
        if (this.turn?.agentId === id) this.turn = undefined;
        void this.host.agentLeft(id);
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
    clearTimeout(this.hold);
    void this.host.closeAll();
    this.listening?.end();
  }

  /** The person used their mouse or keyboard, wherever that was: every agent lets go until a moment after. */
  private user(): void {
    if (this.hold === undefined) for (const id of this.used) void this.host.takeOver({ kind: KIND, id });
    clearTimeout(this.hold);
    this.hold = setTimeout(() => {
      this.hold = undefined;
      for (const id of this.used) this.host.handBack({ kind: KIND, id });
    }, this.deps.holdMs ?? HOLD_MS);
  }

  private known(agent: AgentSession): { readonly id: string; readonly name: string } {
    this.deps.hub.assertAgentCanAct(agent);
    this.agents.set(agent.id, agent);
    const helper = this.deps.helper();
    if (this.listening !== helper) {
      this.listening = helper;
      helper.onUser(() => this.user());
    }
    return { id: agent.id, name: agent.nickname };
  }

  private risk({ action, step }: StepContext): ReturnType<typeof riskyButton> {
    const enter = action.do === "press" && /(?:^|\+)Enter$/i.test(action.key);
    // Enter presses the dialog's own button. In many chats it sends, and so can a line break in a text. The button next to the field says so.
    if (enter && (step.element === undefined || FIELDS.has(step.element.role))) return (step.around ?? []).map((name) => riskyButton(name, [])).find((risk) => risk !== undefined);
    if (action.do === "fill" && /[\r\n]/.test(action.text)) return sendButton(step.around ?? []);
    if (step.element !== undefined && FIELDS.has(step.element.role)) return action.do === "click" || action.do === "fill" ? riskyButton(step.element.name, []) : undefined;
    const presses = action.do === "click" || enter || (action.do === "press" && /(?:^|\+)Space$/i.test(action.key));
    return presses && step.element !== undefined ? riskyButton(step.element.name, step.around ?? []) : undefined;
  }

  private async draw({ agent, action, step, target }: StepContext): Promise<void> {
    const session = this.agents.get(agent.id);
    if (session === undefined || step.at === undefined) return;
    const window = (await this.deps.driver.apps()).find(({ id }) => id === target.id)?.windows.find(({ minimized }) => !minimized);
    if (window === undefined) return;
    const label = action.do === "fill" ? `${session.nickname}: typing` : session.nickname;
    this.drawn = window;
    await this.deps.helper().cursor(window, step.at, label, COLORS[(session.slot - 1) % COLORS.length] ?? COLORS[0]).catch(() => undefined);
  }

  private log(entry: ActionLogEntry): void {
    this.deps.appendLog(JSON.stringify(entry));
    if (entry.phase === "sending") {
      const agent = [...this.agents.values()].find((other) => other.nickname === entry.agent);
      if (agent !== undefined) this.sending.set(entry.id, { agent, app: entry.target, action: entry.action });
    }
    if (entry.phase !== "ended") return;
    const sent = this.sending.get(entry.id);
    this.sending.delete(entry.id);
    if (sent !== undefined) this.deps.hub.noteDesktop(sent.agent, sent.app, entry.outcome === "done" ? sent.action : `${sent.action} (${entry.outcome})`, entry.outcome === "done");
  }
}

