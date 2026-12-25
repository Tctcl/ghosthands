import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent, PermissionPrompt } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";

const SIZE = { width: 1000, height: 2000 };
const screenWith = (label: string, top = 1000): string =>
  `<hierarchy><node text="" class="android.widget.FrameLayout" package="com.shop" clickable="false" enabled="true" bounds="[0,0][1000,2000]"/>` +
  `<node text="${label}" class="android.widget.Button" package="com.shop" clickable="true" enabled="true" bounds="[100,${top}][900,${top + 100}]"/></hierarchy>`;

/** `answer` decides what the user clicks; undefined means nobody is there. */
function setup(answer: (prompt: PermissionPrompt) => "allow" | "deny" | undefined, waitMs = 20) {
  const phone: { xml: string; next: string[] } = { xml: screenWith("Buy now"), next: [] };
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  let time = Date.parse("2026-01-01T00:00:00Z");
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => SIZE,
    waitRunning: async () => undefined,
    input: (_serial, input) => inputs.push(input),
    startApp: () => undefined,
    wake: () => undefined,
    pasteText: () => undefined,
  };
  const hub = new AgentHub({
    screens,
    runAdb: vi.fn<AdbRunner>(async (args) => {
      if (args[0] === "devices") return Buffer.from("List of devices attached\nS1  device model:Pixel_8\n");
      if (args.includes("power")) return Buffer.from("  mWakefulness=Awake\n");
      return Buffer.from("");
    }),
    reader: { read: async () => ({ xml: phone.next.shift() ?? phone.xml, size: SIZE, events: 1 }), stop: async () => undefined, running: () => true },
    port: 47110,
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") {
        const reply = event.prompt.tap === undefined ? "allow" : answer(event.prompt);
        if (reply !== undefined) queueMicrotask(() => hub.answerPermission(event.prompt.id, reply));
      }
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
    },
    appendLog: () => undefined,
    screenshotMaxSide: 2000,
    sleep: async () => undefined,
    now: () => new Date(time),
    userClickWaitMs: waitMs,
  });
  const agent = hub.openSession(createSession("session-1"), "codex");
  const asked = (): PermissionPrompt[] => events.flatMap((event) => (event.kind === "permission" && event.prompt.tap !== undefined ? [event.prompt] : []));
  const touches = (): number => inputs.filter((input) => input.kind === "touch" && input.action === "down").length;
  return { hub, agent, phone, events, inputs, asked, touches, later: (ms: number) => (time += ms) };
}

const AT = { x: 500, y: 1050 };

