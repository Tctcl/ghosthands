import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent, PermissionAnswer } from "../../shared/agents.js";
import type { AdbRunner } from "../adb.js";
import type { ScreenInput } from "../../shared/screen.js";
import { executeAction } from "../actions/execute.js";
import { AgentHub, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";
import { PermissionBroker } from "./permissions.js";
import { PermissionStore } from "./permission-store.js";
import {
  MAX_NOTIFICATION_OUTPUT_BYTES,
  NOTIFICATION_DUMP_TIMEOUT_MS,
  readPhoneNotifications,
  waitForPhoneNotification,
} from "./phone-notifications.js";
import type { PhoneNotification } from "../../shared/notifications.js";
import { listNotificationsInputSchema, waitForNotificationInputSchema } from "../../shared/actions/schemas.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const NONE = "List of devices attached\n";

function dumpOf(
  entries: readonly {
    readonly key: string;
    readonly pkg: string;
    readonly title: string;
    readonly text: string;
    readonly when: number;
    readonly updateMs?: number;
    readonly flags?: string;
  }[],
): string {
  const lines = ["  Notification List:"];
  for (const entry of entries) {
    const flags = entry.flags ?? "0";
    lines.push(
      `    NotificationRecord(0x1: pkg=${entry.pkg} user=UserHandle{0} importance=3 key=${entry.key}: Notification(channel=test flags=${flags}))`,
    );
    lines.push(`      opPkg=${entry.pkg}`);
    lines.push(`      flags=${flags}`);
    lines.push(`      key=${entry.key}`);
    lines.push("      notification=");
    lines.push(`            when=${entry.when}/${entry.when}`);
    lines.push("            extras={");
    lines.push(`                android.title=String (${entry.title})`);
    lines.push(`                android.text=String (${entry.text})`);
    lines.push("                android.bigText=null");
    lines.push("            }");
    lines.push(`      mUpdateTimeMs=${entry.updateMs ?? entry.when}`);
  }
  return `${lines.join("\n")}\n`;
}

function setup(
  options: {
    readonly allow?: boolean;
    readonly answer?: PermissionAnswer;
    readonly dump?: string;
    readonly error?: unknown;
  } = {},
) {
  const events: AgentsEvent[] = [];
  const log: string[] = [];
  let devices = DEVICES;
  let dump = options.dump ?? dumpOf([]);
  let adbError: unknown = options.error;
  let time = 1_000_000;
  let sleepHook: ((ms: number) => void) | undefined;
  let sleeps: number[] = [];
  let notificationCalls = 0;
  const inputs: ScreenInput[] = [];

  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(devices);
    if (args.includes("notification")) {
      notificationCalls += 1;
      if (adbError !== undefined) throw adbError;
      return Buffer.from(dump);
    }
    return Buffer.from("");
  });
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => ({ width: 1080, height: 2400 }),
    waitRunning: async () => undefined,
    input: (_serial, input) => inputs.push(input),
    startApp: () => undefined,
    wake: () => undefined,
    pasteText: () => undefined,
  };
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    tokenStored: () => "plain",
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, options.answer ?? options.allow ?? true);
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 1280,
    sleep: async (ms) => {
      sleeps.push(ms);
      time += ms;
      sleepHook?.(ms);
    },
    now: () => new Date(time),
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return {
    hub,
    agent,
    events,
    log,
    runAdb,
    sleeps: () => sleeps,
    notificationCalls: () => notificationCalls,
    setDevices: (value: string) => {
      devices = value;
    },
    setDump: (value: string) => {
      dump = value;
    },
    setError: (value: unknown) => {
      adbError = value;
    },
    onSleep: (hook: (ms: number) => void) => {
      sleepHook = hook;
    },
    clearSleeps: () => {
      sleeps = [];
    },
  };
}

function serialized(fixture: ReturnType<typeof setup>): string {
  return `${JSON.stringify(fixture.events)}\n${fixture.log.join("\n")}`;
}

async function failureOf(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Error) return error;
    throw error;
  }
  throw new Error("Expected the call to reject.");
}

const SECRET_TITLE = "Private chat from Sam";
const SECRET_TEXT = "Your login code is 482913";

