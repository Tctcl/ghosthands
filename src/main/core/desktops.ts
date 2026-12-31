import type { AgentAction, AgentsState } from "../../shared/agents.js";
import { HOLD_MS } from "../../shared/control.js";
import { agentColor } from "../../shared/cursor-shape.js";
import type { AppsEvent, OpenApp } from "../../shared/desktops.js";
import type { AgentHub } from "../agents/hub.js";
import type { AgentSession } from "../agents/identity.js";
import { riskyButton, sendButton } from "../agents/risky.js";
import { appLabel } from "../drivers/desktop/apps.js";
import { FIELDS, type DesktopDriver } from "../drivers/desktop/driver.js";
import type { DesktopHelper, Place } from "../drivers/desktop/helper.js";
import type { Action, ActionKind, Observation, ObserveRequest, StepResult } from "../drivers/contract.js";
import { DriverHost, type ActionLogEntry, type HostActResult, type ObserveResult, type StepContext } from "../drivers/host.js";
import type { MacroStep } from "../../shared/macros.js";
import { MacroStepError, type MacroActor } from "../macros/device.js";
import type { MacroTrail } from "../macros/trail.js";
import { playScopedHelper, type ScopedHelperService, type ScopedHelperTarget } from "../mcp/browser-helper-tools.js";

export interface DesktopsDeps {
  readonly driver: DesktopDriver;
  readonly helper: () => DesktopHelper;
  readonly hub: Pick<AgentHub, "assertAgentCanAct" | "hasSession" | "askForDesktop" | "askForDesktopClick" | "noteDesktop">;
  readonly appendLog: (line: string) => void;
  /** Tells the window where the agent's cursor is over an app. */
  readonly draw?: ((action: AgentAction) => void) | undefined;
  /** Tells the window which apps agents use, and how they look. */
  readonly emit?: (event: AppsEvent) => void;
  readonly showMs?: number;
  readonly drawMs?: number;
  readonly holdMs?: number;
  readonly now?: () => number;
  /** How long a user's macro waits for an action that is already running. */
  readonly turnWaitMs?: number;
  readonly trail?: MacroTrail | undefined;
  readonly writtenHelpers?: (() => ScopedHelperService | undefined) | undefined;
}

interface MacroSession {
  readonly actor: MacroActor;
  readonly session: AgentSession;
}

const KIND = "desktop";
/** There is one mouse and one keyboard, so another agent waits this long after the last one was done. */
const IDLE_MS = 60_000;
/** How often an open panel gets a new picture, and an app that closed is noticed. */
const SHOW_MS = 400;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => void setTimeout(resolve, ms));
const isAborted = (signal: AbortSignal | undefined): boolean => signal?.aborted === true;

/** Lets agents use the apps on this computer: permissions, taking turns, the cursor and the log. */
export class Desktops {
  private readonly host: DriverHost;
  private readonly agents = new Map<string, AgentSession>();
  private readonly macroSessions = new Map<string, MacroSession>();
  private readonly pausedAgents = new Set<string>();
  /** Apps an agent has seen, to give them back all at once. */
  private readonly used = new Set<string>();
  private readonly sending = new Map<string, { readonly agent: AgentSession; readonly app: string; readonly action: string }>();
  private turn: { readonly agentId: string; last: number; readonly userMacro?: true } | undefined;
  private running: Promise<void> | undefined;
  private hold: NodeJS.Timeout | undefined;
  private listening: DesktopHelper | undefined;
  private paused = false;
  /** Where the cursor was drawn last. */
  private drawn: Place | undefined;
  /** The apps with a panel, and the windows of Ghosthands that show them. */
  private readonly panels = new Map<string, { app: OpenApp; readonly watchers: Set<number> }>();
  private showing: NodeJS.Timeout | undefined;
  private refreshing = false;
  private trail: MacroTrail | undefined;
  private writtenHelpers: (() => ScopedHelperService | undefined) | undefined;

