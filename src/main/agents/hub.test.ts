import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, AsyncMutex, summarize, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";

function setup(options: { running?: boolean; devices?: string; allow?: boolean; tokenStored?: "encrypted" | "plain" } = {}) {
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  const pasted: Array<{ serial: string; text: string }> = [];
  let running = options.running ?? true;
  const screens: ScreenControl = {
    isRunning: () => running,
    size: () => (running ? { width: 1080, height: 2400 } : undefined),
    waitRunning: async () => {
      running = true;
    },
    input: (_serial, input) => inputs.push(input),
    startApp: vi.fn<(serial: string, name: string) => void>(),
    pasteText: (serial, value) => {
      pasted.push({ serial, text: value });
    },
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => Buffer.from(args[0] === "devices" ? (options.devices ?? DEVICES) : ""));
  const log: string[] = [];
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    tokenStored: () => options.tokenStored ?? "plain",
    send: (event) => {
      events.push(event);
      // Answer permission prompts and screenshot requests like the window would.
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, options.allow ?? true);
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 1280,
    sleep: async () => undefined,
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return { hub, agent, events, inputs, log, screens, pasted };
}

describe("AsyncMutex", () => {
  it("runs work one at a time in call order", async () => {
    const mutex = new AsyncMutex();
    const order: string[] = [];
    const first = mutex.run(async () => {
      order.push("first start");
      await Promise.resolve();
      order.push("first end");
      return 1;
    });
    const second = mutex.run(async () => {
      order.push("second start");
      order.push("second end");
      return 2;
    });
    await expect(Promise.all([first, second])).resolves.toEqual([1, 2]);
    expect(order).toEqual(["first start", "first end", "second start", "second end"]);
  });

  it("releases the lock when work throws", async () => {
    const mutex = new AsyncMutex();
    const failed = mutex.run(async () => {
      throw new Error("boom");
    });
    const next = mutex.run(async () => "ok");
    await expect(failed).rejects.toThrow("boom");
    await expect(next).resolves.toBe("ok");
  });
});

describe("summarize", () => {
  it("describes actions without typed text", () => {
    expect(summarize("tap", { x: 1, y: 2 })).toBe("tapped at (1, 2)");
    expect(summarize("type_text", { text: "secret password" })).toBe("typed 15 characters");
    expect(summarize("type_text", { text: "a" })).toBe("typed 1 character");
    expect(summarize("key", { key: "back" })).toBe("pressed back");
    expect(summarize("clear_text", {})).toBe("cleared the focused field");
  });
});

describe("AgentHub sessions", () => {
  it("names sessions from the client, suffixes duplicates and assigns slots", () => {
    const { hub, agent } = setup();
    expect(agent.nickname).toBe("claude-code");
    expect(agent.slot).toBe(1);
    const second = hub.openSession(createSession("session-2"), "Claude Code");
    expect(second.nickname).toBe("claude-code-2");
    expect(second.slot).toBe(2);
    const third = hub.openSession(createSession("session-3"), undefined);
    expect(third.nickname).toBe("agent");
    expect(third.slot).toBe(3);
    expect(hub.state().connected).toEqual([
      { nickname: "claude-code", slot: 1 },
      { nickname: "claude-code-2", slot: 2 },
      { nickname: "agent", slot: 3 },
    ]);
  });

  it("renames a session with a slug, appends -2 for a live duplicate and keeps slots stable", () => {
    const { hub, agent } = setup();
    const other = hub.openSession(createSession("session-2"), "other-agent");
    hub.setNickname(agent, "My Agent");
    expect(agent.nickname).toBe("my-agent");
    expect(agent.slot).toBe(1);
    hub.setNickname(other, "My Agent");
    expect(other.nickname).toBe("my-agent-2");
    expect(hub.state().connected).toEqual([
      { nickname: "my-agent", slot: 1 },
      { nickname: "my-agent-2", slot: 2 },
    ]);
  });

  it("frees a nickname, a slot and permissions when a session closes", async () => {
    const { hub, agent, log } = setup();
    const other = hub.openSession(createSession("session-2"), "other-agent");
    hub.closeSession(other);
    expect(hub.state().connected).toEqual([{ nickname: "claude-code", slot: 1 }]);
    const next = hub.openSession(createSession("session-3"), "other-agent");
    expect(next.nickname).toBe("other-agent");
    expect(next.slot).toBe(2);
    await hub.tap(agent, undefined, { x: 10, y: 10 });
    expect(hub.state().tokenStored).toBe("plain");
    expect(log).toHaveLength(1);
  });

  it("uses the new nickname in activity, cursors and permission prompts", async () => {
    const { hub, agent, events, log } = setup();
    hub.setNickname(agent, "navigator");
    await hub.tap(agent, undefined, { x: 288, y: 640 });
    expect(events.some((e) => e.kind === "permission" && e.prompt.agentName === "navigator")).toBe(true);
    expect(events.some((e) => e.kind === "action" && e.action.agentName === "navigator")).toBe(true);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({ agentName: "navigator" });
  });

  it("reports how the token is stored", () => {
    const { hub } = setup({ tokenStored: "encrypted" });
    expect(hub.state().tokenStored).toBe("encrypted");
  });
});

