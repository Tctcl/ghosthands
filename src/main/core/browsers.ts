import type { AgentAction, AgentsState } from "../../shared/agents.js";
import { isOwnBrowser, sessionNameSchema, type BrowserInput, type BrowsersEvent, type BrowserTab, type DialogQuestion, type OpenBrowser, type PageDialog, type SavedSession } from "../../shared/browsers.js";
import { browserLabel, shortSiteName } from "../../shared/browser-label.js";
import type { ReadRequest, ReadResult } from "../../shared/extract/types.js";
import { HOLD_MS } from "../../shared/control.js";
import type { RiskyKind } from "../../shared/levels.js";
import type { AgentHub } from "../agents/hub.js";
import type { AgentSession } from "../agents/identity.js";
import { riskyButton, sendButton } from "../agents/risky.js";
import type { Action, ActionKind, Observation, ObserveRequest, StopStream, Target } from "../drivers/contract.js";
import type { BrowserStart } from "../drivers/browser/launch.js";
import type { BrowserDriver } from "../drivers/browser/driver.js";
import type { SavedSessions } from "../drivers/browser/saved.js";
import { shortAddress } from "../drivers/browser/address.js";
import { uploadPaths } from "../drivers/browser/uploads.js";
import { FIELDS } from "../drivers/browser/snapshot.js";
import { describeAction, DriverHost, type ActionLogEntry, type HostActResult, type ObserveResult, type StepContext, type TargetRef } from "../drivers/host.js";
import type { StepResult } from "../drivers/contract.js";
import type { MacroStep } from "../../shared/macros.js";
import { MacroStepError, type MacroActor } from "../macros/device.js";
import type { MacroTrail, TrailDevice } from "../macros/trail.js";
import { playScopedHelper, type ScopedHelperService, type ScopedHelperTarget } from "../mcp/browser-helper-tools.js";

export interface BrowsersDeps {
  readonly driver: BrowserDriver;
  readonly saved: Pick<SavedSessions, "list" | "remove">;
  readonly hub: Pick<AgentHub, "assertAgentCanAct" | "hasSession" | "askForBrowser" | "askForBrowserClick" | "askForBrowserDialog" | "askForBrowserUpload" | "noteBrowser">;
  /** What Ghosthands stores. Never sent to a website. */
  readonly dataDir: string;
  readonly send: (event: BrowsersEvent) => void;
  readonly draw: (action: AgentAction) => void;
  readonly appendLog: (line: string) => void;
  /** The computer's clipboard, only for the user's own Ctrl+C and Ctrl+V. */
  readonly clipboard: { read(): Promise<string>; write(text: string): Promise<void> };
  /** How long a cursor needs to be seen before the action runs. */
  readonly drawMs?: number;
  /** How long the window may take to show a new browser. */
  readonly showMs?: number;
  /** True while the live window comes up for every step and follows the browser it was done in. */
  readonly followed?: (() => boolean) | undefined;
  /** How long the agent waits after the user's last input. */
  readonly holdMs?: number;
  readonly trail?: MacroTrail | undefined;
  readonly writtenHelpers?: (() => ScopedHelperService | undefined) | undefined;
}

/** The user uses a browser themselves. */
interface Yours {
  readonly kept: boolean;
  /** A mouse button is down. */
  readonly pressed: boolean;
  /** Settles when the agent has stopped. */
  readonly ready: Promise<void>;
  readonly timer: NodeJS.Timeout | undefined;
  readonly macro?: true;
}

interface MacroSession {
  readonly actor: MacroActor;
  readonly session: AgentSession;
}

interface BrowserFieldInfo {
  readonly role: string;
  readonly name: string;
  readonly secret?: true;
}

interface FocusProbe {
  readonly known: boolean;
  readonly info?: BrowserFieldInfo;
}

interface MacroHold {
  readonly previous: "none" | "kept" | "now";
  readonly sessionId: string;
}

/** What an agent did last, to tell what a dialog is about. */
interface LastPress {
  readonly risk?: RiskyKind;
  readonly name: string;
  readonly around: readonly string[];
}

const KIND = "browser";
const RISKS: Readonly<Record<RiskyKind, string>> = {
  buy: "it spends money",
  delete_account: "it deletes an account",
  erase: "it erases data",
  delete_many: "it deletes many things at once",
  security: "it changes a password or security setting",
  post: "it posts something",
  message: "it sends a message",
};

const MAX_PASTE = 100_000;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => void setTimeout(resolve, ms));
const ref = (id: string): TargetRef => ({ kind: KIND, id });

/** Lets agents use browsers that Ghosthands starts: permissions, the panel in the window, the cursor and the log. */
export class Browsers {
  private readonly host: DriverHost;
  private readonly agents = new Map<string, AgentSession>();
  private readonly macroSessions = new Map<string, MacroSession>();
  /** Each browser belongs to the agent that opened it. Another one never gets it with what is signed in there. */
  private readonly owners = new Map<string, { readonly agentId: string; readonly browser: OpenBrowser; readonly macroUser?: true }>();
  /** The saved session of each browser that has one, from before it starts until it is closed. */
  private readonly sessions = new Map<string, string>();
  /** Saved sessions that are open, opening or being deleted. Two browsers can't share a profile. */
  private readonly busySessions = new Set<string>();
  private readonly ending = new Set<string>();
  /** Browsers that didn't open completely and aren't gone yet. */
  private readonly leaving = new Set<string>();
  /** The windows that show a browser right now. */
  private readonly shown = new Map<string, Set<number>>();
  private readonly streams = new Map<string, StopStream>();
  private readonly pausedAgents = new Set<string>();
  private readonly sending = new Map<string, { readonly agent: AgentSession; readonly id: string; readonly action: string; readonly site?: string }>();
  /** The website each action that is about to be sent belongs to. */
  private readonly sendingSites = new Map<string, string | undefined>();
  private readonly yours = new Map<string, Yours>();
  /** The user's input runs in order, also when a paste takes a moment. */
  private readonly queues = new Map<string, Promise<void>>();
  private readonly lastPress = new Map<string, LastPress>();
  private readonly macroHolds = new Map<string, MacroHold>();
  private readonly interruptedMacros = new Set<string>();
  /** The page an agent's step was done on. After the step it can be another one. */
  private readonly placeBefore = new Map<string, string>();
  private readonly typingRuns = new Map<string, FocusProbe>();
  private trail: MacroTrail | undefined;
  private writtenHelpers: (() => ScopedHelperService | undefined) | undefined;
  private paused = false;

