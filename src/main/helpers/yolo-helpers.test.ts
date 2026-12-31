import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type ScreenControl } from "../agents/hub.js";
import { createSession, type AgentSession } from "../agents/identity.js";
import type { GameProfileFiles } from "../games/store.js";
import { HelperStore } from "./helper-store.js";
import type { HelperRoom } from "./locked-room.js";

function memoryFiles() {
  const kept = new Map<string, string>();
  const files: GameProfileFiles = {
    list: () => [...kept.keys()],
    read: (name) => kept.get(name),
    write: (name, content) => void kept.set(name, content),
    remove: (name) => void kept.delete(name),
  };
  return files;
}

const room = (): HelperRoom => ({
  run: async () => JSON.stringify({ result: null }),
  close: () => undefined,
});

const helper = (scope: string, change = "") => ({
  scope,
  name: "Reader",
  about: `Reads a test page and reports what it saw${change}.`,
  code: `function read() { return { screen: "x"${change === "" ? "" : `, values: { changed: true }`} }; }`,
});

function setup() {
  const files = memoryFiles();
  const events: AgentsEvent[] = [];
  let hub: AgentHub;
  const store = new HelperStore(files, () => hub?.helpersChanged());
  const screens: ScreenControl = {
    isRunning: () => false,
    size: () => undefined,
    waitRunning: async () => undefined,
    input: () => undefined,
    startApp: () => undefined,
    pasteText: () => undefined,
  };
  hub = new AgentHub({
    screens,
    runAdb: vi.fn<AdbRunner>(async () => Buffer.from("List of devices attached\n")),
    port: 47110,
    tokenStored: () => "plain",
    namedTokens: () => ["anna", "ben"].map((name, index) => ({ id: name, name, slot: index + 1, created: "" })),
    writtenHelpers: { store, room: room() },
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") queueMicrotask(() => hub.answerPermission(event.prompt.id, "allow"));
    },
    appendLog: () => undefined,
    screenshotMaxSide: 1280,
  });
  const named = (name: string): AgentSession =>
    hub.openSession(createSession(`mcp-${name}`, { kind: "named", id: name, name, slot: 1 }));
  return { hub, store, named };
}