describe("AgentHub", () => {
  it("maps a tap from screenshot to video pixels, draws the cursor and logs it", async () => {
    const { hub, agent, events, inputs, log } = setup();
    await hub.tap(agent, undefined, { x: 288, y: 640 });
    expect(inputs).toEqual([
      { kind: "touch", action: "down", x: 540, y: 1200, pointerId: 1 },
      { kind: "touch", action: "up", x: 540, y: 1200, pointerId: 1 },
    ]);
    expect(events.some((e) => e.kind === "permission" && e.prompt.capability === "control")).toBe(true);
    expect(events.some((e) => e.kind === "action" && e.action.kind === "tap")).toBe(true);
    expect(log).toHaveLength(1);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({ agentName: "claude-code", summary: "tapped at (288, 640)", ok: true });
  });

  it("injects plain ASCII text", async () => {
    const { hub, agent, inputs, pasted } = setup();
    await hub.typeText(agent, undefined, "hello 123");
    expect(inputs).toEqual([{ kind: "text", text: "hello 123" }]);
    expect(pasted).toEqual([]);
  });

  it("pastes text with emoji or non-ASCII characters through the clipboard", async () => {
    const { hub, agent, inputs, pasted } = setup();
    await hub.typeText(agent, undefined, "héllo 😀");
    expect(pasted).toEqual([{ serial: "SERIAL1", text: "héllo 😀" }]);
    expect(inputs).toEqual([]);
  });

  it("clears the focused field with Ctrl+A then delete", async () => {
    const { hub, agent, inputs, log } = setup();
    await hub.clearText(agent, undefined);
    expect(inputs).toEqual([
      { kind: "key", keycode: 29, ctrl: true },
      { kind: "key", keycode: 67, ctrl: false },
    ]);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({ summary: "cleared the focused field", ok: true });
  });

  it("never logs typed text", async () => {
    const { hub, agent, log, events } = setup();
    await hub.typeText(agent, undefined, "hunter2");
    await hub.typeText(agent, undefined, "héllo 😀");
    const visible = JSON.stringify(events.filter((e) => e.kind !== "permission"));
    expect(log.join("")).not.toContain("hunter2");
    expect(log.join("")).not.toContain("héllo 😀");
    expect(visible).not.toContain("hunter2");
    expect(visible).not.toContain("héllo 😀");
  });

  it("refuses everything while paused", async () => {
    const { hub, agent, inputs } = setup();
    hub.setPaused(true);
    await expect(hub.tap(agent, undefined, { x: 1, y: 1 })).rejects.toThrow(/paused/);
    expect(inputs).toEqual([]);
  });

  it("refuses when the user denies", async () => {
    const { hub, agent, inputs } = setup({ allow: false });
    await expect(hub.tap(agent, undefined, { x: 1, y: 1 })).rejects.toThrow(/did not allow claude-code to control Pixel 8/);
    expect(inputs).toEqual([]);
  });

  it("rejects points outside the screenshot", async () => {
    const { hub, agent } = setup();
    await expect(hub.tap(agent, undefined, { x: 576, y: 10 })).rejects.toThrow(/outside the screen, which is 576x1280/);
  });

  it("opens the screen in the window before a screenshot", async () => {
    const { hub, agent, events } = setup({ running: false });
    const shot = await hub.screenshot(agent, undefined);
    expect(events.some((e) => e.kind === "openScreen" && e.serial === "SERIAL1")).toBe(true);
    expect(shot.size).toEqual({ width: 576, height: 1280 });
    expect(shot.jpeg).toEqual(new Uint8Array([0xff, 0xd8]));
  });

  it("asks for a serial when several devices are ready", async () => {
    const { hub, agent } = setup({ devices: `${DEVICES}SERIAL2  device model:Pixel_9\n` });
    await expect(hub.tap(agent, undefined, { x: 1, y: 1 })).rejects.toThrow(/Several devices.*Pass a serial/);
  });

  it("swipes along a path from down to up", async () => {
    const { hub, agent, inputs } = setup();
    await hub.swipe(agent, undefined, { x: 0, y: 1000 }, { x: 0, y: 200 }, 64);
    expect(inputs[0]).toMatchObject({ action: "down" });
    expect(inputs.at(-1)).toMatchObject({ action: "up" });
    expect(inputs.slice(1, -1).every((i) => i.kind === "touch" && i.action === "move")).toBe(true);
  });

  it("serializes concurrent taps on one device and gives each agent its slot as pointer id", async () => {
    const { hub, agent, inputs } = setup();
    const other = hub.openSession(createSession("session-2"), "other-agent");
    await Promise.all([
      hub.tap(agent, undefined, { x: 100, y: 100 }),
      hub.tap(other, undefined, { x: 200, y: 200 }),
    ]);
    expect(inputs).toHaveLength(4);
    const touches = inputs.filter((input) => input.kind === "touch");
    expect(touches).toHaveLength(4);
    // Each tap goes down and back up before the next one starts.
    const [firstDown, firstUp, secondDown, secondUp] = touches;
    expect(firstDown).toMatchObject({ action: "down" });
    expect(firstUp).toMatchObject({ action: "up" });
    expect(secondDown).toMatchObject({ action: "down" });
    expect(secondUp).toMatchObject({ action: "up" });
    expect(firstDown).toMatchObject({ x: firstUp?.x, y: firstUp?.y, pointerId: firstUp?.pointerId });
    expect(secondDown).toMatchObject({ x: secondUp?.x, y: secondUp?.y, pointerId: secondUp?.pointerId });
    expect(new Set(touches.map((touch) => touch.pointerId))).toEqual(new Set([1, 2]));
  });
});
