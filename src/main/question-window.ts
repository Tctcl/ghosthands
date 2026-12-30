import type { AgentsEvent, PermissionPrompt } from "../shared/agents.js";

export interface QuestionWindowDeps {
  /** True for a question about something the user sees outside Ghosthands: a tab in their own browser or an app. */
  readonly outside: (prompt: PermissionPrompt) => boolean;
  /** True while the full app has the keyboard, so the user sees the question there. */
  readonly appInFront: () => boolean;
  readonly show: () => void;
  readonly hide: () => void;
}

/**
 * Brings an agent's question to where the user is. An agent that works in their own browser or an app asks while they
 * look at that, and Ghosthands may be behind it.
 */
export class QuestionWindow {
  private readonly open = new Map<string, PermissionPrompt>();
  private shown = false;

  constructor(private readonly deps: QuestionWindowDeps) {}

  /** The questions for a window that was just made, oldest first. */
  waiting(): readonly PermissionPrompt[] {
    return [...this.open.values()];
  }

  handle(event: AgentsEvent): void {
    if (event.kind === "permission" && this.deps.outside(event.prompt)) this.open.set(event.prompt.id, event.prompt);
    else if (event.kind === "permissionDone") this.open.delete(event.id);
    else return;
    this.refresh();
  }

  /** Also called when the full app gets or loses the keyboard. */
  refresh(): void {
    const show = this.open.size > 0 && !this.deps.appInFront();
    if (show === this.shown) return;
    this.shown = show;
    if (show) this.deps.show();
    else this.deps.hide();
  }
}