describe("reading phone notifications", () => {
  it("calls dumpsys notification --noredact with a timeout and output limit", async () => {
    const runAdb = vi.fn<AdbRunner>(async () =>
      Buffer.from(
        dumpOf([
          {
            key: "0|com.example.chat|1|msg|100",
            pkg: "com.example.chat",
            title: SECRET_TITLE,
            text: SECRET_TEXT,
            when: 1700000000000,
          },
        ]),
      ),
    );
    const result = await readPhoneNotifications(runAdb, "SERIAL1");
    expect(runAdb).toHaveBeenCalledWith(["-s", "SERIAL1", "shell", "dumpsys", "notification", "--noredact"], {
      timeoutMs: NOTIFICATION_DUMP_TIMEOUT_MS,
      maxBuffer: MAX_NOTIFICATION_OUTPUT_BYTES,
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ package: "com.example.chat", title: SECRET_TITLE, text: SECRET_TEXT });
  });

  it("rejects too much adb output without including its content in the error", async () => {
    const secret = "SECRET_OUTPUT_CONTENT";
    const output = Buffer.from(secret + "x".repeat(MAX_NOTIFICATION_OUTPUT_BYTES));
    const runAdb = vi.fn<AdbRunner>(async () => output);
    await expect(readPhoneNotifications(runAdb, "SERIAL1")).rejects.toThrow(/too large/);
    expect((await failureOf(readPhoneNotifications(runAdb, "SERIAL1"))).message).not.toContain(secret);
  });

  it("explains an unsupported --noredact option and a timeout with safe messages", async () => {
    const unsupported = vi.fn<AdbRunner>(async () => Buffer.from("Unknown option: --noredact\nandroid.title=String (SECRET)"));
    await expect(readPhoneNotifications(unsupported, "SERIAL1")).rejects.toThrow(/does not support reading notifications/);
    expect((await failureOf(readPhoneNotifications(unsupported, "SERIAL1"))).message).not.toContain("SECRET");

    const timedOut = vi.fn<AdbRunner>(async () => {
      throw new Error("adb timed out after 5000 ms. SECRET");
    });
    await expect(readPhoneNotifications(timedOut, "SERIAL1")).rejects.toThrow(/took too long/);
    expect((await failureOf(readPhoneNotifications(timedOut, "SERIAL1"))).message).not.toContain("SECRET");

    const failed = vi.fn<AdbRunner>(async () => {
      throw new Error("adb failed with SECRET content");
    });
    await expect(readPhoneNotifications(failed, "SERIAL1")).rejects.toThrow(/Could not read notifications/);
    expect((await failureOf(readPhoneNotifications(failed, "SERIAL1"))).message).not.toContain("SECRET");
  });

  it("polls about once a second without overlapping reads and times out normally", async () => {
    let active = 0;
    let maxActive = 0;
    let reads = 0;
    let time = 0;
    const sleeps: number[] = [];
    const existing: PhoneNotification = {
      key: "0|com.example.chat|1|msg|100",
      package: "com.example.chat",
      title: SECRET_TITLE,
      text: SECRET_TEXT,
      time: new Date(1700000000000).toISOString(),
      ongoing: false,
    };
    const result = await waitForPhoneNotification({
      timeoutMs: 3000,
      now: () => time,
      sleep: async (ms) => {
        sleeps.push(ms);
        time += ms;
      },
      read: async () => {
        reads += 1;
        active += 1;
        maxActive = Math.max(maxActive, active);
        await Promise.resolve();
        await Promise.resolve();
        active -= 1;
        return [{ notification: existing, updatedMs: 1700000000000 }];
      },
      assertAvailable: () => undefined,
    });
    expect(result).toEqual({ found: false });
    expect(reads).toBe(4);
    expect(sleeps).toEqual([1000, 1000, 1000]);
    expect(maxActive).toBe(1);
  });
});