  constructor(private readonly deps: DesktopsDeps) {
    this.trail = deps.trail;
    this.writtenHelpers = deps.writtenHelpers;
    this.host = new DriverHost({
      drivers: [deps.driver],
      rules: {
        permission: async ({ agent, target, capability, scope }) => {
          const macro = this.macroFor(agent.id, target.id);
          if (macro?.actor.kind === "user") return true;
          const session = this.agents.get(agent.id) ?? macro?.session;
          if (session === undefined) return false;
          const answer = await deps.hub.askForDesktop(session, capability, scope);
          return answer === "pending" ? "pending" : answer === "allow";
        },
        risk: (context) => (this.risk(context) === undefined ? undefined : "its button is on the list of things you are asked about"),
        confirm: async (context) => {
          const macro = this.macroFor(context.agent.id, context.target.id);
          if (macro?.actor.kind === "user" && macro.actor.riskAllowed) return true;
          const session = this.sessionOf(context.agent.id, context.target.id);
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
      onStepDone: (context, result) => this.stepDone(context, result),
    });
  }

  /** Connects the in-memory macro trail after the services exist. */
  setMacroTrail(trail: MacroTrail | undefined): void {
    this.trail = trail;
  }

  /** Lets macro helper steps use the same written helpers as desktop_do. */
  setWrittenHelpers(provider: (() => ScopedHelperService | undefined) | undefined): void {
    this.writtenHelpers = provider;
  }

  private macroKey(sessionId: string, app: string): string {
    return `${sessionId}\u0000${app}`;
  }

  private macroFor(sessionId: string, app: string): MacroSession | undefined {
    return this.macroSessions.get(this.macroKey(sessionId, app));
  }

  private sessionOf(id: string, app: string): AgentSession | undefined {
    return this.agents.get(id) ?? this.macroFor(id, app)?.session;
  }

  private stepDone(context: StepContext, result: StepResult): void {
    if (result.outcome !== "done" || this.trail === undefined) return;
    if (!this.agents.has(context.agent.id) || this.macroFor(context.agent.id, context.target.id) !== undefined) return;
    this.trail.recordHostAction({
      kind: KIND,
      device: context.target.id,
      ...(context.step.scope === undefined ? {} : { scope: context.step.scope }),
      source: "agent",
      agentId: context.agent.id,
      action: context.action,
      ...(context.step.element === undefined ? {} : { element: context.step.element }),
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
    await this.show(agent, app);
    return result.observation;
  }

  /** Looks at an app for a running macro. A user's macro may use every app shown in Ghosthands. */
  async macroObserve(actor: MacroActor, session: AgentSession, app: string, request: ObserveRequest = {}, signal?: AbortSignal): Promise<ObserveResult> {
    const known = this.registerMacro(actor, session, app);
    if (actor.kind === "user" && !this.panels.has(app)) {
      return { ok: false, outcome: "refused", reason: "permission", message: "This app isn't shown in Ghosthands. Ask the user to open it." };
    }
    if (this.hold !== undefined && !this.used.has(app)) void this.host.takeOver({ kind: KIND, id: app });
    this.used.add(app);
    const result = await this.host.observe(known, { kind: KIND, id: app }, request, signal);
    if (result.ok && actor.kind !== "user") await this.show(session, app);
    return result;
  }

  /** Runs actions in an app for a running macro through the same host as an agent's own steps. */
  async macroAct(actor: MacroActor, session: AgentSession, app: string, state: string, actions: readonly Action[], signal?: AbortSignal): Promise<HostActResult> {
    const known = this.registerMacro(actor, session, app);
    if (actor.kind === "user" && !this.panels.has(app)) {
      const message = "This app isn't shown in Ghosthands. Ask the user to open it.";
      return { steps: [{ outcome: "refused", message }], notRun: Math.max(0, actions.length - 1), stopped: { reason: "permission", message } };
    }
    const now = this.deps.now ?? Date.now;
    this.used.add(app);
    const userMacro = actor.kind === "user";
    const token = userMacro ? this.userMacroTurn(session.id) : session.id;
    if (userMacro) {
      await this.waitForRunning();
      // The user may have taken the mouse while the macro waited.
      this.macroCheck(actor, session, app);
      await this.host.takeOver({ kind: KIND, id: app }, session.id);
      this.turn = { agentId: token, last: Infinity, userMacro: true };
    } else {
      if (this.turn !== undefined && this.turn.agentId !== token && now() - this.turn.last < IDLE_MS) {
        if (this.turn.userMacro === true) throw new Error("The user's macro is using the mouse and keyboard. Try again in a moment.");
        throw new Error("Another agent is using the mouse and keyboard. Try again in a minute.");
      }
      this.turn = { agentId: token, last: Infinity };
    }
    const turn = this.turn;
    const work = this.host.act(known, { kind: KIND, id: app }, state, actions, signal);
    this.running = work.then(
      () => undefined,
      () => undefined,
    );
    const running = this.running;
    try {
      return await work;
    } finally {
      turn.last = now();
      if (this.running === running) this.running = undefined;
      if (this.drawn !== undefined) void this.deps.helper().cursor(this.drawn, undefined, "", agentColor(1)).catch(() => undefined);
      this.drawn = undefined;
    }
  }

  private userMacroTurn(sessionId: string): string {
    return `user-macro:${sessionId}`;
  }

  private async waitForRunning(): Promise<void> {
    const work = this.running;
    if (work === undefined) return;
    const waitMs = this.deps.turnWaitMs ?? 5_000;
    let timer: NodeJS.Timeout | undefined;
    const done = await Promise.race([
      work.then(() => true, () => true),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), waitMs);
      }),
    ]);
    if (timer !== undefined) clearTimeout(timer);
    if (!done) {
      throw new MacroStepError("Another action is still using the mouse and keyboard. Wait a moment, then try again.", false, false);
    }
  }

