import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { BrowserDriver } from "./driver.js";
import type { BrowserTabs } from "./tabs.js";
import { launchBrowser } from "./launch.js";
import { SavedSessions } from "./saved.js";
import { path } from "./test-pages.js";

const folder = mkdtempSync(join(tmpdir(), "ghosthands-saved-test-"));
const saved = new SavedSessions(join(folder, "sessions"));
const driver = new BrowserDriver((start) =>
  launchBrowser(path, join(folder, "profiles"), { thisComputer: true }, start !== undefined && "saved" in start ? saved.profile(start.saved) : undefined, undefined, false, 60_000),
);
let server: Server;
let address = "";

beforeAll(async () => {
  server = createServer((request, response) => {
    const known = request.headers.cookie?.includes("user=ada") === true;
    if (request.url === "/in") response.setHeader("set-cookie", "user=ada; Max-Age=86400");
    response.setHeader("content-type", "text/html");
    response.end(`<title>Desk</title><p>${known ? "Hello Ada" : "Signed out"}</p>`);
  });
  await new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await driver.quit("browser-1");
  server.closeAllConnections();
  server.close();
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    // Windows can keep a temp folder for a moment after the browser ended.
  }
});

async function visit(name: string | undefined, place: string): Promise<string> {
  driver.choose("browser-1", name === undefined ? undefined : { saved: name });
  let session: BrowserTabs | undefined;
  const until = Date.now() + 60_000;
  for (;;) {
    try {
      session = (await driver.open("browser-1", "start")) as BrowserTabs;
      break;
    } catch (error) {
      // A browser that just closed can still hold its profile for a moment. Wait until it lets go.
      if (Date.now() >= until) throw error;
      await new Promise((resolve) => void setTimeout(resolve, 500));
    }
  }
  const { stateId } = await session.observe({});
  const result = await session.act({ stateId, actions: [{ do: "goto", address: `${address}${place}` }], onStep: async () => undefined }, new AbortController().signal);
  return result.observation?.text ?? "";
}

it("stays signed in in a saved session, and nowhere else", async () => {
  await visit("work", "/in");
  await driver.quit("browser-1");
  expect(await visit("work", "/")).toContain("Hello Ada");
  await driver.quit("browser-1");
  expect(await visit("other", "/")).toContain("Signed out");
  await driver.quit("browser-1");
  expect(await visit(undefined, "/")).toContain("Signed out");
  await driver.quit("browser-1");
  expect(saved.list()).toEqual(["other", "work"]);
  await saved.remove("work");
  expect(await visit("work", "/")).toContain("Signed out");
  await driver.quit("browser-1");
}, 180_000);

it("keeps a sign-in when the app quits right after it", async () => {
  await visit("quick", "/in");
  driver.killAll();
  // The app is gone by now. Here the next start has to wait until the browser has let go of its folder.
  await expect.poll(async () => visit("quick", "/").catch(() => ""), { timeout: 60_000, interval: 1_000 }).toContain("Hello Ada");
}, 180_000);
