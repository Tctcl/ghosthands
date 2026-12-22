import {
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_START_DELAY_MS,
  canRestartUpdate,
  describeUpdateError,
  highestVersion,
  initialUpdateState,
  isNewerVersion,
  reduceUpdateState,
  updateErrorCode,
  type UpdateAction,
  type UpdateActionResult,
  type UpdateChannel,
  type UpdateSettings,
  type UpdateState,
} from "../../shared/updates.js";
import type { ManagedInstall } from "./package-manager.js";
import type { UpdateSettingsStorage } from "./settings-store.js";

/** Main-process update coordinator: schedules checks, downloads in the background and never restarts by itself. */

export interface UpdateUpdaterHandlers {
  readonly checking: () => void;
  readonly updateAvailable: (version: string) => void;
  readonly notAvailable: () => void;
  readonly progress: (percent: number) => void;
  readonly downloaded: (version: string) => void;
  readonly error: (error: unknown) => void;
}

export interface UpdateUpdater {
  configure(settings: UpdateSettings): void;
  on(handlers: UpdateUpdaterHandlers): void;
  check(): Promise<void>;
  quitAndInstall(): void;
}

export interface UpdateServiceOptions {
  readonly currentVersion: string;
  readonly packaged: boolean;
  readonly settingsStore: UpdateSettingsStorage;
  readonly detectManaged: () => ManagedInstall | undefined;
  readonly updater: UpdateUpdater;
  readonly fetchVersions: (channel: UpdateChannel, userAgent: string) => Promise<readonly string[]>;
  readonly sendState: (state: UpdateState) => void;
  readonly log: (line: string) => void;
  readonly now?: () => Date;
}

export class UpdateService {
  private state: UpdateState;
  private readonly managed: ManagedInstall | undefined;
  private inFlight: Promise<UpdateState> | undefined;
  private firstTimer: ReturnType<typeof setTimeout> | undefined;
  private intervalTimer: ReturnType<typeof setInterval> | undefined;
  private started = false;
  private readonly now: () => Date;

  constructor(private readonly options: UpdateServiceOptions) {
    this.now = options.now ?? (() => new Date());
    this.state = initialUpdateState(options.currentVersion, options.settingsStore.load());
    this.managed = options.detectManaged();
  }

  snapshot(): UpdateState {
    return this.state;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.options.updater.configure(this.state.settings);
    this.options.updater.on({
      checking: () => {
        if (this.state.phase !== "checking") {
          this.apply({ type: "check-started", at: this.nowIso() });
        }
      },
      updateAvailable: (version) => this.onUpdateAvailable(version),
      notAvailable: () => this.onNotAvailable(),
      progress: (percent) => this.apply({ type: "download-progress", progress: percent }),
      downloaded: (version) => this.onDownloaded(version),
      error: (error) => this.onError(error),
    });
    if (this.managed !== undefined) {
      this.log(`this install is managed by ${this.managed.manager}; showing its update command instead of self-updating`);
    }
    this.firstTimer = setTimeout(() => {
      if (this.state.settings.autoCheck) void this.checkNow();
    }, UPDATE_START_DELAY_MS);
    this.intervalTimer = setInterval(() => {
      if (this.state.settings.autoCheck) void this.checkNow();
    }, UPDATE_CHECK_INTERVAL_MS);
  }

  stop(): void {
    if (this.firstTimer !== undefined) clearTimeout(this.firstTimer);
    if (this.intervalTimer !== undefined) clearInterval(this.intervalTimer);
    this.firstTimer = undefined;
    this.intervalTimer = undefined;
  }

  setSettings(settings: UpdateSettings): UpdateState {
    try {
      this.options.settingsStore.save(settings);
    } catch (error) {
      this.log(`could not save settings (${updateErrorCode(error)})`);
    }
    this.apply({ type: "settings", settings });
    this.options.updater.configure(settings);
    this.log(
      `settings: automatic checks ${settings.autoCheck ? "on" : "off"}, ${settings.channel === "preview" ? "preview" : "stable"} channel`,
    );
    return this.state;
  }

  async checkNow(): Promise<UpdateState> {
    if (!this.options.packaged) {
      this.log("skipping update check because Ghosthands is not packaged");
      return this.state;
    }
    if (this.inFlight !== undefined) return this.inFlight;
    if (this.state.phase === "ready" || this.state.phase === "downloading") {
      return this.state;
    }
    const promise = this.runCheck();
    this.inFlight = promise;
    void promise.finally(() => {
      if (this.inFlight === promise) this.inFlight = undefined;
    });
    return promise;
  }

  restartToUpdate(): UpdateActionResult {
    if (this.state.managedBy !== undefined) {
      return { ok: false, error: "This install is updated by its package manager. Use the update command instead." };
    }
    if (!canRestartUpdate(this.state)) {
      return { ok: false, error: "No update is ready to install yet." };
    }
    this.log(`restarting to install version ${this.state.latestVersion ?? "unknown"}`);
    this.options.updater.quitAndInstall();
    return { ok: true };
  }

  private async runCheck(): Promise<UpdateState> {
    this.apply({ type: "check-started", at: this.nowIso() });
    this.log(`checking for updates on the ${this.state.settings.channel} channel`);
    if (this.managed !== undefined) {
      try {
        const versions = await this.options.fetchVersions(
          this.state.settings.channel,
          `Ghosthands/${this.options.currentVersion}`,
        );
        const latest = highestVersion(versions);
        if (latest !== undefined && isNewerVersion(latest, this.options.currentVersion)) {
          this.log(`version ${latest} is available for this ${this.managed.manager} install`);
          this.apply({
            type: "available",
            version: latest,
            managedBy: this.managed.manager,
            updateCommand: this.managed.updateCommand,
          });
        } else {
          this.log(`up to date (${this.options.currentVersion})`);
          this.apply({ type: "up-to-date" });
        }
      } catch (error) {
        this.log(`release check failed (${updateErrorCode(error)})`);
        this.apply({ type: "failed", error: describeUpdateError(error) });
      }
      return this.state;
    }
    try {
      await this.options.updater.check();
    } catch (error) {
      this.log(`update check failed (${updateErrorCode(error)})`);
      this.apply({ type: "failed", error: describeUpdateError(error) });
    }
    return this.state;
  }

  private onUpdateAvailable(version: string): void {
    this.log(`version ${version} is available; downloading in the background`);
    this.apply({ type: "downloading", version });
  }

  private onNotAvailable(): void {
    this.log(`up to date (${this.options.currentVersion})`);
    this.apply({ type: "up-to-date" });
  }

  private onDownloaded(version: string): void {
    this.log(`version ${version} is downloaded and ready to install`);
    this.apply({ type: "ready", version });
  }

  private onError(error: unknown): void {
    this.log(`update failed (${updateErrorCode(error)})`);
    this.apply({ type: "failed", error: describeUpdateError(error) });
  }

  private apply(action: UpdateAction): void {
    this.state = reduceUpdateState(this.state, action);
    this.options.sendState(this.state);
  }

  private log(message: string): void {
    this.options.log(`[updates] ${message}`);
  }

  private nowIso(): string {
    return this.now().toISOString();
  }
}