  /** The program of a macro's app, without reading its window. */
  async macroScope(actor: MacroActor, session: AgentSession, app: string, signal?: AbortSignal): Promise<string | undefined> {
    const known = this.registerMacro(actor, session, app);
    if (actor.kind === "user" && !this.panels.has(app)) throw new Error("This app isn't shown in Ghosthands. Ask the user to open it.");
    const result = await this.host.scope(known, { kind: KIND, id: app }, signal);
    if (!result.ok) throw new Error(result.message);
    return result.scope;
  }

  /** Throws a MacroStepError with stops when the macro may not go on right now. */
  macroCheck(actor: MacroActor, session: AgentSession, app: string): void {
    this.macroSessions.set(this.macroKey(session.id, app), { actor, session });
    if (actor.kind === "user" && !this.panels.has(app)) {
      throw new MacroStepError("This app isn't open in Ghosthands any more. Ask the user to open it.", false, false);
    }
    if (this.paused || this.pausedAgents.has(session.id)) {
      throw new MacroStepError("The user paused agents in Ghosthands. Wait until they resume.", false, true);
    }
    if (this.hold !== undefined) {
      throw new MacroStepError("The user is using this computer themselves. Wait until they hand it back.", false, true);
    }
  }

  /** Ends a macro's hold on the mouse and keyboard turn. */
  macroRelease(actor: MacroActor, session: AgentSession, app: string): void {
    this.macroSessions.delete(this.macroKey(session.id, app));
    // While the user has the mouse, every app stays theirs.
    if (actor.kind === "user" && this.hold === undefined) this.host.handBack({ kind: KIND, id: app });
    const token = actor.kind === "user" ? this.userMacroTurn(session.id) : session.id;
    if (this.turn?.agentId === token) this.turn = undefined;
  }

  /** Brings an open program to the front for a macro. It never starts anything new. */
  async macroActivate(actor: MacroActor, session: AgentSession, what: string, signal?: AbortSignal): Promise<{ readonly id: string; readonly name: string }> {
    if (isAborted(signal)) throw new MacroStepError("The macro stopped before this step ran.", false, true);
    const wanted = what.trim().toLowerCase();
    const panel = [...this.panels.values()].find(({ app }) => app.id === what || app.name.toLowerCase() === wanted || app.title.toLowerCase() === wanted);
    if (panel === undefined) {
      throw new MacroStepError("That program isn't open in Ghosthands. Open it yourself, then try again.", false, false);
    }
    if (actor.kind !== "user") {
      const scope = await this.macroScope(actor, session, panel.app.id, signal).catch(() => undefined);
      const answer = await this.deps.hub.askForDesktop(session, "control", scope);
      if (answer === "pending") throw new MacroStepError("The user hasn't answered the question in Ghosthands yet. Wait a moment, then try again.", false, true);
      if (answer !== "allow") throw new MacroStepError("The user did not allow this program to be used.", false, false);
    }
    const helper = this.deps.helper();
    if (!helper.open) throw new MacroStepError("Ghosthands can't bring this program to the front because the desktop helper isn't running.", false, false);
    const found = (await this.deps.driver.apps().catch(() => [])).find(({ id }) => id === panel.app.id);
    const window = found?.windows.find(({ front }) => front) ?? found?.windows.find(({ minimized }) => !minimized) ?? found?.windows[0];
    if (window === undefined) throw new MacroStepError("This program isn't open any more. Open it yourself, then try again.", false, false);
    if (isAborted(signal)) throw new MacroStepError("The macro stopped before this step ran.", false, true);
    try {
      await helper.front(window);
    } catch {
      throw new MacroStepError("Ghosthands couldn't bring this program to the front. Bring it to the front yourself, then try again.", false, false);
    }
    this.used.add(panel.app.id);
    return { id: panel.app.id, name: panel.app.name };
  }

