import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent, PermissionAnswer, PermissionPrompt } from "../../shared/agents.js";
import type { AgentPolicy } from "../../shared/levels.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type ScreenControl } from "./hub.js";
import { createSession, type AgentSession } from "./identity.js";
import { ReadOnlyPhones } from "./read-only.js";

const SIZE = { width: 1000, height: 2000 };
const AT = { x: 500, y: 1050 };
const LIGHT: AgentPolicy = { level: "yolo_light", unasked: [] };
const YOLO: AgentPolicy = { level: "yolo", unasked: [] };
const button = (label: string): string =>
  `<hierarchy><node text="" class="android.widget.FrameLayout" package="com.shop" clickable="false" enabled="true" bounds="[0,0][1000,2000]"/>` +
  `<node text="${label}" class="android.widget.Button" package="com.shop" clickable="true" enabled="true" bounds="[100,1000][900,1100]"/></hierarchy>`;

/** Nobody answers unless `answer` says so. */
function setup(answer: (prompt: PermissionPrompt) => PermissionAnswer | undefined = () => undefined, waitMs = 20) {
  const phone = { xml: button("Buy now") };
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  const adb: string[] = [];
  const log: string[] = [];
  const locked: { text: string } = { text: "[]" };
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => SIZE,
    waitRunning: async () => undefined,
    input: (_serial, input) => inputs.push(input),
    startApp: () => undefined,
    wake: () => undefined,
    pasteText: () => undefined,
  };
  const readOnly = new ReadOnlyPhones({ read: () => locked.text, write: (text) => void (locked.text = text) }, () => [{ hardwareId: "H1", serials: ["S1"] }]);
  const hub = new AgentHub({
    screens,
    readOnly,
    runAdb: vi.fn<AdbRunner>(async (args) => {
      adb.push(args.join(" "));
      if (args[0] === "devices") return Buffer.from("List of devices attached\nS1  device model:Pixel_8\n");
      if (args.includes("power")) return Buffer.from("  mWakefulness=Awake\n");
      return Buffer.from("Success\n");
    }),
    reader: { read: async () => ({ xml: phone.xml, size: SIZE, events: 1 }), stop: async () => undefined, running: () => true },
    port: 47110,
    namedTokens: () => ["anna", "ben"].map((name, i) => ({ id: name, name, slot: i + 1, created: "" })),
    send: (event) => {
      events.push(event);
      if (event.kind !== "permission") return;
      const reply = answer(event.prompt);
      if (reply !== undefined) queueMicrotask(() => hub.answerPermission(event.prompt.id, reply));
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 2000,
    sleep: async () => undefined,
    userClickWaitMs: waitMs,
  });
  const named = (name: string): AgentSession => hub.openSession(createSession(`mcp-${name}`, { kind: "named", id: name, name, slot: 1 }));
  const shared = (id: string, name: string): AgentSession => hub.openSession(createSession(id), name);
  const asked = (): PermissionPrompt[] => events.flatMap((event) => (event.kind === "permission" ? [event.prompt] : []));
  const touches = (): number => inputs.filter((input) => input.kind === "touch" && input.action === "down").length;
  return { hub, phone, events, inputs, adb, log, named, shared, asked, touches };
}