describe("helpers in YOLO", () => {
  it("does nothing while the setting is off", async () => {
    const { hub, store, named } = setup();
    hub.setAgentPolicy("anna", { level: "yolo", unasked: [] });
    expect(hub.state().levels?.helpersInYolo).toBe(false);
    const saved = await hub.saveHelper(named("anna"), undefined, helper("web:example.com"));
    expect(saved.allowed).toBe(false);
    expect(store.allowed("web:example.com")).toBeUndefined();
    expect(store.waitsFor("web:example.com")).toBe(true);
  });

  it("allows a helper from a YOLO agent when the setting is on, and marks it Allowed by YOLO", async () => {
    const { hub, store, named } = setup();
    hub.setHelpersInYolo(true);
    hub.setAgentPolicy("anna", { level: "yolo", unasked: [] });
    const saved = await hub.saveHelper(named("anna"), undefined, helper("web:example.com"));
    expect(saved).toEqual({ name: "Reader", allowed: true, scope: "web:example.com", yolo: true });
    expect(store.allowed("web:example.com")).toMatchObject({ madeBy: "anna", allowedBy: "yolo" });
    expect(store.list()).toMatchObject([{ scope: "web:example.com", allowed: { allowedBy: "yolo" } }]);
    const again = await hub.saveHelper(named("anna"), undefined, helper("web:example.com"));
    expect(again).toEqual({ name: "Reader", allowed: true, scope: "web:example.com", yolo: true });
  });

  it("tells a user-allowed version apart from one YOLO allowed, and reports the scope of every kind", async () => {
    const { hub, store, named } = setup();
    const manual = store.propose(helper("web:manual.example"), "claude", "2026-12-30");
    store.allow({ scope: "web:manual.example", hash: manual.helper.hash });
    expect(await hub.saveHelper(named("anna"), undefined, helper("web:manual.example"))).toEqual({
      name: "Reader",
      allowed: true,
      scope: "web:manual.example",
      yolo: false,
    });
    expect(await hub.saveHelper(named("anna"), undefined, helper("desktop:notes.exe"))).toEqual({
      name: "Reader",
      allowed: false,
      scope: "desktop:notes.exe",
      yolo: false,
    });
    expect(await hub.saveHelper(named("anna"), undefined, { ...helper("web:x"), scope: undefined, package: "com.example.app" })).toEqual({
      name: "Reader",
      allowed: false,
      scope: "android:com.example.app",
      yolo: false,
    });
  });

  it("lets no other level profit, and a changed version from an Ask agent waits", async () => {
    const { hub, store, named } = setup();
    hub.setHelpersInYolo(true);
    hub.setAgentPolicy("anna", { level: "yolo_light", unasked: [] });
    expect((await hub.saveHelper(named("anna"), undefined, helper("web:light.example"))).allowed).toBe(false);
    hub.setAgentPolicy("ben", { level: "ask", unasked: [] });
    expect((await hub.saveHelper(named("ben"), undefined, helper("web:ask.example"))).allowed).toBe(false);

    hub.setAgentPolicy("anna", { level: "yolo", unasked: [] });
    const first = await hub.saveHelper(named("anna"), undefined, helper("web:changed.example"));
    expect(first.allowed).toBe(true);
    const allowedHash = store.allowed("web:changed.example")?.hash;
    const changed = await hub.saveHelper(named("ben"), undefined, helper("web:changed.example", " with a change"));
    expect(changed.allowed).toBe(false);
    expect(store.allowed("web:changed.example")?.hash).toBe(allowedHash);
    expect(store.list().find((item) => item.scope === "web:changed.example")?.waiting?.madeBy).toBe("ben");
  });

  it("never allows a version from someone else", async () => {
    const { hub, store, named } = setup();
    hub.setHelpersInYolo(true);
    hub.setAgentPolicy("ben", { level: "ask", unasked: [] });
    expect((await hub.saveHelper(named("ben"), undefined, helper("web:other.example"))).allowed).toBe(false);
    const waiting = store.list().find((item) => item.scope === "web:other.example")?.waiting;
    hub.setAgentPolicy("anna", { level: "yolo", unasked: [] });
    expect((await hub.saveHelper(named("anna"), undefined, helper("web:other.example"))).allowed).toBe(false);
    expect(store.allowed("web:other.example")).toBeUndefined();
    expect(store.list().find((item) => item.scope === "web:other.example")?.waiting?.madeBy).toBe("ben");
    expect(store.list().find((item) => item.scope === "web:other.example")?.waiting?.hash).toBe(waiting?.hash);
  });

  it("puts helpers allowed by YOLO back to waiting when the setting is turned off, leaving user-allowed ones alone", async () => {
    const { hub, store, named } = setup();
    const manual = store.propose(helper("web:manual.example"), "claude", "2026-12-30");
    store.allow({ scope: "web:manual.example", hash: manual.helper.hash });
    hub.setHelpersInYolo(true);
    hub.setAgentPolicy("anna", { level: "yolo", unasked: [] });
    const yolo = await hub.saveHelper(named("anna"), undefined, helper("web:example.com"));
    expect(yolo.allowed).toBe(true);
    const hash = store.allowed("web:example.com")?.hash;
    hub.setHelpersInYolo(false);
    expect(store.allowed("web:example.com")).toBeUndefined();
    expect(store.waitsFor("web:example.com")).toBe(true);
    expect(store.list().find((item) => item.scope === "web:example.com")?.waiting).toMatchObject({ hash });
    expect(store.list().find((item) => item.scope === "web:example.com")?.waiting?.allowedBy).toBeUndefined();
    expect(store.allowed("web:manual.example")?.hash).toBe(manual.helper.hash);
    expect(hub.state().levels?.helpersInYolo).toBe(false);
  });
});
