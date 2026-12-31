import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Action, ActResult, Observation } from "../contract.js";
import { BrowserDriver } from "./driver.js";
import { launchBrowser } from "./launch.js";
import type { BrowserTabs } from "./tabs.js";
import { path } from "./test-pages.js";

const folder = mkdtempSync(join(tmpdir(), "ghosthands-files-test-"));
const saved = join(folder, "Downloads");
const profiles = join(folder, "profiles");
const driver = new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true }, undefined, saved, false, 60_000));
const PAGE = `<!doctype html><title>Files</title><a href="/notes" download="notes.txt">Notes</a><a href="/evil">Odd name</a>
<a href="/notes" target="_blank" download="other.txt">In a new tab</a><button onclick="pick.click()">Attach</button><input id="pick" type="file" style="display:none" onchange="show(this)">
<label>Several <input type="file" multiple onchange="show(this)"></label><button>Nothing</button><p id="out">none</p>
<script>const show=async(field)=>{const all=[];for(const f of field.files)all.push(f.name+"="+await f.text());out.textContent="got "+all.join(" ")}</script>`;
let server: Server;
let tabs: BrowserTabs;
let now: Observation;

beforeAll(async () => {
  writeFileSync(join(folder, "a.txt"), "alpha");
  writeFileSync(join(folder, "b.txt"), "beta");
  server = createServer((request, response) => {
    if (request.url === "/") return void response.setHeader("content-type", "text/html").end(PAGE);
    response.setHeader("content-type", "application/octet-stream");
    if (request.url === "/evil") response.setHeader("content-disposition", 'attachment; filename="..\\\\..\\\\con.txt"');
    response.end("some notes");
  });
  await new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve));
  tabs = (await driver.open("browser-1", "start")) as BrowserTabs;
});
afterAll(async () => {
  await tabs.close();
  server.closeAllConnections();
  server.close();
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});
beforeEach(async () => {
  now = await tabs.observe({});
  await act({ do: "goto", address: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` });
});

async function act(...actions: readonly Action[]): Promise<ActResult> {
  const result = await tabs.act({ stateId: now.stateId, actions, onStep: async () => undefined }, new AbortController().signal);
  now = result.observation ?? (await tabs.observe({}));
  return result;
}
const ref = (name: string): number => now.elements.find((element) => element.name.startsWith(name) && element.role !== "StaticText")?.ref ?? 0;

/** What the agent hears when the file is there. On a busy computer that can be after the answer to the click. */
async function downloaded(): Promise<string> {
  const heard: string[] = [JSON.stringify(now.events)];
  for (let tries = 0; tries < 150 && heard.at(-1)?.includes("Still downloading") === true; tries += 1) {
    await new Promise((resolve) => void setTimeout(resolve, 200));
    now = await tabs.observe({});
    if ((now.events ?? []).length > 0) heard.push(JSON.stringify(now.events));
  }
  return heard.join("\n");
}

it("saves a download, says where, and never replaces a file", async () => {
  await act({ do: "click", element: ref("Notes") });
  expect(await downloaded()).toMatch(/Downloaded to .*notes\.txt/u);
  expect(readFileSync(join(saved, "notes.txt"), "utf8")).toBe("some notes");
  writeFileSync(join(saved, "notes.txt"), "mine");
  now = await tabs.observe({});
  await act({ do: "click", element: ref("Notes") });
  expect(await downloaded()).toContain("Downloaded to");
  expect(readFileSync(join(saved, "notes.txt"), "utf8")).toBe("mine");
  expect(existsSync(join(saved, "notes (2).txt"))).toBe(true);
}, 180_000);

it("leaves nothing behind when it closes", async () => {
  await driver.open("browser-2", "start").then((other) => other.close());
  // Only the browser that is still open has a profile and a place for its files.
  // Windows can hold its files for a few seconds after it ended, and deleting is tried again meanwhile.
  await vi.waitUntil(() => readdirSync(profiles).length === 2, 60_000);
  expect(readdirSync(profiles)).toHaveLength(2);
}, 90_000);

it("keeps a file with an odd name in its folder", async () => {
  await act({ do: "click", element: ref("Odd name") });
  expect(await downloaded()).toContain("Downloaded to");
  const names = readdirSync(saved);
  expect(names.some((name) => name.includes("con"))).toBe(true);
  expect(readdirSync(folder).toSorted()).toEqual(["Downloads", "a.txt", "b.txt", "profiles"]);
}, 180_000);

it("saves what a new tab downloads", async () => {
  await act({ do: "click", element: ref("In a new tab") });
  await expect.poll(() => existsSync(join(saved, "other.txt"))).toBe(true);
}, 180_000);

it.runIf(process.platform === "win32")("marks a download as from the internet", () => {
  expect(readFileSync(`${join(saved, "other.txt")}:Zone.Identifier`, "utf8")).toContain("ZoneId=3");
});

it("gives files to what asks for them", async () => {
  const one = await act({ do: "upload", element: ref("Attach"), files: [join(folder, "a.txt")] });
  expect(one.steps[0]).toEqual({ outcome: "done" });
  expect(now.text).toContain("got a.txt=alpha");
  now = await tabs.observe({});
  const two = await act({ do: "upload", element: ref("Several"), files: [join(folder, "a.txt"), join(folder, "b.txt")] });
  expect(two.steps[0]?.outcome).toBe("done");
  expect(now.text).toContain("got a.txt=alpha b.txt=beta");
}, 180_000);

it("says so when no file was sent", async () => {
  const none = await act({ do: "upload", element: ref("Nothing"), files: [join(folder, "a.txt")] });
  expect(none.steps[0]).toMatchObject({ outcome: "failed", message: expect.stringContaining("didn't ask") as string });
  now = await tabs.observe({});
  const many = await act({ do: "upload", element: ref("Attach"), files: [join(folder, "a.txt"), join(folder, "b.txt")] });
  expect(many.steps[0]).toMatchObject({ outcome: "failed", message: expect.stringContaining("only one") as string });
  expect((await tabs.observe({})).text).toContain("none");
}, 180_000);
