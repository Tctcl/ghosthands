import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { Browsers } from "../core/browsers.js";
import { BrowserDriver } from "../drivers/browser/driver.js";
import { launchBrowser } from "../drivers/browser/launch.js";
import { page, path, profiles, startPages, stopPages } from "../drivers/browser/test-pages.js";
import { openSessionDevice } from "./session-device.js";

let browsers: Browsers;

beforeAll(async () => {
  await startPages();
  browsers = new Browsers({
    driver: new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true }, undefined, undefined, false, 60_000)),
    saved: { list: () => [], remove: async () => undefined },
    dataDir: profiles,
    hub: {
      assertAgentCanAct: () => undefined,
      hasSession: () => true,
      askForBrowser: async () => "allow",
      askForBrowserClick: async () => "allow",
      askForBrowserDialog: async () => "allow",
      askForBrowserUpload: async () => "allow",
      noteBrowser: () => undefined,
    },
    send: (event) => {
      if (event.kind === "open") browsers.watch(1, event.browser.id, true);
    },
    draw: () => undefined,
    clipboard: { read: async () => "", write: async () => undefined },
    drawMs: 0,
    appendLog: () => undefined,
  });
});

afterAll(async () => {
  await Promise.all(browsers.list().map(({ id }) => browsers.end(id)));
  stopPages();
});

it("fills a field, clicks a button and waits for the text in an empty browser", async () => {
  const signal = new AbortController().signal;
  const actor = { kind: "user" as const, name: "user", riskAllowed: true };
  const device = await openSessionDevice({ kind: "browser", device: "new", actor, browsers });
  try {
    await device.open(page("/desk"), signal);
    const seen = await device.look(signal);
    const name = seen.elements.find((element) => element.role === "textbox" && element.name === "Name");
    if (name === undefined) throw new Error("The Name field wasn't there.");
    await device.fill(seen, name, "Ada", signal);
    const afterFill = await device.look(signal);
    const go = afterFill.elements.find((element) => element.role === "button" && element.name === "Go");
    if (go === undefined) throw new Error("The Go button wasn't there.");
    await device.click(afterFill, go, undefined, signal);
    const deadline = Date.now() + 5_000;
    let text = "";
    while (Date.now() < deadline) {
      text = (await device.look(signal)).text;
      if (text.includes("clicked true")) break;
      await new Promise((resolve) => void setTimeout(resolve, 100));
    }
    expect(text).toContain("clicked true");
  } finally {
    await device.close();
  }
  await vi.waitFor(() => expect(browsers.list()).toEqual([]));
}, 60_000);

it("keeps the website limits for the user's macro too", async () => {
  const restricted = new Browsers({
    driver: new BrowserDriver(() => launchBrowser(path, profiles, {}, undefined, undefined, false, 60_000)),
    saved: { list: () => [], remove: async () => undefined },
    dataDir: profiles,
    hub: {
      assertAgentCanAct: () => undefined,
      hasSession: () => true,
      askForBrowser: async () => "allow",
      askForBrowserClick: async () => "allow",
      askForBrowserDialog: async () => "allow",
      askForBrowserUpload: async () => "allow",
      noteBrowser: () => undefined,
    },
    send: (event) => {
      if (event.kind === "open") restricted.watch(1, event.browser.id, true);
    },
    draw: () => undefined,
    clipboard: { read: async () => "", write: async () => undefined },
    drawMs: 0,
    appendLog: () => undefined,
  });
  const signal = new AbortController().signal;
  const device = await openSessionDevice({
    kind: "browser",
    device: "new",
    actor: { kind: "user", name: "user", riskAllowed: true },
    browsers: restricted,
  });
  try {
    await expect(device.open(page("/desk"), signal)).rejects.toThrow(/this computer|can't be opened/i);
  } finally {
    await device.close();
  }
  await vi.waitFor(() => expect(restricted.list()).toEqual([]));
}, 60_000);
