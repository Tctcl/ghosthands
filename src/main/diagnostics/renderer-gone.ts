/** Policy for a renderer process that disappears, without Electron dependencies. */

export interface RendererGoneDetails {
  readonly reason: string;
  readonly exitCode: number;
}

export interface RendererGoneDecision {
  /** True for a normal window teardown; nothing is logged or changed. */
  readonly clean: boolean;
  /** Pausing all agents stops their running actions. */
  readonly pauseAgents: boolean;
  /** Reload the window once. */
  readonly reload: boolean;
  /** Ask the user with a native dialog after a second failure within a minute. */
  readonly dialog: boolean;
}

export const RENDERER_CRASH_WINDOW_MS = 60_000;

/**
 * On the first non-clean renderer exit, reload the window once and pause
 * agents. If the renderer dies again within one minute, show the native
 * Restart Ghosthands / Quit dialog instead of reloading in a loop.
 */
export class RendererGonePolicy {
  private lastRecoveryAt: number | undefined;
  private readonly now: () => number;

  constructor(
    private readonly windowMs: number = RENDERER_CRASH_WINDOW_MS,
    now: () => number = Date.now,
  ) {
    this.now = now;
  }

  decide(details: RendererGoneDetails): RendererGoneDecision {
    if (details.reason === "clean-exit") {
      return { clean: true, pauseAgents: false, reload: false, dialog: false };
    }
    const at = this.now();
    if (this.lastRecoveryAt !== undefined && at - this.lastRecoveryAt <= this.windowMs) {
      return { clean: false, pauseAgents: true, reload: false, dialog: true };
    }
    this.lastRecoveryAt = at;
    return { clean: false, pauseAgents: true, reload: true, dialog: false };
  }

  reset(): void {
    this.lastRecoveryAt = undefined;
  }
}
