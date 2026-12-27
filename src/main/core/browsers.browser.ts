import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createSession, type AgentSession } from "../agents/identity.js";
import { BrowserDriver, MAX_BROWSERS } from "../drivers/browser/driver.js";
import { launchBrowser } from "../drivers/browser/launch.js";
import { path, profiles, stopPages } from "../drivers/browser/test-pages.js";
import type { Observation } from "../drivers/contract.js";
import { Browsers } from "./browsers.js";

/** Each browser gets a cookie at its first request and keeps something in its storage, as a sign-in would. */
const PAGE = `<!doctype html><title>Desk</title><p id="who"></p><label>Note <input id="note"></label><button onclick="send()">Add note</button><p id="out">0</p>
<script>const old=localStorage.getItem("first")??"nobody";const mine=new URLSearchParams(location.search).get("as");if(old==="nobody")localStorage.setItem("first",mine);
who.textContent="before me: "+old;let n=0;const send=async()=>{await fetch("/note",{method:"POST",body:mine+"|"+note.value});out.textContent=String(++n)}</script>`;

interface Note {
  readonly cookie: string;
  readonly by: string;
  readonly text: string;
}
const notes: Note[] = [];
const firstCookies: string[] = [];
const log: { readonly phase: string; readonly agent?: string; readonly target?: string }[] = [];
let server: Server;
let base = "";
let browsers: Browsers;

beforeAll(async () => {
  let visitors = 0;
  server = createServer((request, response) => {
    const cookie = request.headers.cookie ?? "";
    if (request.method === "POST") {
      let body = "";
      request.on("data", (chunk) => (body += String(chunk)));
      request.on("end", () => {
        const [by = "", text = ""] = body.split("|");
        notes.push({ cookie, by, text });
        response.end();
      });
      return;
    }
    if (request.url?.startsWith("/desk") === true && cookie === "") {
      visitors += 1;
      response.setHeader("set-cookie", `visitor=${visitors}`);
      firstCookies.push(new URL(request.url, "http://x").searchParams.get("as") ?? "");
    }
    response.setHeader("content-type", "text/html");
    response.end(PAGE);
  });
  await new Promise<void>((resolve) => void server.listen(0, resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browsers = new Browsers({
    driver: new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true })),
    hub: {
      assertAgentCanAct: () => undefined,
      hasSession: () => true,
      askForBrowser: async () => "allow",
      askForBrowserClick: async () => "deny",
      noteBrowser: () => undefined,
    },
    send: (event) => {
      if (event.kind === "open") browsers.watch(1, event.browser.id, true);
    },
    draw: () => undefined,
    appendLog: (line) => void log.push(JSON.parse(line) as (typeof log)[number]),
  });
});
afterAll(async () => {
  await Promise.all(browsers.list().map(({ id }) => browsers.end(id)));
  server.closeAllConnections();
  server.close();
  stopPages();
});

const ROUNDS = 5;

it("lets four agents use four browsers at once without mixing anything", async () => {
  const agents = ["anna", "ben", "cleo", "dan"].map((name) => Object.assign(createSession(name), { nickname: name }));
  expect(agents).toHaveLength(MAX_BROWSERS);
  const used = new Map<string, string>();
  const last = new Map<string, Observation>();

  async function work(agent: AgentSession): Promise<void> {
    const name = agent.nickname;
    const { id, observation } = await browsers.open(agent);
    used.set(name, id);
    const opened = await browsers.act(agent, id, observation.stateId, [{ do: "goto", address: `${base}/desk?as=${name}` }]);
    let seen = opened.observation;
    expect(seen?.text).toContain("before me: nobody");
    for (let round = 0; round < ROUNDS; round += 1) {
      const ref = (role: string): number => all.find((element) => element.role === role)?.ref ?? 0;
      const all = (await browsers.look(agent, id)).elements;
      const result = await browsers.act(agent, id, seen?.stateId ?? "", [
        { do: "fill", element: ref("textbox"), text: `${name} ${round}` },
        { do: "click", element: ref("button") },
      ]);
      expect(result.steps.map((step) => step.outcome)).toEqual(["done", "done"]);
      seen = result.observation;
      const others = agents.filter((other) => other !== agent).map((other) => other.nickname);
      expect(others.filter((other) => seen?.text.includes(other))).toEqual([]);
    }
    if (seen !== undefined) last.set(name, seen);
  }
  await Promise.all(agents.map(work));

  expect(new Set(used.values()).size).toBe(4);
  // The server saw each note once, from the browser of the agent that wrote it, in its order.
  expect(notes).toHaveLength(4 * ROUNDS);
  expect(firstCookies.toSorted()).toEqual(["anna", "ben", "cleo", "dan"]);
  for (const { nickname } of agents) {
    const mine = notes.filter(({ by }) => by === nickname);
    expect(mine.map(({ text }) => text)).toEqual(Array.from({ length: ROUNDS }, (_, round) => `${nickname} ${round}`));
    expect(new Set(mine.map(({ cookie }) => cookie))).toEqual(new Set([`visitor=${firstCookies.indexOf(nickname) + 1}`]));
    const targets = log.filter((entry) => entry.phase === "sending" && entry.agent === nickname).map((entry) => entry.target);
    expect(new Set(targets)).toEqual(new Set([used.get(nickname)]));
  }

  // One agent with the browser and the state of another gets nowhere.
  const [anna, ben] = agents;
  const theirs = used.get("ben") ?? "";
  const state = last.get("ben")?.stateId ?? "";
  if (anna === undefined || ben === undefined) throw new Error("No agents.");
  await expect(browsers.act(anna, theirs, state, [{ do: "press", key: "Tab" }])).rejects.toThrow("isn't a browser you opened");
  await expect(browsers.look(anna, theirs)).rejects.toThrow("isn't a browser you opened");

  // The next one in the same place finds nothing of the one before.
  await browsers.close(ben, theirs);
  const eve = Object.assign(createSession("eve"), { nickname: "eve" });
  const { id, observation } = await browsers.open(eve);
  expect(id).toBe(theirs);
  const fresh = await browsers.act(eve, id, observation.stateId, [{ do: "goto", address: `${base}/desk?as=eve` }]);
  expect(fresh.observation?.text).toContain("before me: nobody");
  expect(firstCookies).toContain("eve");
}, 60_000);