  constructor(private readonly deps: BrowsersDeps) {
    this.trail = deps.trail;
    this.writtenHelpers = deps.writtenHelpers;
    deps.driver.onTabs((id, tabs) => {
      const front = tabs.find((tab) => tab.front) ?? tabs[0];
      const site = front === undefined || front.site === "empty page" ? undefined : front.site;
      this.update(id, { tabs: tabs.length > 1 ? tabs : undefined, site });
    });
    this.host = new DriverHost({
      drivers: [deps.driver],
      onSession: ({ id }) => this.stream(id),
      onDialog: ({ id }, event) => this.update(id, { dialog: event.phase === "opened" ? event.dialog : undefined }),
      rules: {
        permission: ({ agent, target, capability, scope }) => this.permission(agent.id, target.id, capability, scope),
        risk: (context) => {
          if (context.action.do === "upload") return "it sends files from this computer to the website";
          const question = this.dialogQuestion(context);
          if (question !== undefined) return question.risk === undefined ? "it enters text in a dialog" : RISKS[question.risk];
          const risk = this.risk(context);
          return risk === undefined ? undefined : RISKS[risk.kind];
        },
        confirm: (context) => this.confirm(context),
        watched: (_agent, target) => this.isShown(target.id),
        draw: async (context) => {
          this.remember(context);
          this.draw(context);
          await sleep(deps.drawMs ?? 200);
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

  /** Lets macro helper steps use the same written helpers as browser_do. */
  setWrittenHelpers(provider: (() => ScopedHelperService | undefined) | undefined): void {
    this.writtenHelpers = provider;
  }

  /** In a panel here, in the live window, or in the user's own browser. */
  private isShown(id: string): boolean {
    return this.deps.driver.own(id)?.visible() ?? ((this.shown.get(id)?.size ?? 0) > 0 || this.deps.followed?.() === true);
  }

  list(): OpenBrowser[] {
    return [...this.owners.values()].map(({ browser }) => browser);
  }

  savedSessions(): SavedSession[] {
    return this.deps.saved.list().map((name) => {
      const id = [...this.sessions].find(([, session]) => session === name)?.[0];
      const usedBy = id === undefined ? undefined : this.owners.get(id)?.browser.agentName;
      return { name, ...(usedBy === undefined ? {} : { usedBy }) };
    });
  }

  /** Deletes a saved session with everything that is signed in there. Only the user does this. */
  async forgetSession(name: string): Promise<void> {
    this.reserve(name);
    try {
      await this.deps.saved.remove(name);
    } finally {
      this.busySessions.delete(name);
    }
  }

  /**
   * Opens an empty browser, a saved session, which is created when there is none with this name, or a tab in the user's
   * own browser. `handed` takes a tab the user handed over, if there is one.
   */
  async open(agent: AgentSession, session?: string, handed = true): Promise<{ readonly id: string; readonly observation: Observation }> {
    const known = this.known(agent);
    const own = session !== undefined && isOwnBrowser(session) ? session : undefined;
    const saved = own === undefined ? session : undefined;
    if (saved !== undefined) this.reserve(saved);
    const { id, name } = await this.start(known, session, own !== undefined ? { own, handed } : saved !== undefined ? { saved } : undefined);
    const browser: OpenBrowser = { id, name, agentName: agent.nickname, slot: agent.slot, ...(own === undefined ? {} : { own }), ...(saved === undefined ? {} : { session: saved }) };
    this.owners.set(id, { agentId: agent.id, browser });
    this.deps.send({ kind: "open", browser });
    const view = this.deps.driver.own(id);
    if (view !== undefined) {
      view.onUser(() => this.hold(id, {}));
      this.deps.driver.onGone(id, () => void this.end(id));
      await view.show().catch(() => undefined);
    }
    const until = Date.now() + (this.deps.showMs ?? 5_000);
    while (!this.isShown(id) && Date.now() < until) await sleep(50);
    try {
      return { id, observation: await this.look(agent, id) };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`${id} is open, but you can't see it yet. ${reason} Then use browser_look with ${id}.`, { cause: error });
    }
  }

  private reserve(session: string): void {
    if (this.busySessions.has(session)) throw new Error(`The saved session ${session} is in use. Use another one, or wait until it is closed.`);
    this.busySessions.add(session);
  }

  private async start(agent: { readonly id: string; readonly name: string }, session: string | undefined, how: BrowserStart | undefined, onChosen?: (target: Target) => void): Promise<Target> {
    let picked: string | undefined;
    // Also not one of its own: the user may have used it since, which ends the lease but not the browser.
    const usable = ({ id }: Target): boolean => !this.leaving.has(id) && !this.owners.has(id);
    const result = await this.host.pool(agent, KIND, usable, (target) => {
      const { id } = target;
      onChosen?.(target);
      this.deps.driver.choose(id, how);
      picked = id;
      if (session !== undefined) this.sessions.set(id, session);
    });
    if (result.ok) return result.target;
    // It may be running already, with someone signed in. The next agent must not get it.
    if (picked !== undefined) {
      this.leaving.add(picked);
      await this.shut(picked);
      this.leaving.delete(picked);
    } else if (how !== undefined && "saved" in how) this.busySessions.delete(how.saved);
    throw new Error(result.message);
  }

  /** Ends the browser, then frees its saved session. */
  private async shut(id: string): Promise<void> {
    await this.host.close(ref(id)).catch(() => undefined);
    await this.deps.driver.quit(id).catch(() => undefined);
    const session = this.sessions.get(id);
    this.sessions.delete(id);
    if (session !== undefined) this.busySessions.delete(session);
  }

  async look(agent: AgentSession, id: string, request: ObserveRequest = {}): Promise<Observation> {
    const known = this.known(agent);
    this.checkOwner(agent, id);
    const result = await this.host.observe(known, ref(id), request);
    if (!result.ok) throw new Error(result.message);
    return result.observation;
  }

  /** The website this browser is on now, without reading the page. Same permission checks as looking. */
  async helperScope(agent: AgentSession, id: string): Promise<string | undefined> {
    const known = this.known(agent);
    this.checkOwner(agent, id);
    const result = await this.host.scope(known, ref(id));
    if (!result.ok) throw new Error(result.message);
    return result.scope;
  }

  /** Throws when a helper may not go on with this browser right now: paused, or the user has it. */
  helperCheck(agent: AgentSession, id: string): void {
    this.known(agent);
    this.checkOwner(agent, id);
    if (this.paused || this.pausedAgents.has(agent.id)) throw new Error("The user paused agents in Ghosthands. Wait until they resume.");
    if (this.yours.has(id)) throw new Error("The user is using this browser themselves. Wait until they hand it back.");
  }

  /** The actions a browser driver can do, so a helper step outside them is refused before it is sent. */
  helperActions(): readonly ActionKind[] {
    return this.deps.driver.capabilities.actions;
  }

  async read(agent: AgentSession, id: string, request: ReadRequest = {}): Promise<ReadResult> {
    const known = this.known(agent);
    this.checkOwner(agent, id);
    const result = await this.host.read(known, ref(id), request);
    if (!result.ok) throw new Error(result.message);
    return {
      pages: result.pages,
      ...(result.stopped === undefined ? {} : { stopped: result.stopped.message }),
    };
  }

  /** Opening an address doesn't depend on the page before it, so a call that starts with that needs no state. */
  async act(agent: AgentSession, id: string, given: string | undefined, actions: readonly Action[]): Promise<HostActResult> {
    const known = this.known(agent);
    this.checkOwner(agent, id);
    const opens = actions[0]?.do === "goto";
    if (given === undefined && !opens) throw new Error("Give the state from your last look. Only a call that starts with goto can leave it out.");
    const state = given === undefined || (opens && !this.host.knows(known, ref(id), given)) ? (await this.look(agent, id)).stateId : given;
    // The user is asked about the real files, and the driver sends the same ones.
    const checked = actions.map((action) => (action.do === "upload" ? { ...action, files: uploadPaths(action.files, this.deps.dataDir) } : action));
    return this.host.act(known, ref(id), state, checked);
  }

  async close(agent: AgentSession, id: string): Promise<void> {
    this.known(agent);
    this.checkOwner(agent, id);
    if (this.yours.has(id)) throw new Error("The user is using this browser themselves. Wait until they hand it back.");
    await this.end(id);
  }

  /** Opens a new browser or a saved session for a running macro. */
  async macroOpen(actor: MacroActor, session: AgentSession, sessionName: string | undefined): Promise<{ readonly id: string; readonly name: string }> {
    this.deps.hub.assertAgentCanAct(session);
    const known = { id: session.id, name: session.nickname };
    const saved = sessionName === undefined ? undefined : sessionNameSchema.parse(sessionName);
    if (saved !== undefined) this.reserve(saved);
    const { id, name } = await this.start(known, saved, saved === undefined ? undefined : { saved }, (target) => {
      this.macroSessions.set(this.macroKey(session.id, target.id), { actor, session });
    });
    this.macroSessions.set(this.macroKey(session.id, id), { actor, session });
    const browser: OpenBrowser = {
      id,
      name,
      agentName: session.nickname,
      slot: session.slot,
      ...(saved === undefined ? {} : { session: saved }),
    };
    this.owners.set(id, { agentId: session.id, browser, ...(actor.kind === "user" ? { macroUser: true as const } : {}) });
    this.deps.send({ kind: "open", browser });
    const until = Date.now() + (this.deps.showMs ?? 5_000);
    while (!this.isShown(id) && Date.now() < until) await sleep(50);
    return { id, name };
  }

  /** Looks at a browser for a running macro. */
  async macroObserve(actor: MacroActor, session: AgentSession, id: string, request: ObserveRequest = {}, signal?: AbortSignal): Promise<ObserveResult> {
    const known = this.registerMacro(actor, session, id);
    if (this.ownerForMacro(actor, session, id) === undefined) {
      return { ok: false, outcome: "refused", reason: "permission", message: `${id} isn't a browser this macro may use.` };
    }
    if (actor.kind === "user") await this.macroHold(actor, session, id);
    return this.host.observe(known, ref(id), request, signal);
  }

  /** Runs actions for a running macro through the same host as an agent's own steps. */
  async macroAct(actor: MacroActor, session: AgentSession, id: string, state: string, actions: readonly Action[], signal?: AbortSignal): Promise<HostActResult> {
    const known = this.registerMacro(actor, session, id);
    if (this.ownerForMacro(actor, session, id) === undefined) {
      return { steps: [{ outcome: "refused", message: `${id} isn't a browser this macro may use.` }], notRun: Math.max(0, actions.length - 1), stopped: { reason: "permission", message: `${id} isn't a browser this macro may use.` } };
    }
    if (actor.kind === "user") await this.macroHold(actor, session, id);
    const checked = actions.map((action) => (action.do === "upload" ? { ...action, files: uploadPaths(action.files, this.deps.dataDir) } : action));
    return this.host.act(known, ref(id), state, checked, signal);
  }

  /** The website a macro's browser is on, without reading the page. */
  async macroScope(actor: MacroActor, session: AgentSession, id: string, signal?: AbortSignal): Promise<string | undefined> {
    const known = this.registerMacro(actor, session, id);
    if (this.ownerForMacro(actor, session, id) === undefined) throw new Error(`${id} isn't a browser this macro may use.`);
    const result = await this.host.scope(known, ref(id), signal);
    if (!result.ok) throw new Error(result.message);
    return result.scope;
  }

  /** Throws a MacroStepError with stops when the macro may not go on right now. */
  macroCheck(actor: MacroActor, session: AgentSession, id: string): void {
    if (this.ownerForMacro(actor, session, id) === undefined) {
      throw new MacroStepError("This browser isn't open any more. Start the macro again with an open browser.", false, false);
    }
    if (this.paused || this.pausedAgents.has(session.id)) {
      throw new MacroStepError("The user paused agents in Ghosthands. Wait until they resume.", false, true);
    }
    if (this.interruptedMacros.has(this.macroKey(session.id, id)) || (this.yours.has(id) && !this.macroHolds.has(id))) {
      throw new MacroStepError("The user is using this browser themselves. Wait until they hand it back.", false, true);
    }
  }

  /** While a user's macro uses an agent's browser, its agent waits as if the user had taken over. */
  async macroHold(actor: MacroActor, session: AgentSession, id: string): Promise<void> {
    if (actor.kind !== "user" || this.macroHolds.has(id) || this.interruptedMacros.has(this.macroKey(session.id, id))) return;
    const owner = this.owners.get(id);
    if (owner === undefined || owner.macroUser === true || owner.agentId === session.id) return;
    const before = this.yours.get(id);
    const previous = before === undefined ? "none" : before.kept ? "kept" : "now";
    clearTimeout(before?.timer);
    this.macroHolds.set(id, { previous, sessionId: session.id });
    const ready = this.host.takeOver(ref(id), session.id);
    this.yours.set(id, {
      kept: before?.kept ?? false,
      pressed: before?.pressed ?? false,
      ready,
      timer: undefined,
      macro: true,
    });
    this.update(id, { yours: before?.kept === true ? "kept" : "now" });
    await ready;
  }

  /** Ends a macro's hold on a browser, and closes one the macro opened unless the user keeps it. */
  async macroRelease(_actor: MacroActor, session: AgentSession, id: string, closeOpened: boolean): Promise<void> {
    this.macroSessions.delete(this.macroKey(session.id, id));
    this.interruptedMacros.delete(this.macroKey(session.id, id));
    const hold = this.macroHolds.get(id);
    if (hold !== undefined) {
      this.macroHolds.delete(id);
      this.yours.delete(id);
      await this.deps.driver.input(id, { kind: "release" }).catch(() => undefined);
      this.host.handBack(ref(id));
      this.update(id, { yours: undefined });
      if (hold.previous === "kept") this.hold(id, { kept: true });
      else if (hold.previous === "now") this.hold(id, {});
    }
    if (!closeOpened) return;
    const owner = this.owners.get(id);
    if (owner === undefined) return;
    if (this.yours.get(id)?.kept === true) return;
    await this.end(id);
  }

  /** Runs one helper step of a macro through the same code as browser_do. */
  async macroHelper(actor: MacroActor, session: AgentSession, id: string, step: Extract<MacroStep, { kind: "helper" }>, signal?: AbortSignal): Promise<void> {
    const target: ScopedHelperTarget = {
      prefix: "browser",
      kind: "browser",
      look: async (targetId, request) => {
        const seen = await this.macroObserve(actor, session, targetId, request ?? {}, signal);
        if (!seen.ok) throw new Error(seen.message);
        return seen.observation;
      },
      scope: (targetId) => this.macroScope(actor, session, targetId, signal),
      act: (targetId, stateId, actions) => this.macroAct(actor, session, targetId, stateId, actions, signal),
      check: (targetId) => this.macroCheck(actor, session, targetId),
      actions: () => this.helperActions(),
      noun: "page",
    };
    const { played } = await playScopedHelper(
      this.writtenHelpers?.(),
      session,
      target,
      id,
      [{ do: step.do, ...(step.when === undefined ? {} : { when: step.when }) }],
      step.timeoutMs ?? 20_000,
    );
    const failed = played.moves.find((move) => !move.ok);
    if (failed !== undefined) throw new Error(failed.problem ?? `The helper couldn't do ${step.do}.`);
  }

  private macroKey(sessionId: string, id: string): string {
    return `${sessionId}\u0000${id}`;
  }

  private macroFor(sessionId: string, id: string): MacroSession | undefined {
    return this.macroSessions.get(this.macroKey(sessionId, id));
  }

  private registerMacro(actor: MacroActor, session: AgentSession, id: string): { readonly id: string; readonly name: string } {
    this.deps.hub.assertAgentCanAct(session);
    this.macroSessions.set(this.macroKey(session.id, id), { actor, session });
    return { id: session.id, name: session.nickname };
  }

  private ownerForMacro(actor: MacroActor, session: AgentSession, id: string): { readonly agentId: string; readonly browser: OpenBrowser; readonly macroUser?: true } | undefined {
    const owner = this.owners.get(id);
    if (owner === undefined) return undefined;
    if (actor.kind === "user") return owner;
    if (owner.macroUser === true || owner.agentId !== session.id) return undefined;
    return owner;
  }

  /** The user closes it, or its agent is gone. */
  async end(id: string): Promise<void> {
    // Closing a tab also tells that it is gone, which must not end the next browser with this number.
    if (!this.owners.has(id) || this.ending.has(id)) return;
    this.ending.add(id);
    this.streams.get(id)?.();
    this.streams.delete(id);
    this.shown.delete(id);
    clearTimeout(this.yours.get(id)?.timer);
    this.yours.delete(id);
    this.queues.delete(id);
    this.lastPress.delete(id);
    this.typingRuns.delete(id);
    this.placeBefore.delete(id);
    this.macroHolds.delete(id);
    for (const key of this.macroSessions.keys()) if (key.endsWith(`\u0000${id}`)) this.macroSessions.delete(key);
    for (const key of this.interruptedMacros) if (key.endsWith(`\u0000${id}`)) this.interruptedMacros.delete(key);
    this.trail?.forgetDevice(KIND, id);
    await this.shut(id);
    // Only now can the next agent get this number.
    this.owners.delete(id);
    this.ending.delete(id);
    this.deps.send({ kind: "closed", id });
  }

  /** A window shows a browser, or doesn't any more. Agents can only use one that is shown. */
  watch(window: number, id: string, shows: boolean): void {
    if (!this.owners.has(id)) return;
    const windows = this.shown.get(id) ?? new Set<number>();
    const hadWatchers = windows.size > 0;
    if (shows) windows.add(window);
    else windows.delete(window);
    this.shown.set(id, windows);
    const hasWatchers = windows.size > 0;
    // Another window coming or going leaves the running stream alone.
    if (hasWatchers === hadWatchers) return;
    if (hasWatchers) this.stream(id);
    else {
      this.streams.get(id)?.();
      this.streams.delete(id);
    }
  }

  /** The window reloaded, crashed or closed. */
  forgetWindow(window: number): void {
    for (const [id, windows] of this.shown) if (windows.has(window)) this.watch(window, id, false);
  }

  /** The user's mouse and keyboard in the panel. Using it takes the browser from its agent until a moment after the last input. */
  input(id: string, input: BrowserInput): void {
    const owner = this.owners.get(id);
    if (owner === undefined) return;
    const mine = this.yours.get(id);
    const hovers = input.kind === "mouse" && input.action === "move" && mine?.pressed !== true;
    // The mouse passing over the panel, or the panel losing the keyboard, is no reason to stop an agent.
    if (mine === undefined && (hovers || input.kind === "release" || (input.kind === "mouse" && input.action === "up"))) return;
    // The page takes nothing while it asks something.
    if (owner.browser.dialog !== undefined && input.kind !== "answer" && input.kind !== "release") return;
    if (!hovers && input.kind !== "release") this.userTookOver(id);
    if (!hovers && input.kind !== "release") {
      this.hold(id, input.kind === "mouse" ? { pressed: input.action !== "up" } : {});
    } else if (input.kind === "release" && mine?.pressed === true) this.hold(id, { pressed: false });
    this.enqueue(id, () => this.send(id, input));
  }

  /** The user keeps a browser for longer, for example to sign in, or hands it back. */
  keep(id: string, kept: boolean): void {
    if (!this.owners.has(id)) return;
    if (this.macroHolds.has(id)) this.userTookOver(id);
    if (kept) this.hold(id, { kept: true });
    else if (this.yours.has(id)) {
      clearTimeout(this.yours.get(id)?.timer);
      this.handBack(id);
    }
  }

  /** A user's action while their macro holds the browser stops the macro and gives the browser to the user. */
  private userTookOver(id: string): void {
    const hold = this.macroHolds.get(id);
    if (hold === undefined) return;
    this.macroHolds.delete(id);
    this.interruptedMacros.add(this.macroKey(hold.sessionId, id));
    this.typingRuns.delete(id);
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
    for (const [key, macro] of this.macroSessions) {
      if (macro.actor.kind === "agent" && !this.deps.hub.hasSession(macro.session.id)) {
        this.macroSessions.delete(key);
        void this.host.agentLeft(macro.session.id);
        for (const [browser, owner] of this.owners) if (owner.agentId === macro.session.id) void this.end(browser);
      }
    }
  }

  stop(): void {
    this.deps.driver.killAll();
  }

  /** Also for looking: the page may show what its agent is signed in to. */
  private checkOwner(agent: AgentSession, id: string): void {
    const owner = this.owners.get(id);
    if (owner === undefined || owner.macroUser === true || owner.agentId !== agent.id) throw new Error(`${id} isn't a browser you opened. Open one with browser_open.`);
  }

  private known(agent: AgentSession): { readonly id: string; readonly name: string } {
    this.deps.hub.assertAgentCanAct(agent);
    this.agents.set(agent.id, agent);
    return { id: agent.id, name: agent.nickname };
  }

  private hold(id: string, change: Partial<Pick<Yours, "kept" | "pressed">>): void {
    const before = this.yours.get(id);
    clearTimeout(before?.timer);
    const kept = change.kept ?? before?.kept ?? false;
    const macro = this.macroHolds.has(id);
    const ready = before?.ready !== undefined && !(before.macro === true && !macro) ? before.ready : this.host.takeOver(ref(id), macro ? "user" : undefined);
    this.yours.set(id, {
      kept,
      pressed: change.pressed ?? before?.pressed ?? false,
      ready,
      timer: macro || kept ? undefined : setTimeout(() => this.handBack(id, true), this.deps.holdMs ?? HOLD_MS),
      ...(macro ? { macro: true as const } : {}),
    });
    this.update(id, { yours: kept ? "kept" : "now" });
  }

  /** The agent goes on, after it has looked again. */
  private handBack(id: string, byItself = false): void {
    const mine = this.yours.get(id);
    if (mine === undefined) return;
    if (byItself && (mine.pressed || this.owners.get(id)?.browser.dialog !== undefined)) return this.hold(id, {});
    this.enqueue(id, async () => {
      // The user went on in the meantime.
      if (this.yours.get(id) !== mine) return;
      await this.deps.driver.input(id, { kind: "release" }).catch(() => undefined);
      if (this.yours.get(id) !== mine) return;
      this.yours.delete(id);
      this.host.handBack(ref(id));
      this.update(id, { yours: undefined });
    });
  }

  private enqueue(id: string, work: () => Promise<void>): void {
    const before = this.queues.get(id) ?? Promise.resolve();
    this.queues.set(id, before.then(() => this.yours.get(id)?.ready).then(work).catch(() => undefined));
  }

  private trailDevice(id: string): TrailDevice {
    const site = this.owners.get(id)?.browser.site;
    const place = this.addressOf(id);
    return { kind: KIND, id, ...(site === undefined ? {} : { scope: site }), ...(place === undefined ? {} : { place }) };
  }

  private addressOf(id: string): string | undefined {
    // Tests use smaller drivers.
    return typeof this.deps.driver.address === "function" ? this.deps.driver.address(id) : undefined;
  }

  private async withTimer<T>(work: Promise<T> | undefined, ms: number): Promise<{ readonly kind: "ok"; readonly value: T | undefined } | { readonly kind: "slow" } | { readonly kind: "error" }> {
    if (work === undefined) return { kind: "ok", value: undefined };
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<{ readonly kind: "slow" }>((resolve) => {
      timer = setTimeout(() => resolve({ kind: "slow" }), ms);
    });
    try {
      return await Promise.race([
        work.then(
          (value) => ({ kind: "ok" as const, value }),
          () => ({ kind: "error" as const }),
        ),
        timeout,
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private async probeFocus(id: string, timeoutMs = 150): Promise<FocusProbe> {
    const driver = this.deps.driver;
    if (typeof driver.describeFocused !== "function") return { known: false };
    const answer = await this.withTimer(driver.describeFocused(id), timeoutMs);
    if (answer.kind !== "ok" || answer.value === undefined) return { known: false };
    const info = answer.value;
    if (!FIELDS.has(info.role) || info.name.trim() === "") return { known: false };
    return { known: true, info };
  }

  private async probeForTyping(id: string): Promise<FocusProbe> {
    if (this.trail?.isRecording() === true) {
      this.typingRuns.delete(id);
      return this.probeFocus(id);
    }
    const cached = this.typingRuns.get(id);
    if (cached !== undefined) return cached;
    const probe = await this.probeFocus(id);
    this.typingRuns.set(id, probe);
    return probe;
  }

  private fieldDetails(probe: FocusProbe): {
    readonly known: boolean;
    readonly target?: { readonly role: string; readonly name: string };
    readonly secret: boolean;
    readonly field: string;
  } {
    const info = probe.info;
    if (!probe.known || info === undefined) return { known: false, secret: false, field: "" };
    return {
      known: true,
      target: { role: info.role, name: info.name },
      secret: info.secret === true,
      field: info.name,
    };
  }

  private async send(id: string, input: BrowserInput): Promise<void> {
    const { driver, clipboard } = this.deps;
    if (input.kind === "clipboard") {
      if (input.action === "paste") {
        const text = (await clipboard.read()).slice(0, MAX_PASTE);
        if (text === "") return;
        if (this.trail === undefined) {
          await driver.input(id, { kind: "text", text });
          return;
        }
        const details = this.fieldDetails(await this.probeForTyping(id));
        await driver.input(id, { kind: "text", text });
        this.trail.pushUserText({ device: this.trailDevice(id), text, ...details });
        return;
      }
      const text = await driver.selected(id);
      if (text === "") return;
      await clipboard.write(text);
      this.typingRuns.delete(id);
      if (input.action !== "cut") return;
      const key = { kind: "key", key: "Backspace", code: "Backspace", keyCode: 8, modifiers: 0, repeat: false } as const;
      await driver.input(id, { ...key, action: "down" });
      await driver.input(id, { ...key, action: "up" });
      return;
    }
    if (this.trail === undefined) {
      await driver.input(id, input);
      return;
    }
    const trail = this.trail;
    const device = this.trailDevice(id);
    if (input.kind === "mouse") {
      if (input.action !== "down") {
        if (input.action === "up") this.typingRuns.delete(id);
        await driver.input(id, input);
        return;
      }
      this.typingRuns.delete(id);
      // Every click waits for this, so outside a recording it has to be quick.
      const limit = trail.isRecording() ? 150 : 40;
      const described = typeof driver.describeAt === "function"
        ? await this.withTimer(driver.describeAt(id, { x: input.x, y: input.y }), limit)
        : { kind: "error" as const };
      if (described.kind === "slow") {
        await driver.input(id, input);
        trail.leaveOut(device, "A click was left out because looking it up took too long.");
        return;
      }
      if (described.kind === "error" || described.value === undefined || described.value.name.trim() === "") {
        await driver.input(id, input);
        trail.leaveOut(device, "A click on something without a name was left out.");
        return;
      }
      const info = described.value;
      await driver.input(id, input);
      trail.record({
        type: "tap",
        device,
        source: "user",
        target: { role: info.role, name: info.name },
      });
      return;
    }
    if (input.kind === "wheel") {
      trail.flushText(device);
      await driver.input(id, input);
      const horizontal = Math.abs(input.dx) > Math.abs(input.dy);
      const distance = horizontal ? input.dx : input.dy;
      if (distance !== 0) {
        const direction = horizontal ? (distance > 0 ? "right" : "left") : distance > 0 ? "down" : "up";
        const amount = Math.min(20, Math.max(0.1, Math.round((Math.abs(distance) / 600) * 10) / 10));
        trail.record({ type: "scroll", device, source: "user", direction, amount });
      }
      return;
    }
    if (input.kind === "key") {
      if (input.action === "up") {
        await driver.input(id, input);
        return;
      }
      const letter = [...input.key].length === 1 && input.key >= " ";
      const shortcuts = (input.modifiers & (1 | 2 | 4)) !== 0;
      if (letter && !shortcuts) {
        const details = this.fieldDetails(await this.probeForTyping(id));
        await driver.input(id, input);
        trail.pushUserText({ device, text: input.key, ...details });
        return;
      }
      const backspace = input.key === "Backspace";
      if (backspace && trail.hasPendingText(device)) {
        this.typingRuns.delete(id);
        await driver.input(id, input);
        trail.removeUserTextChar(device);
        return;
      }
      trail.flushText(device);
      this.typingRuns.delete(id);
      await driver.input(id, input);
      const named = new Set(["Enter", "Tab", "Escape", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);
      if (named.has(input.key) && (input.modifiers & (1 | 2 | 4)) === 0) {
        const shift = (input.modifiers & 8) !== 0;
        const key = shift && input.key !== "Backspace" && input.key !== "Delete" ? `Shift+${input.key}` : input.key;
        trail.record({ type: "press", device, source: "user", key });
      }
      return;
    }
    if (input.kind === "text") {
      const details = this.fieldDetails(await this.probeForTyping(id));
      await driver.input(id, input);
      trail.pushUserText({ device, text: input.text, ...details });
      return;
    }
    this.typingRuns.delete(id);
    await driver.input(id, input);
  }

  private update(id: string, change: { readonly yours?: OpenBrowser["yours"] | undefined; readonly dialog?: PageDialog | undefined; readonly tabs?: readonly BrowserTab[] | undefined; readonly site?: string | undefined }): void {
    const owner = this.owners.get(id);
    if (owner === undefined) return;
    const { yours, dialog, tabs, site, ...rest } = { ...owner.browser, ...change };
    if (
      yours === owner.browser.yours &&
      dialog === owner.browser.dialog &&
      site === owner.browser.site &&
      JSON.stringify(tabs) === JSON.stringify(owner.browser.tabs)
    ) {
      return;
    }
    const browser: OpenBrowser = {
      ...rest,
      ...(yours === undefined ? {} : { yours }),
      ...(dialog === undefined ? {} : { dialog }),
      ...(tabs === undefined ? {} : { tabs }),
      ...(site === undefined ? {} : { site }),
    };
    this.owners.set(id, { ...owner, browser });
    this.deps.send({ kind: "changed", browser });
  }

  private stream(id: string): void {
    this.streams.get(id)?.();
    this.streams.delete(id);
    if ((this.shown.get(id)?.size ?? 0) === 0) return;
    const stop = this.host.stream(ref(id), "picture", ({ data }) => this.deps.send({ kind: "picture", id, data }));
    if (stop !== undefined) this.streams.set(id, stop);
  }

  private async permission(agentId: string, id: string, capability: "view" | "control", site: string | undefined): Promise<boolean | "pending"> {
    const macro = this.macroFor(agentId, id);
    if (macro?.actor.kind === "user") return true;
    const agent = this.agents.get(agentId) ?? macro?.session;
    if (agent === undefined) return false;
    const answer = await this.deps.hub.askForBrowser(agent, capability, site, this.sessions.get(id));
    return answer === "pending" ? "pending" : answer === "allow";
  }

  private sessionOf(id: string, targetId: string): AgentSession | undefined {
    return this.agents.get(id) ?? this.macroFor(id, targetId)?.session;
  }

  private stepDone(context: StepContext, result: StepResult): void {
    if (result.outcome !== "done" || this.trail === undefined) return;
    if (!this.agents.has(context.agent.id) || this.macroFor(context.agent.id, context.target.id) !== undefined) return;
    this.trail.recordHostAction({
      kind: KIND,
      device: context.target.id,
      ...(context.step.scope === undefined ? {} : { scope: context.step.scope }),
      place: this.placeBefore.get(context.target.id),
      source: "agent",
      agentId: context.agent.id,
      action: context.action,
      ...(context.step.element === undefined ? {} : { element: context.step.element }),
    });
  }

  /** Goes by the words on the button and around it. A key counts when it presses the button that has the focus. */
  private risk({ action, step }: StepContext): ReturnType<typeof riskyButton> {
    if (step.element !== undefined && FIELDS.has(step.element.role)) {
      // A page can call any button a field. Its own words count, not those around it.
      if (action.do === "click" || action.do === "fill") return riskyButton(step.element.name, []);
      return action.do === "press" && action.key === "Enter" ? enterIn(step) : undefined;
    }
    const presses = action.do === "click" || (action.do === "press" && (action.key === "Enter" || action.key === "Space"));
    if (!presses || step.element === undefined) return undefined;
    return riskyButton(step.element.name, step.around ?? []);
  }

  /** Set when the user decides about this answer. Cancel changes nothing, so an agent can always say that. */
  private dialogQuestion({ action, step, target }: StepContext): DialogQuestion | undefined {
    if (action.do !== "answer" || !action.accept || step.dialog === undefined) return undefined;
    const { kind, message } = step.dialog;
    const last = this.lastPress.get(target.id);
    // A harmless word on the button can lead to a dialog that isn't, and the other way round.
    const risk = last?.risk ?? riskyButton(last?.name ?? "", [...(last?.around ?? []), message])?.kind ?? riskyButton("OK", [message])?.kind ?? riskyButton(message, [])?.kind;
    if (risk === undefined && kind !== "prompt") return undefined;
    return { kind, message, ...(action.text === undefined ? {} : { text: action.text }), ...(risk === undefined ? {} : { risk }) };
  }

  /** A risky press counts until the agent opens another page, because a dialog can come late. */
  private remember(context: StepContext): void {
    const { action, step, target } = context;
    if (action.do === "goto" || action.do === "back" || action.do === "tab" || action.do === "close_tab") this.lastPress.delete(target.id);
    if (action.do !== "click" && action.do !== "press") return;
    const risk = this.risk(context)?.kind ?? this.lastPress.get(target.id)?.risk;
    this.lastPress.set(target.id, { name: step.element?.name ?? "", around: step.around ?? [], ...(risk === undefined ? {} : { risk }) });
  }

  private async confirm(context: StepContext): Promise<boolean | "pending" | "skipped"> {
    const { agent, step, target } = context;
    const macro = this.macroFor(agent.id, target.id);
    if (macro?.actor.kind === "user" && macro.actor.riskAllowed) return true;
    const session = this.sessionOf(agent.id, target.id);
    if (session !== undefined && context.action.do === "upload") {
      const answer = await this.deps.hub.askForBrowserUpload(session, target.id, step.scope ?? "", context.action.files);
      return answer === "pending" || answer === "skipped" ? answer : answer === "allow";
    }
    const question = this.dialogQuestion(context);
    if (session !== undefined && question !== undefined) {
      const answer = await this.deps.hub.askForBrowserDialog(session, target.id, step.dialog?.id ?? "", step.scope ?? "", question);
      return answer === "pending" || answer === "skipped" ? answer : answer === "allow";
    }
    const risk = this.risk(context);
    if (session === undefined || risk === undefined) return false;
    const high = step.at !== undefined && step.size !== undefined && step.at.y < step.size.height / 2;
    const answer = await this.deps.hub.askForBrowserClick(session, target.id, { ...risk, app: step.scope ?? "", high });
    return answer === "pending" || answer === "skipped" ? answer : answer === "allow";
  }

  private draw({ agent, target, action, step }: StepContext): void {
    const place = this.addressOf(target.id);
    if (place === undefined) this.placeBefore.delete(target.id);
    else this.placeBefore.set(target.id, place);
    this.sendingSites.set(target.id, step.scope);
    const session = this.sessionOf(agent.id, target.id);
    if (session === undefined) return;
    const label = labelOf(action);
    this.deps.driver.own(target.id)?.cursor(step.at, label ?? session.nickname, session.slot, session.look);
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
      const normal = [...this.agents.values()].find((other) => other.nickname === entry.agent);
      const macro = [...this.macroSessions.entries()]
        .filter(([key]) => key.endsWith(`\u0000${entry.target}`))
        .map(([, value]) => value.session)
        .find((other) => other.nickname === entry.agent);
      const agent = normal ?? macro;
      if (agent !== undefined) {
        const site = this.sendingSites.get(entry.target) ?? this.owners.get(entry.target)?.browser.site;
        this.sendingSites.delete(entry.target);
        this.sending.set(entry.id, { agent, id: entry.target, action: entry.action, ...(site === undefined ? {} : { site }) });
      }
    }
    if (entry.phase !== "ended") return;
    const sent = this.sending.get(entry.id);
    this.sending.delete(entry.id);
    if (sent === undefined) return;
    const summary = entry.outcome === "done" ? sent.action : `${sent.action} (${entry.outcome})`;
    const browser = this.owners.get(sent.id)?.browser;
    const label =
      browser === undefined
        ? sent.site === undefined
          ? undefined
          : shortSiteName(sent.site)
        : browserLabel(
            { ...browser, ...(sent.site === undefined ? {} : { site: sent.site, tabs: [] }) },
            this.list(),
          ).display;
    if (label === undefined) this.deps.hub.noteBrowser(sent.agent, sent.id, summary, entry.outcome === "done");
    else this.deps.hub.noteBrowser(sent.agent, sent.id, summary, entry.outcome === "done", label);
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
    case "upload":
      return "choosing a file";
    case "answer":
      return action.accept ? "answering OK" : "answering Cancel";
    default:
      return describeAction(action);
  }
}

/** Enter in a field presses the button of its form. Where nobody knows the form, any risky button near it counts. */
function enterIn({ around = [], element, form }: StepContext["step"]): ReturnType<typeof riskyButton> {
  if (form !== undefined) return riskyButton(form.button, around) ?? sendButton(around);
  if (element?.role === "searchbox") return sendButton(around);
  return around.map((name) => riskyButton(name, [])).find((risk) => risk !== undefined);
}
