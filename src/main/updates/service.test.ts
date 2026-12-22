import { describe, expect, it } from "vitest";
import { updateCommandFor, type UpdateSettings, type UpdateState } from "../../shared/updates.js";
import type { ManagedInstall } from "./package-manager.js";
import { UpdateService, type UpdateUpdater, type UpdateUpdaterHandlers } from "./service.js";
import type { UpdateSettingsStorage } from "./settings-store.js";

class FakeSettingsStore implements UpdateSettingsStorage {
  saved: UpdateSettings | undefined;

  constructor(private current: UpdateSettings) {}

  load(): UpdateSettings {
    return this.current;
  }

  save(settings: UpdateSettings): void {
    this.current = settings;
    this.saved = settings;
  }
}

class FakeUpdater implements UpdateUpdater {
  readonly configured: UpdateSettings[] = [];
  handlers: UpdateUpdaterHandlers | undefined;
  checked = 0;
  quit = 0;
  onCheck: (handlers: UpdateUpdaterHandlers) => void = () => undefined;

  configure(settings: UpdateSettings): void {
    this.configured.push(settings);
  }

  on(handlers: UpdateUpdaterHandlers): void {
    this.handlers = handlers;
  }

  async check(): Promise<void> {
    this.checked += 1;
    const handlers = this.handlers;
    if (handlers !== undefined) this.onCheck(handlers);
  }

  quitAndInstall(): void {
    this.quit += 1;
  }
}

function makeService(options: {
  packaged?: boolean;
  managed?: ManagedInstall;
  settings?: UpdateSettings;
  versions?: readonly string[];
} = {}) {
  const store = new FakeSettingsStore(options.settings ?? { autoCheck: true, channel: "stable" });
  const updater = new FakeUpdater();
  const states: UpdateState[] = [];
  const logs: string[] = [];
  let fetched = 0;
  const service = new UpdateService({
    currentVersion: "1.0.0",
    packaged: options.packaged ?? true,
    settingsStore: store,
    detectManaged: () => options.managed,
    updater,
    fetchVersions: async () => {
      fetched += 1;
      return options.versions ?? [];
    },
    sendState: (state) => states.push(state),
    log: (line) => logs.push(line),
    now: () => new Date("2026-12-22T12:00:00.000Z"),
  });
  return { service, store, updater, states, logs, fetched: () => fetched };
}

describe("UpdateService", () => {
  it("checks automatically in the background, downloads and waits for the user to restart", async () => {
    const { service, updater, states } = makeService();
    updater.onCheck = (handlers) => {
      handlers.updateAvailable("1.1.0");
      handlers.progress(50);
      handlers.downloaded("1.1.0");
    };
    service.start();
    service.stop();

    expect(updater.configured).toEqual([{ autoCheck: true, channel: "stable" }]);
    const result = await service.checkNow();
    expect(updater.checked).toBe(1);
    expect(result.phase).toBe("ready");
    expect(result.latestVersion).toBe("1.1.0");
    expect(result.progress).toBe(100);
    expect(states.some((state) => state.phase === "downloading")).toBe(true);
    expect(updater.quit).toBe(0);

    const restart = service.restartToUpdate();
    expect(restart).toEqual({ ok: true });
    expect(updater.quit).toBe(1);
  });

  it("does not start a second check while a download is ready", async () => {
    const { service, updater } = makeService();
    updater.onCheck = (handlers) => handlers.downloaded("1.1.0");
    service.start();
    service.stop();
    await service.checkNow();
    await service.checkNow();
    expect(updater.checked).toBe(1);
  });

  it("only shows the command for a package-manager install instead of self-updating", async () => {
    const managed: ManagedInstall = { manager: "deb", updateCommand: updateCommandFor("deb") };
    const { service, updater, fetched } = makeService({
      managed,
      versions: ["1.0.0", "1.2.0", "1.1.0"],
    });
    service.start();
    service.stop();

    const result = await service.checkNow();
    expect(fetched()).toBe(1);
    expect(updater.checked).toBe(0);
    expect(result.phase).toBe("available");
    expect(result.latestVersion).toBe("1.2.0");
    expect(result.managedBy).toBe("deb");
    expect(result.updateCommand).toBe("sudo apt update && sudo apt install --only-upgrade ghosthands");
    expect(service.restartToUpdate()).toEqual({
      ok: false,
      error: "This install is updated by its package manager. Use the update command instead.",
    });
    expect(updater.quit).toBe(0);
  });

  it("reports up to date for a managed install at the latest version", async () => {
    const { service } = makeService({
      managed: { manager: "scoop", updateCommand: updateCommandFor("scoop") },
      versions: ["1.0.0"],
    });
    service.start();
    service.stop();
    const result = await service.checkNow();
    expect(result.phase).toBe("up-to-date");
    expect(result.currentVersion).toBe("1.0.0");
  });

  it("saves settings and configures the updater channel", () => {
    const { service, store, updater } = makeService();
    service.start();
    service.stop();
    const next: UpdateSettings = { autoCheck: false, channel: "preview" };
    const result = service.setSettings(next);
    expect(store.saved).toEqual(next);
    expect(result.settings).toEqual(next);
    expect(updater.configured.at(-1)).toEqual(next);
  });

  it("skips checks when Ghosthands is not packaged", async () => {
    const { service, updater, fetched, logs } = makeService({ packaged: false });
    service.start();
    service.stop();
    const result = await service.checkNow();
    expect(result.phase).toBe("idle");
    expect(updater.checked).toBe(0);
    expect(fetched()).toBe(0);
    expect(logs.some((line) => line.includes("not packaged"))).toBe(true);
  });

  it("turns updater errors into a safe state and stderr code", async () => {
    const { service, updater, logs } = makeService();
    updater.onCheck = (handlers) => handlers.error({ code: "ENOTFOUND", message: "C:\\Users\\me\\secret" });
    service.start();
    service.stop();
    const result = await service.checkNow();
    expect(result.phase).toBe("error");
    expect(result.error).toBe("Could not reach GitHub. Check your internet connection and try again.");
    expect(logs.join("\n")).toContain("ENOTFOUND");
    expect(logs.join("\n")).not.toContain("secret");
  });
});
