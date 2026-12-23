import type { AgentsState } from "../../shared/agents.js";
import type { AudioStateEvent } from "../../shared/audio.js";
import type { CameraModeState } from "../../shared/camera.js";
import type { TrayPresentation } from "./model.js";
import { PresenceTracker, type OpenRequest } from "./model.js";
import { NotificationPlanner, type NotificationMessage } from "./notifications.js";

export type PresenceEffect =
  | { readonly kind: "title"; readonly title: string }
  | { readonly kind: "tray"; readonly presentation: TrayPresentation }
  | { readonly kind: "notify"; readonly notification: NotificationMessage }
  | { readonly kind: "flash"; readonly on: boolean };

/** Turns presence events into the small set of things the Electron shell must do. */
export class PresenceController {
  private readonly tracker = new PresenceTracker();
  private readonly planner = new NotificationPlanner();
  private flashing = false;
  private currentTitle = "Ghosthands";

  start(initial: AgentsState): PresenceEffect[] {
    this.tracker.setAgentsState(initial);
    this.currentTitle = this.tracker.title();
    return [
      { kind: "title", title: this.currentTitle },
      { kind: "tray", presentation: this.tracker.tray() },
    ];
  }

  agentsState(state: AgentsState): PresenceEffect[] {
    this.tracker.setAgentsState(state);
    return [{ kind: "tray", presentation: this.tracker.tray() }];
  }

  permissionOpened(
    request: OpenRequest,
    context: { readonly focused: boolean; readonly now: number },
  ): PresenceEffect[] {
    if (!this.tracker.addRequest(request)) return [];
    const effects: PresenceEffect[] = [{ kind: "tray", presentation: this.tracker.tray() }];
    if (context.focused) {
      this.planner.requestOpened(request, context);
      return effects;
    }
    if (!this.flashing) {
      this.flashing = true;
      effects.push({ kind: "flash", on: true });
    }
    const notification = this.planner.requestOpened(request, { focused: false, now: context.now });
    if (notification !== undefined) effects.push({ kind: "notify", notification });
    return effects;
  }

  permissionClosed(id: string): PresenceEffect[] {
    if (!this.tracker.removeRequest(id)) return [];
    this.planner.requestClosed(id);
    return [{ kind: "tray", presentation: this.tracker.tray() }];
  }

  timer(now: number): PresenceEffect[] {
    const notification = this.planner.flush(now);
    return notification === undefined ? [] : [{ kind: "notify", notification }];
  }

  focusGained(): PresenceEffect[] {
    this.planner.focusGained();
    if (!this.flashing) return [];
    this.flashing = false;
    return [{ kind: "flash", on: false }];
  }

  cameraState(state: CameraModeState): PresenceEffect[] {
    return this.afterVisualChange(() => {
      this.tracker.setCameraState(state);
    });
  }

  audioState(state: AudioStateEvent): PresenceEffect[] {
    return this.afterVisualChange(() => {
      this.tracker.setAudioState(state);
    });
  }

  windowChanged(): PresenceEffect[] {
    this.currentTitle = this.tracker.title();
    return [
      { kind: "title", title: this.currentTitle },
      { kind: "tray", presentation: this.tracker.tray() },
    ];
  }

  nextTimerAt(now: number): number | undefined {
    return this.planner.nextFlushAt(now);
  }

  isFlashing(): boolean {
    return this.flashing;
  }

  paused(): boolean {
    return this.tracker.isPaused();
  }

  title(): string {
    return this.tracker.title();
  }

  tray(): TrayPresentation {
    return this.tracker.tray();
  }

  request(id: string): OpenRequest | undefined {
    return this.tracker.request(id);
  }

  pendingNotifications(): number {
    return this.planner.pendingCount();
  }

  private afterVisualChange(change: () => void): PresenceEffect[] {
    const previousTray = JSON.stringify(this.tracker.tray());
    change();
    const effects: PresenceEffect[] = [];
    const nextTitle = this.tracker.title();
    if (nextTitle !== this.currentTitle) {
      this.currentTitle = nextTitle;
      effects.push({ kind: "title", title: nextTitle });
    }
    const nextTray = this.tracker.tray();
    if (JSON.stringify(nextTray) !== previousTray) {
      effects.push({ kind: "tray", presentation: nextTray });
    }
    return effects;
  }
}