describe("notification permissions", () => {
  it("keeps notifications separate from view and control grants", () => {
    const file = {
      text: undefined as string | undefined,
      read: () => file.text,
      write: (text: string) => {
        file.text = text;
      },
    };
    const store = new PermissionStore(file, () => new Date("2026-12-23T10:00:00.000Z"));
    store.grant("ci", "SERIAL1", "Pixel 8", "control");
    expect(store.allows("ci", "SERIAL1", "view")).toBe(true);
    expect(store.allows("ci", "SERIAL1", "notifications")).toBe(false);
    store.grant("ci", "SERIAL1", "Pixel 8", "notifications");
    const loaded = new PermissionStore(file, () => new Date("2026-12-23T10:00:00.000Z"));
    expect(loaded.allows("ci", "SERIAL1", "notifications")).toBe(true);
    expect(loaded.allows("other", "SERIAL1", "notifications")).toBe(false);
  });

  it("asks the permission broker separately for notifications after control", async () => {
    const asked: string[] = [];
    const broker = new PermissionBroker(async (request) => {
      asked.push(request.capability);
      return "allow";
    });
    const base = { agentId: "a", serial: "SERIAL1" };
    expect(await broker.check({ ...base, capability: "control" })).toBe("allow");
    expect(await broker.check({ ...base, capability: "view" })).toBe("allow");
    expect(await broker.check({ ...base, capability: "notifications" })).toBe("allow");
    expect(asked).toEqual(["control", "notifications"]);
  });
});

