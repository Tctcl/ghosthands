import {
  app,
  BrowserWindow,
  Menu,
  Notification,
  Tray,
  nativeImage,
  type MenuItemConstructorOptions,
} from "electron";
import type { AcpEvent } from "../../shared/acp.js";
import type { AgentsEvent, AgentsState } from "../../shared/agents.js";
import type { AudioStateEvent } from "../../shared/audio.js";
import type { CameraEvent } from "../../shared/camera.js";
import { bringMainWindowForward } from "../single-instance.js";
import { logError } from "../diagnostics/app-log.js";
import { PresenceController, type PresenceEffect } from "./controller.js";
import type { OpenRequest, TrayActionId, TrayMenuItem, TrayPresentation } from "./model.js";
import type { NotificationMessage } from "./notifications.js";

export interface PresenceServiceOptions {
  readonly trayIconPath: string;
  readonly getMainWindow: () => BrowserWindow | undefined;
  readonly setPaused: (paused: boolean) => void;
  readonly createWindow: () => void;
  readonly quit: () => void;
  readonly now?: (() => number) | undefined;
  readonly log?: ((line: string) => void) | undefined;
}

/** Sharp at 100 to 200 percent display scaling; the source picture is 512 pixels. */
const TRAY_ICON_SIZE = 32;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function trayTemplate(
  menu: readonly TrayMenuItem[],
  onAction: (id: TrayActionId) => void,
): MenuItemConstructorOptions[] {
  return menu.map((item) => {
    if (item.kind === "separator") return { type: "separator" };
    if (item.kind === "label") return { label: item.label, enabled: false };
    return { label: item.label, click: () => onAction(item.id) };
  });
}

/** Thin Electron shell: tray, notifications, taskbar flash and the window title. */
export class PresenceService {
  private readonly controller = new PresenceController();
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private tray: Tray | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private flashWindow: BrowserWindow | undefined;
  /** Kept so a shown notification is not garbage collected, which would lose its click. */
  private notification: Notification | undefined;
  private started = false;

  private readonly onFocus = (): void => {
    if (!this.started) return;
    this.update(this.controller.focusGained());
  };

  constructor(private readonly options: PresenceServiceOptions) {
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((line) => logError("window", line));
  }

  start(initial: AgentsState): void {
    if (this.started) return;
    this.started = true;
    app.on("browser-window-focus", this.onFocus);
    this.createTray();
    this.apply(this.controller.start(initial));
    this.scheduleTimer();
  }

  handleAgentsEvent(event: AgentsEvent): void {
    if (event.kind === "state") {
      this.update(this.controller.agentsState(event.state));
      return;
    }
    if (event.kind === "permission") {
      this.openRequest({
        id: event.prompt.id,
        agentName: event.prompt.agentName,
        deviceName: event.prompt.deviceName,
      });
      return;
    }
    if (event.kind === "question") {
      this.openRequest({
        id: event.question.id,
        agentName: event.question.agentName,
        deviceName: event.question.deviceName ?? "this PC",
        question: true,
      });
      return;
    }
    if (event.kind === "permissionDone" || event.kind === "questionDone") this.closeRequest(event.id);
  }

  handleAcpEvent(event: AcpEvent): void {
    if (event.kind === "permission") {
      this.openRequest({
        id: event.request.requestId,
        agentName: event.request.agentName,
        deviceName: event.request.guard?.deviceName ?? "a PC tool",
      });
      return;
    }
    if (event.kind === "permission-done") this.closeRequest(event.requestId);
  }

  closeRequest(id: string): void {
    this.update(this.controller.permissionClosed(id));
  }

  handleCameraEvent(event: CameraEvent): void {
    if (event.kind === "state") this.update(this.controller.cameraState(event.state));
  }

  handleAudioState(state: AudioStateEvent): void {
    this.update(this.controller.audioState(state));
  }

  /** False when this system has no tray, so a hidden window could not be opened again. */
  hasTray(): boolean {
    return this.tray !== undefined;
  }

  refreshWindow(): void {
    this.apply(this.controller.windowChanged());
  }

  dispose(): void {
    if (!this.started) return;
    this.started = false;
    app.removeListener("browser-window-focus", this.onFocus);
    this.clearTimer();
    this.stopFlash();
    this.destroyTray();
  }

  private openRequest(request: OpenRequest): void {
    this.update(this.controller.permissionOpened(request, { focused: this.hasFocusedWindow(), now: this.now() }));
  }

