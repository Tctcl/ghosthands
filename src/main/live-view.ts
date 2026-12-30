import type { AgentsEvent, AgentsState } from "../shared/agents.js";

/** Starts the app for an agent: a small live view instead of the full window. */
export const LIVE_FLAG = "--live";
/** The live view goes away when nothing happened for this long. It returns with the next step. */
const HIDE_AFTER_MS = 2 * 60_000;
/** An app that an agent started ends itself when no agent has been there for this long. */
const QUIT_AFTER_MS = 5 * 60_000;

export interface LiveViewDeps {
  readonly show: () => void;
  readonly hide: () => void;
  readonly destroy: () => void;
  readonly showMain: () => void;
  readonly setPaused: (paused: boolean) => void;
  /** True while a camera or microphone of a phone is in use. */
  readonly mediaInUse: () => boolean;
  readonly quit: () => void;
  /** The user wants the app to stay in the tray, also without agents. */
  readonly staysInTray: () => boolean;
  readonly now: () => number;
}

/**
 * Decides when the live view is on screen, while an agent runs the app without its full window.
 * Whatever acts on a phone brings it up. Once the user opens the full app, it has done its job.
 */
export class LiveView {
  private state: AgentsState | undefined;
  private readonly prompts = new Set<string>();
  private lastSeen: number;
  private shown = false;
  /** Closed by the user, which paused every agent. */
  private dismissed = false;
  private done = false;

  constructor(private readonly deps: LiveViewDeps) {
    this.lastSeen = deps.now();
  }

  handle(event: AgentsEvent): void {
    if (this.done) return;
    switch (event.kind) {
      case "state":
        if ((this.state?.connected.length ?? 0) > 0 && event.state.connected.length === 0) this.lastSeen = this.deps.now();
        this.state = event.state;
        if (!event.state.paused) this.dismissed = false;
        break;
      case "permission":
        this.prompts.add(event.prompt.id);
        this.appear();
        break;
      case "permissionDone":
        this.prompts.delete(event.id);
        this.lastSeen = this.deps.now();
        break;
      case "question":
        // Answering takes the full app.
        this.deps.showMain();
        break;
      case "openScreen":
      case "action":
      case "activity":
        this.appear();
        break;
      default:
        break;
    }
  }

  isShown(): boolean {
    return this.shown && !this.done;
  }

  /** True while every step brings the window up and is shown in it. */
  follows(): boolean {
    return !this.done && !this.dismissed;
  }

  /** Called every few seconds. */
  tick(): void {
    if (this.done) return;
    const busy =
      this.prompts.size > 0 || (this.state?.runningRules?.length ?? 0) > 0 || (this.state?.soundUses?.length ?? 0) > 0 || this.deps.mediaInUse();
    if (busy) {
      this.lastSeen = this.deps.now();
      return;
    }
    const quiet = this.deps.now() - this.lastSeen;
    if (this.shown && quiet >= HIDE_AFTER_MS) {
      this.shown = false;
      this.deps.hide();
    }
    if ((this.state?.connected.length ?? 0) === 0 && quiet >= QUIT_AFTER_MS && !this.deps.staysInTray()) {
      this.done = true;
      this.deps.quit();
    }
  }

  /** Nothing may go on unseen, so closing the live view pauses every agent. */
  closedByUser(): void {
    if (this.done) return;
    this.dismissed = true;
    this.shown = false;
    this.deps.setPaused(true);
    this.deps.hide();
  }

  mainShown(): void {
    if (this.done) return;
    this.done = true;
    this.deps.destroy();
  }

  private appear(): void {
    this.lastSeen = this.deps.now();
    if (this.dismissed || this.shown) return;
    this.shown = true;
    this.deps.show();
  }
}