describe("notifications through the hub", () => {
  it("lists notifications behind the notifications permission and logs only a count", async () => {
    const fixture = setup({
      dump: dumpOf([
        {
          key: "0|com.example.chat|2|msg|100",
          pkg: "com.example.chat",
          title: SECRET_TITLE,
          text: SECRET_TEXT,
          when: 1700000003000,
        },
        {
          key: "0|com.example.other|1|msg|101",
          pkg: "com.example.other",
          title: "Other secret",
          text: "Other body 555111",
          when: 1700000002000,
        },
        {
          key: "0|com.example.chat|1|msg|100",
          pkg: "com.example.chat",
          title: "Older secret chat",
          text: "Older body 111222",
          when: 1700000001000,
        },
      ]),
    });

    const listed = (await executeAction({ hub: fixture.hub, agent: fixture.agent }, "list_notifications", {})) as {
      readonly notifications: readonly PhoneNotification[];
    };
    expect(listed.notifications).toHaveLength(3);
    expect(listed.notifications[0]).toMatchObject({
      key: "0|com.example.chat|2|msg|100",
      package: "com.example.chat",
      title: SECRET_TITLE,
      text: SECRET_TEXT,
    });
    expect(fixture.events.some((event) => event.kind === "permission" && event.prompt.capability === "notifications")).toBe(
      true,
    );
    expect(JSON.parse(fixture.log.at(-1) ?? "{}")).toMatchObject({
      tool: "list_notifications",
      summary: "read 3 notifications",
      ok: true,
    });
    expect(serialized(fixture)).not.toContain(SECRET_TITLE);
    expect(serialized(fixture)).not.toContain(SECRET_TEXT);
    expect(serialized(fixture)).not.toContain("Other secret");
    expect(serialized(fixture)).not.toContain("Older secret chat");

    const limited = (await executeAction(
      { hub: fixture.hub, agent: fixture.agent },
      "list_notifications",
      { package: "com.example.chat", limit: "1" },
    )) as { readonly notifications: readonly PhoneNotification[] };
    expect(limited.notifications).toHaveLength(1);
    expect(limited.notifications[0]?.key).toBe("0|com.example.chat|2|msg|100");
    expect(JSON.parse(fixture.log.at(-1) ?? "{}")).toMatchObject({
      tool: "list_notifications",
      summary: "read 1 notification",
      ok: true,
    });
    expect(fixture.events.filter((event) => event.kind === "permission")).toHaveLength(1);
    expect(serialized(fixture)).not.toContain(SECRET_TEXT);
  });

  it("waits for a new notification after the start and logs only that it found one", async () => {
    const existing = {
      key: "0|com.example.old|1|msg|100",
      pkg: "com.example.old",
      title: "Existing title",
      text: "Existing secret 101010",
      when: 1700000000000,
    };
    const fixture = setup({ dump: dumpOf([existing]) });
    fixture.onSleep(() => {
      fixture.setDump(
        dumpOf([
          {
            key: "0|com.example.chat|2|msg|100",
            pkg: "com.example.chat",
            title: "Login code",
            text: "New code 999888",
            when: 1700000005000,
          },
          existing,
        ]),
      );
    });

    const result = await executeAction({ hub: fixture.hub, agent: fixture.agent }, "wait_for_notification", {
      package: "com.example.chat",
      contains: "LOGIN",
      timeout_ms: 3000,
    });
    expect(result).toMatchObject({
      found: true,
      notification: {
        key: "0|com.example.chat|2|msg|100",
        package: "com.example.chat",
        title: "Login code",
        text: "New code 999888",
        ongoing: false,
      },
    });
    expect(JSON.parse(fixture.log.at(-1) ?? "{}")).toMatchObject({
      tool: "wait_for_notification",
      summary: "found a notification",
      ok: true,
    });
    expect(serialized(fixture)).not.toContain("999888");
    expect(serialized(fixture)).not.toContain("Login code");
    expect(serialized(fixture)).not.toContain("Existing secret");
  });

  it("finds a notification whose key is updated during the wait", async () => {
    const key = "0|com.example.chat|1|msg|100";
    const fixture = setup({
      dump: dumpOf([
        {
          key,
          pkg: "com.example.chat",
          title: "Chat",
          text: "Old message 123",
          when: 1700000000000,
        },
      ]),
    });
    fixture.onSleep(() => {
      fixture.setDump(
        dumpOf([
          {
            key,
            pkg: "com.example.chat",
            title: "Chat",
            text: "New message 456",
            when: 1700000002000,
          },
        ]),
      );
    });
    const result = await executeAction({ hub: fixture.hub, agent: fixture.agent }, "wait_for_notification", {
      contains: "new message",
      timeout_ms: 3000,
    });
    expect(result).toMatchObject({
      found: true,
      notification: { key, text: "New message 456", time: new Date(1700000002000).toISOString() },
    });
    expect(serialized(fixture)).not.toContain("New message");
    expect(serialized(fixture)).not.toContain("Old message");
  });

  it("finds an updated notification even when its visible fields stay the same", async () => {
    const key = "0|com.example.chat|1|msg|100";
    const fixture = setup({
      dump: dumpOf([
        {
          key,
          pkg: "com.example.chat",
          title: "Chat",
          text: "Same message 789",
          when: 1700000000000,
          updateMs: 1700000000000,
        },
      ]),
    });
    fixture.onSleep(() => {
      fixture.setDump(
        dumpOf([
          {
            key,
            pkg: "com.example.chat",
            title: "Chat",
            text: "Same message 789",
            when: 1700000000000,
            updateMs: 1700000001000,
          },
        ]),
      );
    });
    const result = await executeAction({ hub: fixture.hub, agent: fixture.agent }, "wait_for_notification", {
      contains: "same message",
      timeout_ms: 3000,
    });
    expect(result).toMatchObject({
      found: true,
      notification: { key, title: "Chat", text: "Same message 789", time: new Date(1700000000000).toISOString() },
    });
    expect(serialized(fixture)).not.toContain("Same message");
  });

  it("ignores an unchanged matching notification and returns found false on timeout", async () => {
    const fixture = setup({
      dump: dumpOf([
        {
          key: "0|com.example.chat|1|msg|100",
          pkg: "com.example.chat",
          title: SECRET_TITLE,
          text: SECRET_TEXT,
          when: 1700000000000,
        },
      ]),
    });
    const result = await executeAction({ hub: fixture.hub, agent: fixture.agent }, "wait_for_notification", {
      contains: "login",
      timeout_ms: 2000,
    });
    expect(result).toEqual({ found: false });
    expect(JSON.parse(fixture.log.at(-1) ?? "{}")).toMatchObject({
      tool: "wait_for_notification",
      summary: "waited for a notification",
      ok: true,
    });
    expect(fixture.sleeps()).toEqual([1000, 1000]);
    expect(fixture.notificationCalls()).toBe(3);
    expect(serialized(fixture)).not.toContain(SECRET_TITLE);
    expect(serialized(fixture)).not.toContain(SECRET_TEXT);
  });

  it("ends the wait at once when all agents are paused", async () => {
    const fixture = setup({
      dump: dumpOf([
        {
          key: "0|com.example.chat|1|msg|100",
          pkg: "com.example.chat",
          title: SECRET_TITLE,
          text: SECRET_TEXT,
          when: 1700000000000,
        },
      ]),
    });
    fixture.onSleep(() => fixture.hub.setPaused(true));
    await expect(
      executeAction({ hub: fixture.hub, agent: fixture.agent }, "wait_for_notification", { timeout_ms: 5000 }),
    ).rejects.toThrow(/paused all agents/);
    expect(JSON.parse(fixture.log.at(-1) ?? "{}")).toMatchObject({
      tool: "wait_for_notification",
      summary: "waited for a notification",
      ok: false,
    });
    expect(serialized(fixture)).not.toContain(SECRET_TITLE);
    expect(serialized(fixture)).not.toContain(SECRET_TEXT);
  });

  it("ends the wait when the device disconnects", async () => {
    const fixture = setup({
      dump: dumpOf([
        {
          key: "0|com.example.chat|1|msg|100",
          pkg: "com.example.chat",
          title: SECRET_TITLE,
          text: SECRET_TEXT,
          when: 1700000000000,
        },
      ]),
    });
    fixture.onSleep(() => fixture.setDevices(NONE));
    await expect(
      executeAction({ hub: fixture.hub, agent: fixture.agent }, "wait_for_notification", { timeout_ms: 5000 }),
    ).rejects.toThrow(/No device SERIAL1/);
    expect(JSON.parse(fixture.log.at(-1) ?? "{}")).toMatchObject({
      tool: "wait_for_notification",
      summary: "waited for a notification",
      ok: false,
    });
    expect(serialized(fixture)).not.toContain(SECRET_TITLE);
    expect(serialized(fixture)).not.toContain(SECRET_TEXT);
  });

  it("never logs raw adb output or notification content when a read fails", async () => {
    const fixture = setup();
    fixture.setDump(`Unknown option: --noredact\nandroid.title=String (${SECRET_TITLE})\nandroid.text=String (${SECRET_TEXT})`);
    await expect(
      executeAction({ hub: fixture.hub, agent: fixture.agent }, "list_notifications", {}),
    ).rejects.toThrow(/does not support reading notifications/);
    const unsupportedMessage = (await failureOf(
      executeAction({ hub: fixture.hub, agent: fixture.agent }, "list_notifications", {}),
    )).message;
    expect(unsupportedMessage).not.toContain(SECRET_TITLE);
    expect(unsupportedMessage).not.toContain(SECRET_TEXT);
    expect(JSON.parse(fixture.log.at(-1) ?? "{}")).toMatchObject({
      tool: "list_notifications",
      ok: false,
    });
    expect(serialized(fixture)).not.toContain(SECRET_TITLE);
    expect(serialized(fixture)).not.toContain(SECRET_TEXT);

    fixture.setError(new Error(`adb failed with output: ${SECRET_TITLE} ${SECRET_TEXT}`));
    await expect(
      executeAction({ hub: fixture.hub, agent: fixture.agent }, "list_notifications", {}),
    ).rejects.toThrow(/Could not read notifications/);
    const failedMessage = (await failureOf(
      executeAction({ hub: fixture.hub, agent: fixture.agent }, "list_notifications", {}),
    )).message;
    expect(failedMessage).not.toContain(SECRET_TITLE);
    expect(failedMessage).not.toContain(SECRET_TEXT);
    expect(serialized(fixture)).not.toContain(SECRET_TITLE);
    expect(serialized(fixture)).not.toContain(SECRET_TEXT);
  });
});

describe("notification action validation", () => {
  it("rejects limits outside 1 to 50, bad packages and contains longer than 100 characters", () => {
    expect(listNotificationsInputSchema.safeParse({ limit: 50 }).success).toBe(true);
    expect(listNotificationsInputSchema.safeParse({ limit: "20" }).success).toBe(true);
    for (const input of [{ limit: 0 }, { limit: 51 }, { limit: "051" }, { package: "not a package" }, { extra: true }]) {
      expect(listNotificationsInputSchema.safeParse(input).success).toBe(false);
    }
    expect(waitForNotificationInputSchema.parse({}).timeout_ms).toBe(30_000);
    expect(waitForNotificationInputSchema.safeParse({ contains: "x".repeat(100) }).success).toBe(true);
    for (const input of [
      { contains: "" },
      { contains: "x".repeat(101) },
      { timeout_ms: 999 },
      { timeout_ms: 50_001 },
      { timeout_ms: 1500.5 },
      { package: "not a package" },
      { extra: true },
    ]) {
      expect(waitForNotificationInputSchema.safeParse(input).success).toBe(false);
    }
  });
});