describe("risky taps", () => {
  it("asks about exactly that button before a tap by position", async () => {
    const { hub, agent, asked, touches } = setup(() => "allow");
    await hub.tap(agent, "S1", AT);
    expect(asked()).toMatchObject([{ agentName: "codex", needsUserClick: true, tap: { kind: "buy", label: "Buy now", app: "com.shop" } }]);
    expect(touches()).toBe(1);
  });

  it("asks again for the next tap", async () => {
    const { hub, agent, asked } = setup(() => "allow");
    await hub.tap(agent, "S1", AT);
    await hub.tap(agent, "S1", AT);
    expect(asked()).toHaveLength(2);
  });

  it("taps nothing when the user says no", async () => {
    const { hub, agent, touches } = setup(() => "deny");
    await expect(hub.tap(agent, "S1", AT)).rejects.toThrow(/said no to tapping "Buy now".*Nothing was tapped/);
    await expect(hub.longPress(agent, "S1", AT, 500)).rejects.toThrow(/said no/);
    await expect(hub.tapElementBySelector(agent, "S1", { text: "Buy now" })).rejects.toThrow(/said no/);
    await hub.uiTree(agent, "S1");
    await expect(hub.tapElement(agent, "S1", 1)).rejects.toThrow(/said no/);
    expect(touches()).toBe(0);
  });

  it("also asks in a broadcast and before Enter on a button that has the focus", async () => {
    const { hub, agent, phone, inputs, touches } = setup(() => "deny");
    const sent = await hub.broadcastInput(agent, [{ serial: "S1" }], { kind: "tap", point: { x: 0.5, y: 0.525 } });
    expect(sent.results[0]).toMatchObject({ ok: false });
    phone.xml = phone.xml.replace('text="Buy now"', 'text="Buy now" focused="true"');
    await expect(hub.key(agent, "S1", "enter")).rejects.toThrow(/said no/);
    expect(touches()).toBe(0);
    expect(inputs.filter((input) => input.kind === "key")).toEqual([]);
  });

  it("doesn't use the yes for another button that took its place", async () => {
    const { hub, agent, phone, touches } = setup(() => {
      phone.xml = screenWith("Buy 10 now");
      return "allow";
    });
    await expect(hub.tap(agent, "S1", AT)).rejects.toThrow(/screen changed before that. Nothing was tapped/);
    expect(touches()).toBe(0);
  });

  it("counts a late click once, without asking twice", async () => {
    const { hub, agent, events, asked, touches } = setup(() => undefined);
    await expect(hub.tap(agent, "S1", AT)).rejects.toThrow(/needs_user/);
    await expect(hub.tap(agent, "S1", AT)).rejects.toThrow(/needs_user/);
    expect(asked()).toHaveLength(1);
    const id = asked()[0]?.id ?? "";
    hub.answerPermission(id, "allow");
    expect(events).toContainEqual({ kind: "permissionDone", id });
    await hub.tap(agent, "S1", AT);
    expect(touches()).toBe(1);
    await expect(hub.tap(agent, "S1", AT)).rejects.toThrow(/needs_user/);
    expect(asked()).toHaveLength(2);
  });

  it("forgets a late click after two minutes", async () => {
    const { hub, agent, asked, touches, later } = setup(() => undefined);
    await expect(hub.tap(agent, "S1", AT)).rejects.toThrow(/needs_user/);
    hub.answerPermission(asked()[0]?.id ?? "", "allow");
    later(120_001);
    await expect(hub.tap(agent, "S1", AT)).rejects.toThrow(/needs_user/);
    expect(touches()).toBe(0);
  });

  it("closes the question when the agent leaves, and taps nothing after a pause", async () => {
    const gone = setup(() => undefined, 5_000);
    const waiting = gone.hub.tap(gone.agent, "S1", AT);
    await vi.waitFor(() => expect(gone.asked()).toHaveLength(1));
    gone.hub.closeSession(gone.agent);
    await expect(waiting).rejects.toThrow(/said no/);
    expect(gone.events).toContainEqual({ kind: "permissionDone", id: gone.asked()[0]?.id });

    const paused = setup(() => {
      paused.hub.setPaused(true);
      return "allow";
    });
    await expect(paused.hub.tap(paused.agent, "S1", AT)).rejects.toThrow(/paused/);
    expect(paused.touches()).toBe(0);
  });

  it("looks twice at a web page that doesn't list its elements yet", async () => {
    const { hub, agent, phone, asked, touches } = setup(() => "deny");
    const web = '<node text="" class="android.webkit.WebView" package="com.browser" clickable="false" enabled="true" bounds="[0,0][1000,2000]"/>';
    const page = `<hierarchy>${web}<node text="Buy now" class="android.view.View" package="com.browser" clickable="true" enabled="true" bounds="[100,1000][900,1100]"/></hierarchy>`;
    phone.next = [`<hierarchy>${web}</hierarchy>`];
    phone.xml = page;
    await expect(hub.tap(agent, "S1", AT)).rejects.toThrow(/said no/);
    expect(asked()).toHaveLength(1);
    expect(touches()).toBe(0);
  });

  it("stays out of the way of ordinary buttons", async () => {
    const { hub, agent, phone, asked, touches } = setup(() => "deny");
    phone.xml = screenWith("Add to cart");
    await hub.tap(agent, "S1", AT);
    expect(asked()).toEqual([]);
    expect(touches()).toBe(1);
  });
});