  /** Runs one helper step of a macro through the same code as desktop_do. */
  async macroHelper(actor: MacroActor, session: AgentSession, app: string, step: Extract<MacroStep, { kind: "helper" }>, signal?: AbortSignal): Promise<void> {
    const target: ScopedHelperTarget = {
      prefix: "desktop",
      kind: "desktop",
      look: async (targetId, request) => {
        const seen = await this.macroObserve(actor, session, targetId, request ?? {}, signal);
        if (!seen.ok) throw new Error(seen.message);
        return seen.observation;
      },
      scope: (targetId) => this.macroScope(actor, session, targetId, signal),
      act: (targetId, stateId, actions) => this.macroAct(actor, session, targetId, stateId, actions, signal),
      check: (targetId) => this.macroCheck(actor, session, targetId),
      actions: () => this.helperActions(),
      noun: "app",
    };
    const { played } = await playScopedHelper(
      this.writtenHelpers?.(),
      session,
      target,
      app,
      [{ do: step.do, ...(step.when === undefined ? {} : { when: step.when }) }],
      step.timeoutMs ?? 20_000,
    );
    const failed = played.moves.find((move) => !move.ok);
    if (failed !== undefined) throw new Error(failed.problem ?? `The helper couldn't do ${step.do}.`);
  }

  private registerMacro(actor: MacroActor, session: AgentSession, app: string): { readonly id: string; readonly name: string } {
    this.deps.hub.assertAgentCanAct(session);
    this.macroSessions.set(this.macroKey(session.id, app), { actor, session });
    return { id: session.id, name: session.nickname };
  }

  /** The apps agents use, for the panels. */
  list(): readonly OpenApp[] {
    return [...this.panels.values()].map(({ app }) => app);
  }

  /** A window of Ghosthands shows an app's panel, or doesn't any more. Pictures are only taken while one does. */
  watch(window: number, id: string, shows: boolean): void {
    const watchers = this.panels.get(id)?.watchers;
    if (shows) watchers?.add(window);
    else watchers?.delete(window);
    if (shows) void this.refresh();
  }

  /** The window reloaded, crashed or closed. */
  forgetWindow(window: number): void {
    for (const { watchers } of this.panels.values()) watchers.delete(window);
  }

  /** The user closed the panel: the agent stops there. The app itself stays open. */
  async end(id: string): Promise<void> {
    if (!this.panels.has(id)) return;
    this.hide(id);
    await this.host.close({ kind: KIND, id });
  }

  /** Only called once the agent may see the app. */
  private async show(agent: AgentSession, id: string): Promise<void> {
    const found = (await this.deps.driver.apps().catch(() => [])).find((other) => other.id === id);
    if (found === undefined) return;
    const front = found.windows.find((window) => window.front) ?? found.windows[0];
    const app: OpenApp = { id, name: appLabel(found.exe), title: (front?.title ?? "").slice(0, 120), agentName: agent.nickname, slot: agent.slot };
    const panel = this.panels.get(id);
    if (panel === undefined) {
      this.panels.set(id, { app, watchers: new Set() });
      this.deps.emit?.({ kind: "open", app });
      this.showing ??= setInterval(() => void this.refresh(), this.deps.showMs ?? SHOW_MS);
      return;
    }
    if (panel.app.agentName === app.agentName && panel.app.title === app.title) return;
    panel.app = app;
    this.deps.emit?.({ kind: "changed", app });
  }

  private hide(id: string): void {
    if (!this.panels.delete(id)) return;
    this.deps.emit?.({ kind: "closed", id });
    if (this.panels.size > 0) return;
    clearInterval(this.showing);
    this.showing = undefined;
  }