  private hasFocusedWindow(): boolean {
    try {
      return BrowserWindow.getFocusedWindow() !== null;
    } catch {
      return false;
    }
  }

  private update(effects: readonly PresenceEffect[]): void {
    this.apply(effects);
    this.scheduleTimer();
  }

  private apply(effects: readonly PresenceEffect[]): void {
    for (const effect of effects) {
      switch (effect.kind) {
        case "title":
          this.applyTitle(effect.title);
          break;
        case "tray":
          this.applyTray(effect.presentation);
          break;
        case "notify":
          this.showNotification(effect.notification);
          break;
        case "flash":
          if (effect.on) this.startFlash();
          else this.stopFlash();
          break;
      }
    }
  }

  private createTray(): void {
    if (this.tray !== undefined) return;
    try {
      const image = nativeImage.createFromPath(this.options.trayIconPath);
      if (image.isEmpty()) {
        this.log(`The tray icon was not found at ${this.options.trayIconPath}. Ghosthands keeps running without it.`);
        return;
      }
      const tray = new Tray(image.resize({ width: TRAY_ICON_SIZE, height: TRAY_ICON_SIZE, quality: "best" }));
      this.tray = tray;
      tray.on("click", () => this.openMainWindow());
    } catch (error) {
      this.tray = undefined;
      this.log(`The tray icon is not available on this system: ${errorText(error)}`);
    }
  }

  private destroyTray(): void {
    const tray = this.tray;
    this.tray = undefined;
    if (tray === undefined) return;
    try {
      tray.destroy();
    } catch (error) {
      this.log(`The tray icon could not be closed: ${errorText(error)}`);
    }
  }

  private applyTray(presentation: TrayPresentation): void {
    const tray = this.tray;
    if (tray === undefined) return;
    try {
      tray.setToolTip(presentation.tooltip);
      tray.setContextMenu(
        Menu.buildFromTemplate(trayTemplate(presentation.menu, (id) => this.onAction(id))),
      );
    } catch (error) {
      this.log(`The tray icon could not be updated: ${errorText(error)}`);
      this.destroyTray();
    }
  }

  private onAction(id: TrayActionId): void {
    switch (id) {
      case "pause":
        this.options.setPaused(!this.controller.paused());
        break;
      case "open":
        this.openMainWindow();
        break;
      case "quit":
        this.options.quit();
        break;
    }
  }

  private openMainWindow(): void {
    if (bringMainWindowForward(this.options.getMainWindow())) {
      this.refreshWindow();
      return;
    }
    try {
      this.options.createWindow();
      this.refreshWindow();
    } catch (error) {
      this.log(`The Ghosthands window could not be opened: ${errorText(error)}`);
    }
  }

  private applyTitle(title: string): void {
    const window = this.options.getMainWindow();
    if (window === undefined || window.isDestroyed()) return;
    try {
      window.setTitle(title);
    } catch (error) {
      this.log(`The window title could not be updated: ${errorText(error)}`);
    }
  }

  private startFlash(): void {
    const window = this.options.getMainWindow();
    if (window === undefined || window.isDestroyed()) return;
    if (this.flashWindow === window) return;
    this.stopFlash();
    try {
      window.flashFrame(true);
      this.flashWindow = window;
    } catch (error) {
      this.log(`The taskbar button could not flash: ${errorText(error)}`);
    }
  }

  private stopFlash(): void {
    const window = this.flashWindow;
    this.flashWindow = undefined;
    if (window === undefined || window.isDestroyed()) return;
    try {
      window.flashFrame(false);
    } catch (error) {
      this.log(`The taskbar flash could not stop: ${errorText(error)}`);
    }
  }

  private showNotification(message: NotificationMessage): void {
    try {
      if (!Notification.isSupported()) return;
      const notification = new Notification({ title: message.title, body: message.body });
      notification.on("click", () => this.openMainWindow());
      this.notification?.close();
      this.notification = notification;
      notification.show();
    } catch (error) {
      this.log(`The notification could not be shown: ${errorText(error)}`);
    }
  }

  private scheduleTimer(): void {
    this.clearTimer();
    const now = this.now();
    const due = this.controller.nextTimerAt(now);
    if (due === undefined) return;
    const delay = Math.max(0, due - now);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.update(this.controller.timer(this.now()));
    }, delay);
  }

  private clearTimer(): void {
    if (this.timer === undefined) return;
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}