describe("levels", () => {
  it("asks nothing in YOLO, still draws the tap, and logs what it didn't ask", async () => {
    const { hub, named, asked, touches, events, log } = setup();
    hub.setAgentPolicy("anna", YOLO);
    await hub.tap(named("anna"), "S1", AT);
    expect(asked()).toEqual([]);
    expect(touches()).toBe(1);
    expect(events.some((event) => event.kind === "action" && event.action.kind === "tap")).toBe(true);
    expect(log.join("\n")).toContain("set anna to YOLO");
    expect(log.join("\n")).toMatch(/went ahead without asking: tap .*Buy now/);
  });

  it("asks only before the risky step in YOLO light, and skips it when nobody answers", async () => {
    const { hub, phone, named, asked, touches, events } = setup();
    hub.setAgentPolicy("anna", LIGHT);
    const anna = named("anna");
    await expect(hub.tap(anna, "S1", AT)).rejects.toThrow(/Nobody answered, so this step was skipped.*Go on with the rest.*Nothing was tapped/);
    expect(asked()).toMatchObject([{ needsUserClick: true, tap: { kind: "buy" } }]);
    expect(events).toContainEqual({ kind: "permissionDone", id: asked()[0]?.id });
    expect(touches()).toBe(0);
    phone.xml = button("Next");
    await hub.tap(anna, "S1", AT);
    expect(asked()).toHaveLength(1);
    expect(touches()).toBe(1);
  });

  it("goes ahead with a step that was taken off the list, and asks before the others", async () => {
    const { hub, phone, named, asked, touches } = setup();
    hub.setAgentPolicy("anna", { level: "yolo_light", unasked: ["message"] });
    phone.xml = button("Send");
    await hub.tap(named("anna"), "S1", AT);
    expect(asked()).toEqual([]);
    phone.xml = button("Post");
    await expect(hub.tap(named("anna"), "S1", AT)).rejects.toThrow(/skipped/);
    expect(touches()).toBe(1);
  });

  it("goes by the token: a chosen name brings no level, and the shared token has its own", async () => {
    const { hub, shared, named, asked } = setup((prompt) => (prompt.tap === undefined ? "allow" : "deny"));
    hub.setAgentPolicy("anna", YOLO);
    const other = shared("x", "anna");
    expect(other.nickname).not.toBe("anna");
    expect(() => hub.setNickname(other, "anna")).not.toThrow();
    await expect(hub.tap(other, "S1", AT)).rejects.toThrow(/said no/);
    expect(asked()).toHaveLength(2);
    hub.setAgentPolicy(null, YOLO);
    await hub.tap(other, "S1", AT);
    await expect(hub.tap(named("ben"), "S1", AT)).rejects.toThrow(/said no/);
  });

  it("ignores a level for a token that doesn't exist, and forgets it with the token", async () => {
    const { hub, named } = setup();
    hub.setAgentPolicy("mallory", YOLO);
    expect(hub.state().levels?.named).toEqual([]);
    hub.setAgentPolicy("anna", YOLO);
    named("anna");
    expect(hub.state().connected).toMatchObject([{ nickname: "anna", level: "yolo" }]);
    hub.revokeNamedToken("anna");
    expect(hub.state().levels?.named).toEqual([]);
  });

  it.each([
    ["get_token", "admin"],
    ["create_named_token", "admin"],
    ["wifi_pair", "rescue"],
    ["connect_qr_pair", "rescue"],
  ] as const)("still needs the user for %s in YOLO", async (action, capability) => {
    const { hub, named, asked } = setup();
    hub.setAgentPolicy("anna", YOLO);
    await expect(hub.requireUserClick(named("anna"), action, action, capability)).rejects.toThrow(/needs_user/);
    expect(asked()).toHaveLength(1);
  });

  it("doesn't let YOLO past the user's pause or a read-only phone", async () => {
    const { hub, named, touches } = setup();
    hub.setAgentPolicy("anna", YOLO);
    const anna = named("anna");
    hub.setPhoneReadOnly("S1", true);
    await expect(hub.tap(anna, "S1", AT)).rejects.toThrow(/read-only/);
    hub.setPhoneReadOnly("S1", false);
    hub.setPaused(true);
    await expect(hub.tap(anna, "S1", AT)).rejects.toThrow(/paused/);
    expect(touches()).toBe(0);
  });

  it("answers open questions when the level goes up, and asks again when it goes back", async () => {
    const { hub, named, asked, events, touches } = setup(() => undefined, 5_000);
    const anna = named("anna");
    const tap = hub.tap(anna, "S1", AT);
    await vi.waitFor(() => expect(asked()).toHaveLength(1));
    hub.setAgentPolicy("anna", LIGHT);
    expect(events).toContainEqual({ kind: "permissionDone", id: asked()[0]?.id });
    await vi.waitFor(() => expect(asked()).toHaveLength(2));
    expect(asked()[1]).toMatchObject({ tap: { kind: "buy" } });
    hub.setAgentPolicy("anna", YOLO);
    await tap;
    expect(touches()).toBe(1);
    hub.setAgentPolicy("anna", { level: "ask", unasked: [] });
    const again = hub.tap(anna, "S1", AT);
    await vi.waitFor(() => expect(asked()).toHaveLength(3));
    expect(asked()[2]?.tap).toBeUndefined();
    hub.answerPermission(asked()[2]?.id ?? "", "deny");
    await expect(again).rejects.toThrow(/did not allow/);
  });

  it("sets YOLO light from the question itself, only for that token", async () => {
    const { hub, phone, named, asked } = setup((prompt) => (prompt.agentName === "anna" ? "yolo_light" : "deny"));
    phone.xml = button("Next");
    await hub.tap(named("anna"), "S1", AT);
    expect(asked()).toHaveLength(1);
    expect(hub.state().levels?.named).toMatchObject([{ name: "anna", level: "yolo_light" }]);
    expect(hub.state().levels?.shared.level).toBe("ask");
    await expect(hub.tap(named("ben"), "S1", AT)).rejects.toThrow(/did not allow/);
  });

  it("asks before an agent clears an app's data, but not before a script does", async () => {
    const { hub, named, adb } = setup();
    hub.setAgentPolicy("anna", LIGHT);
    hub.setAgentPolicy(null, LIGHT);
    await expect(hub.clearAppData(named("anna"), "S1", "com.shop")).rejects.toThrow(/skipped.*Nothing was deleted/);
    expect(adb.some((line) => line.includes("pm clear"))).toBe(false);
    await hub.clearAppData(hub.openSession(createSession("script:nightly"), "nightly"), "S1", "com.shop");
    expect(adb.some((line) => line.includes("pm clear"))).toBe(true);
  });
});
