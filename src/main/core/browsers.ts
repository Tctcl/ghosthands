import type { AgentAction, AgentsState } from "../../shared/agents.js";
import { isOwnBrowser, type BrowserInput, type BrowsersEvent, type BrowserTab, type DialogQuestion, type OpenBrowser, type PageDialog, type SavedSession } from "../../shared/browsers.js";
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
import { describeAction, DriverHost, type ActionLogEntry, type HostActResult, type StepContext, type TargetRef } from "../drivers/host.js";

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
  /** How long the agent waits after the user's last input. */
  readonly holdMs?: number;
}

/** The user uses a browser themselves. */
interface Yours {
  readonly kept: boolean;
  /** A mouse button is down. */
  readonly pressed: boolean;
  /** Settles when the agent has stopped. */
  readonly ready: Promise<void>;
  readonly timer: NodeJS.Timeout | undefined;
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
  /** Each browser belongs to the agent that opened it. Another one never gets it with what is signed in there. */
  private readonly owners = new Map<string, { readonly agentId: string; readonly browser: OpenBrowser }>();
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
  private readonly sending = new Map<string, { readonly agent: AgentSession; readonly id: string; readonly action: string }>();
  private readonly yours = new Map<string, Yours>();
  /** The user's input runs in order, also when a paste takes a moment. */
  private readonly queues = new Map<string, Promise<void>>();
  private readonly lastPress = new Map<string, LastPress>();
  private paused = false;

  constructor(private readonly deps: BrowsersDeps) {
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
    });
  }

  /** In a panel here, or in the user's own browser. */
  private isShown(id: string): boolean {
    return this.deps.driver.own(id)?.visible() ?? (this.shown.get(id)?.size ?? 0) > 0;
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

  private async start(agent: { readonly id: string; readonly name: string }, session: string | undefined, how: BrowserStart | undefined): Promise<Target> {
    let picked: string | undefined;
    // Also not one of its own: the user may have used it since, which ends the lease but not the browser.
    const usable = ({ id }: Target): boolean => !this.leaving.has(id) && !this.owners.has(id);
    const result = await this.host.pool(agent, KIND, usable, ({ id }) => {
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

  async act(agent: AgentSession, id: string, state: string, actions: readonly Action[]): Promise<HostActResult> {
    const known = this.known(agent);
    this.checkOwner(agent, id);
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
    if (!hovers && input.kind !== "release") {
      this.hold(id, input.kind === "mouse" ? { pressed: input.action !== "up" } : {});
    } else if (input.kind === "release" && mine?.pressed === true) this.hold(id, { pressed: false });
    this.enqueue(id, () => this.send(id, input));
  }

  /** The user keeps a browser for longer, for example to sign in, or hands it back. */
  keep(id: string, kept: boolean): void {
    if (!this.owners.has(id)) return;
    if (kept) this.hold(id, { kept: true });
    else if (this.yours.has(id)) {
      clearTimeout(this.yours.get(id)?.timer);
      this.handBack(id);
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

  private hold(id: string, change: Partial<Pick<Yours, "kept" | "pressed">>): void {
    const before = this.yours.get(id);
    clearTimeout(before?.timer);
    const kept = change.kept ?? before?.kept ?? false;
    this.yours.set(id, {
      kept,
      pressed: change.pressed ?? before?.pressed ?? false,
      ready: before?.ready ?? this.host.takeOver(ref(id)),
      timer: kept ? undefined : setTimeout(() => this.handBack(id, true), this.deps.holdMs ?? HOLD_MS),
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

  private async send(id: string, input: BrowserInput): Promise<void> {
    const { driver, clipboard } = this.deps;
    if (input.kind !== "clipboard") return driver.input(id, input);
    if (input.action === "paste") {
      const text = (await clipboard.read()).slice(0, MAX_PASTE);
      return text === "" ? undefined : driver.input(id, { kind: "text", text });
    }
    const text = await driver.selected(id);
    if (text === "") return;
    await clipboard.write(text);
    if (input.action !== "cut") return;
    const key = { kind: "key", key: "Backspace", code: "Backspace", keyCode: 8, modifiers: 0, repeat: false } as const;
    await driver.input(id, { ...key, action: "down" });
    await driver.input(id, { ...key, action: "up" });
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
    const agent = this.agents.get(agentId);
    if (agent === undefined) return false;
    const answer = await this.deps.hub.askForBrowser(agent, capability, site, this.sessions.get(id));
    return answer === "pending" ? "pending" : answer === "allow";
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
    const session = this.agents.get(agent.id);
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
    const session = this.agents.get(agent.id);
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
