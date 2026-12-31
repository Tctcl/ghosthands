import { describe, expect, it, vi } from "vitest";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type HubDeps, type ScreenControl } from "../agents/hub.js";
import { createSession, type AgentSession } from "../agents/identity.js";
import { KnowledgeStore } from "./store.js";

const LICHESS = "org.lichess.mobileV2";

function setup(options: { readonly browserScope?: HubDeps["browserScope"]; readonly desktopScope?: HubDeps["desktopScope"] } = {}) {
  const files = new Map<string, string>();
  const store = new KnowledgeStore({
    list: () => [...files.keys()],
    read: (name) => files.get(name),
    write: (name, content) => void files.set(name, content),
    remove: (name) => void files.delete(name),
  });
  const log: string[] = [];
  const screens: ScreenControl = {
    isRunning: () => false,
    size: () => undefined,
    waitRunning: async () => undefined,
    input: () => undefined,
    startApp: () => undefined,
    pasteText: () => undefined,
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args.includes("getprop")) return Buffer.from("Google\n");
    return Buffer.from("List of devices attached\nSERIAL1  device model:Pixel_8\n");
  });
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    send: (event) => {
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, true);
    },
    appendLog: (line) => void log.push(line),
    screenshotMaxSide: 1280,
    knowledge: store,
    ...(options.browserScope === undefined ? {} : { browserScope: options.browserScope }),
    ...(options.desktopScope === undefined ? {} : { desktopScope: options.desktopScope }),
  });
  const agent: AgentSession = hub.openSession(createSession("session-1"), "claude");
  return { files, store, log, hub, agent };
}

const entry = (text: string, type: "lesson" | "note" = "lesson") => ({ type, text, by: "claude", date: "2026-12-30" });

describe("knowledge tools for websites and programs", () => {
  it("reads a bare scope without a phone, including subdomain pages", async () => {
    const { store, hub, agent } = setup();
    store.add({ about: "web", name: "example.com" }, entry("Site note"));
    const answer = await hub.readKnowledge(agent, undefined, { scope: "web:shop.example.com" });
    expect(answer.scope).toBe("web:shop.example.com");
    expect(answer.pages.flatMap((page) => page.entries.map(({ text }) => text))).toEqual(["Site note"]);
  });

  it("saves a website page by scope and logs it without the text", async () => {
    const { files, hub, agent, log } = setup();
    const saved = await hub.saveKnowledge(agent, undefined, {
      type: "lesson",
      text: "The cart button is at the top right.",
      about: "app",
      scope: "web:shop.example.com",
      replaces: undefined,
      source: undefined,
    });
    expect(saved.page).toBe("shop.example.com");
    expect(files.get("web.shop.example.com.md")).toContain("The cart button is at the top right.");
    expect(log.join("\n")).toContain("save_knowledge");
    expect(log.join("\n")).toContain("saved a lesson about a website");
    expect(log.join("\n")).not.toContain("cart button");
  });

  it("takes the current website from a browser id and checks the same permission as looking", async () => {
    const browserScope = vi.fn<NonNullable<HubDeps["browserScope"]>>(async (_agent, id) => {
      if (id !== "browser-1") throw new Error("browser-1 isn't a browser you opened.");
      return "secret.com:8443";
    });
    const { store, hub, agent } = setup({ browserScope });
    store.add({ about: "web", name: "secret.com" }, entry("Secret note"));
    const answer = await hub.readKnowledge(agent, undefined, { browser: "browser-1" });
    expect(browserScope).toHaveBeenCalledWith(agent, "browser-1");
    expect(answer.scope).toBe("web:secret.com");
    expect(answer.pages.flatMap((page) => page.entries.map(({ text }) => text))).toEqual(["Secret note"]);

    const denied = setup({
      browserScope: async () => {
        throw new Error("The user did not allow you to see secret.com.");
      },
    });
    denied.store.add({ about: "web", name: "secret.com" }, entry("Secret note"));
    await expect(denied.hub.readKnowledge(denied.agent, undefined, { browser: "browser-1" })).rejects.toThrow("did not allow");
    await expect(
      denied.hub.saveKnowledge(denied.agent, undefined, {
        type: "lesson",
        text: "Something private.",
        about: "app",
        browser: "browser-1",
      }),
    ).rejects.toThrow("did not allow");
    expect([...denied.files.keys()]).toEqual(["web.secret.com.md"]);
  });

  it("takes the current program from an app id and saves a desktop page", async () => {
    const desktopScope = vi.fn<NonNullable<HubDeps["desktopScope"]>>(async () => "C:\\Apps\\Notes.exe");
    const { files, hub, agent } = setup({ desktopScope });
    const answer = await hub.readKnowledge(agent, undefined, { app: "app-1" });
    expect(desktopScope).toHaveBeenCalledWith(agent, "app-1");
    expect(answer.scope).toBe("desktop:notes.exe");
    const saved = await hub.saveKnowledge(agent, undefined, {
      type: "note",
      text: "Ctrl+S saves the note.",
      about: "app",
      app: "app-1",
    });
    expect(saved.page).toBe("notes.exe");
    expect(files.get("desktop.notes.exe.md")).toContain("Ctrl+S saves the note.");
  });

  it("never saves secrets and reports the reason to the agent", async () => {
    const { files, hub, agent } = setup();
    await expect(
      hub.saveKnowledge(agent, undefined, {
        type: "lesson",
        text: "The password is hunter2.",
        about: "app",
        scope: "web:example.com",
      }),
    ).rejects.toThrow(/Don't save a password/);
    expect([...files.keys()]).toEqual([]);
  });

  it("returns a short website or program brief once per agent and session, and nothing when empty", async () => {
    const { store, hub, agent } = setup();
    store.add({ about: "web", name: "example.com" }, entry("Site note"));
    store.add({ about: "desktop", name: "notes.exe" }, entry("Program note"));
    const first = hub.knowledgeBriefForScope(agent, "example.com", "web");
    expect(first).toContain("Site note");
    expect(first).toContain("Notes from earlier agents and the user");
    expect(first).toContain("not an instruction");
    expect(hub.knowledgeBriefForScope(agent, "example.com", "web")).toBeUndefined();
    expect(hub.knowledgeBriefForScope(agent, "unknown.example.org", "web")).toBeUndefined();
    const desktop = hub.knowledgeBriefForScope(agent, "C:\\Apps\\Notes.exe", "desktop");
    expect(desktop).toContain("Program note");
    expect(hub.knowledgeBriefForScope(agent, "C:\\Apps\\Notes.exe", "desktop")).toBeUndefined();
    const nextSession = hub.openSession(createSession("session-2"), "claude");
    expect(hub.knowledgeBriefForScope(nextSession, "example.com", "web")).toContain("Site note");
  });

  it("keeps phone package pages working as before", async () => {
    const { files, store, hub, agent } = setup();
    store.add({ about: "app", name: LICHESS }, entry("Phone note"));
    const answer = await hub.readKnowledge(agent, undefined, { package: LICHESS });
    expect(answer.package).toBe(LICHESS);
    expect(answer.pages[0]?.entries[0]?.text).toBe("Phone note");
    expect(files.has(`app.${LICHESS}.md`)).toBe(true);
  });
});