  private async refresh(): Promise<void> {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      const apps = await this.deps.driver.apps();
      for (const [id, panel] of this.panels) {
        const windows = apps.find((other) => other.id === id)?.windows;
        const window = windows?.find(({ front }) => front) ?? windows?.find(({ minimized }) => !minimized) ?? windows?.[0];
        if (window === undefined) {
          this.hide(id);
          continue;
        }
        const title = window.title.slice(0, 120);
        if (title !== panel.app.title) {
          panel.app = { ...panel.app, title };
          this.deps.emit?.({ kind: "changed", app: panel.app });
        }
        if (panel.watchers.size === 0 || window.minimized) continue;
        const data = await this.deps.helper().picture(window).catch(() => undefined);
        // It can be closed, or hidden, while the picture was taken.
        if (data !== undefined && this.panels.get(id)?.watchers.size) this.deps.emit?.({ kind: "picture", id, data });
      }
    } catch {
      // The helper stopped or is busy. The next round tries again.
    } finally {
      this.refreshing = false;
    }
  }

  async act(agent: AgentSession, app: string, state: string, actions: readonly Action[]): Promise<HostActResult> {
    const known = this.known(agent);
    const now = this.deps.now ?? Date.now;
    if (this.turn !== undefined && this.turn.agentId !== agent.id && now() - this.turn.last < IDLE_MS) {
      if (this.turn.userMacro === true) throw new Error("The user's macro is using the mouse and keyboard. Try again in a moment.");
      throw new Error("Another agent is using the mouse and keyboard. Try again in a minute.");
    }
    const turn = { agentId: agent.id, last: Infinity };
    this.turn = turn;
    const work = this.host.act(known, { kind: KIND, id: app }, state, actions);
    this.running = work.then(
      () => undefined,
      () => undefined,
    );
    const running = this.running;
    try {
      return await work;
    } finally {
      turn.last = now();
      if (this.running === running) this.running = undefined;
      if (this.drawn !== undefined) void this.deps.helper().cursor(this.drawn, undefined, "", agentColor(1)).catch(() => undefined);
      this.drawn = undefined;
    }
  }

  /** The program of this app, without reading its window. Same permission checks as looking. */
  async helperScope(agent: AgentSession, app: string): Promise<string | undefined> {
    const known = this.known(agent);
    const result = await this.host.scope(known, { kind: KIND, id: app });
    if (!result.ok) throw new Error(result.message);
    return result.scope;
  }

  /** Throws when a helper may not go on with this app right now: paused, or the user is using the computer. */
  helperCheck(agent: AgentSession, app: string): void {
    this.known(agent);
    if (!this.panels.has(app)) throw new Error("This app isn't open in Ghosthands any more. Ask the user to open it.");
    if (this.paused || this.pausedAgents.has(agent.id)) throw new Error("The user paused agents in Ghosthands. Wait until they resume.");
    if (this.hold !== undefined) throw new Error("The user is using this computer themselves. Wait until they hand it back.");
  }

  /** The actions the desktop driver can do, so a helper step outside them is refused before it is sent. */
  helperActions(): readonly ActionKind[] {
    return this.deps.driver.capabilities.actions;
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
        for (const app of this.list()) if (app.agentName === agent.nickname) this.hide(app.id);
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
    for (const [key, macro] of this.macroSessions) {
      if (macro.actor.kind === "agent" && !this.deps.hub.hasSession(macro.session.id)) {
        this.macroSessions.delete(key);
        if (this.turn?.agentId === macro.session.id) this.turn = undefined;
        void this.host.agentLeft(macro.session.id);
        for (const app of this.list()) if (app.agentName === macro.session.nickname) this.hide(app.id);
      }
    }
  }

  stop(): void {
    clearTimeout(this.hold);
    clearInterval(this.showing);
    this.panels.clear();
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
    const session = this.sessionOf(agent.id, target.id);
    if (session === undefined) return;
    const label = action.do === "fill" ? "typing" : action.do === "scroll" ? "scrolling" : undefined;
    this.deps.draw?.({
      serial: target.id,
      agentName: session.nickname,
      slot: session.slot,
      kind: action.do === "click" ? "tap" : action.do === "fill" ? "text" : "key",
      points: step.at === undefined ? [] : [step.at],
      durationMs: this.deps.drawMs ?? 350,
      ...(label === undefined ? {} : { label }),
    });
    if (step.at === undefined) return;
    const window = (await this.deps.driver.apps()).find(({ id }) => id === target.id)?.windows.find(({ minimized }) => !minimized);
    if (window === undefined) return;
    const helperLabel = action.do === "fill" ? `${session.nickname}: typing` : session.nickname;
    this.drawn = window;
    await this.deps
      .helper()
      .cursor(window, step.at, helperLabel, agentColor(session.slot), session.look)
      .catch(() => undefined);
  }

  private log(entry: ActionLogEntry): void {
    this.deps.appendLog(JSON.stringify(entry));
    if (entry.phase === "sending") {
      const normal = [...this.agents.values()].find((other) => other.nickname === entry.agent);
      const macro = [...this.macroSessions.entries()]
        .filter(([key]) => key.endsWith(`\u0000${entry.target}`))
        .map(([, value]) => value.session)
        .find((other) => other.nickname === entry.agent);
      const agent = normal ?? macro;
      if (agent !== undefined) this.sending.set(entry.id, { agent, app: entry.target, action: entry.action });
    }
    if (entry.phase !== "ended") return;
    const sent = this.sending.get(entry.id);
    this.sending.delete(entry.id);
    if (sent !== undefined) {
      const name = this.panels.get(sent.app)?.app.name ?? sent.app;
      this.deps.hub.noteDesktop(sent.agent, sent.app, entry.outcome === "done" ? sent.action : `${sent.action} (${entry.outcome})`, entry.outcome === "done", name);
    }
  }
}

