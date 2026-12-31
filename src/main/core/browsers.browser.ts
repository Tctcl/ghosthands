import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BrowsersEvent, DialogQuestion, OpenBrowser } from "../../shared/browsers.js";
import { createSession, type AgentSession } from "../agents/identity.js";
import { BrowserDriver, MAX_BROWSERS } from "../drivers/browser/driver.js";
import { launchBrowser } from "../drivers/browser/launch.js";
import { page, path, profiles, startPages, stopPages } from "../drivers/browser/test-pages.js";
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
/** Enter sends, as in most chats. */
const CHAT = `<title>Chat</title><textarea aria-label="Message"></textarea><button>Send</button><p></p><script>
document.querySelector("textarea").onkeydown = (event) => { if (event.key === "Enter") document.querySelector("p").textContent = "sent " + event.target.value; };
</script>`;
const ORDER = `<title>Order</title><form onsubmit="event.preventDefault();out.textContent='bought'"><input aria-label="Amount"><button>Buy now</button></form><p id="out"></p>`;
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
    response.end(request.url === "/chat" ? CHAT : request.url === "/order" ? ORDER : PAGE);
  });
  await new Promise<void>((resolve) => void server.listen(0, resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browsers = new Browsers({
    driver: new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true }, undefined, undefined, false, 120_000)),
    saved: { list: () => [], remove: async () => undefined },
    dataDir: profiles,
    hub: {
      assertAgentCanAct: () => undefined,
      hasSession: () => true,
      askForBrowser: async () => "allow",
      askForBrowserClick: async () => "deny",
      askForBrowserDialog: async () => "deny",
      askForBrowserUpload: async () => "deny",
      noteBrowser: () => undefined,
    },
    send: (event) => {
      if (event.kind === "open") browsers.watch(1, event.browser.id, true);
    },
    draw: () => undefined,
    clipboard: { read: async () => "", write: async () => undefined },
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
const sleep = (ms: number): Promise<void> => new Promise((resolve) => void setTimeout(resolve, ms));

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
}, 180_000);

describe("a browser the user uses too", () => {
  const events: BrowsersEvent[] = [];
  const lines: string[] = [];
  const askedDialogs: DialogQuestion[] = [];
  let clipboard = "";
  let answer: "allow" | "deny" = "deny";
  let clickAnswer: "allow" | "skipped" = "allow";
  const askedClicks: string[] = [];
  let mine: Browsers;
  let id = "";
  const anna = Object.assign(createSession("anna"), { nickname: "anna" });

  beforeAll(async () => {
    await startPages();
    mine = new Browsers({
      driver: new BrowserDriver(() => launchBrowser(path, profiles, { thisComputer: true }, undefined, undefined, false, 120_000)),
      saved: { list: () => [], remove: async () => undefined },
      dataDir: profiles,
      hub: {
        assertAgentCanAct: () => undefined,
        hasSession: () => true,
        askForBrowser: async () => "allow",
        askForBrowserClick: async (_agent, _browser, tap) => {
          askedClicks.push(`${tap.kind} ${tap.label}`);
          return clickAnswer;
        },
        askForBrowserDialog: async (_agent, _browser, _id, _site, question) => {
          askedDialogs.push(question);
          return answer;
        },
        askForBrowserUpload: async () => "deny",
        noteBrowser: () => undefined,
      },
      send: (event) => {
        if (event.kind !== "picture") events.push(event);
        if (event.kind === "open") mine.watch(1, event.browser.id, true);
      },
      draw: () => undefined,
      clipboard: { read: async () => clipboard, write: async (text) => void (clipboard = text) },
      drawMs: 0,
      holdMs: 400,
      appendLog: (line) => void lines.push(line),
    });
    ({ id } = await mine.open(anna));
  });
  afterAll(async () => {
    await mine.end(id);
    server.closeAllConnections();
  });

  const shown = (): OpenBrowser | undefined => mine.list()[0];
  const free = (): Promise<void> => vi.waitFor(() => expect(shown()?.yours).toBeUndefined(), 30_000);
  async function desk(): Promise<Observation> {
    await free();
    const { stateId } = await mine.look(anna, id);
    await mine.act(anna, id, stateId, [{ do: "goto", address: page("/desk") }]);
    return mine.look(anna, id);
  }
  function click(y: number, clicks = 1): void {
    for (const action of ["move", "down", "up"] as const) mine.input(id, { kind: "mouse", action, x: 100, y, clicks, modifiers: 0 });
  }
  function key(name: string, modifiers = 0): void {
    for (const action of ["down", "up"] as const) {
      mine.input(id, { kind: "key", action, key: name, code: "", keyCode: name.length === 1 ? name.toUpperCase().charCodeAt(0) : 0, modifiers, repeat: false });
    }
  }
  const type = (text: string): void => [...text].forEach((letter) => key(letter));

  it("lets the user click, type and use the clipboard, and holds the agent meanwhile", async () => {
    const before = await desk();
    events.length = 0;
    // The mouse passing by is no reason to stop an agent.
    mine.input(id, { kind: "mouse", action: "move", x: 5, y: 5, clicks: 1, modifiers: 0 });
    expect(shown()?.yours).toBeUndefined();
    click(20);
    expect(shown()?.yours).toBe("now");
    type("Zoë@");
    key("a", 2);
    mine.input(id, { kind: "clipboard", action: "cut" });
    clipboard = "";
    mine.input(id, { kind: "clipboard", action: "paste" });
    type("x");
    key("Enter");
    await expect(mine.look(anna, id)).rejects.toThrow("using this themselves");
    await expect(mine.close(anna, id)).rejects.toThrow("using this browser themselves");
    expect((await mine.act(anna, id, before.stateId, [{ do: "press", key: "Tab" }])).steps[0]?.outcome).toBe("held");
    await free();
    // What was cut came back with the paste, before the x.
    const after = await mine.look(anna, id);
    expect(after.text).toContain('"sent Zoë@x"');
    expect(events.filter((event) => event.kind === "changed").map((event) => event.browser.yours)).toEqual(["now", undefined]);
    // A state from before the user came is worth nothing.
    expect((await mine.act(anna, id, before.stateId, [{ do: "press", key: "Tab" }])).steps[0]?.outcome).toBe("refused");
    expect((await mine.act(anna, id, after.stateId, [{ do: "press", key: "Tab" }])).steps[0]?.outcome).toBe("done");
  }, 120_000);

  it("never writes down or hands out what the user types into a password field", async () => {
    await desk();
    click(70);
    type("hunter2");
    key("a", 2);
    clipboard = "before";
    mine.input(id, { kind: "clipboard", action: "copy" });
    await free();
    expect(clipboard).toBe("before");
    expect(JSON.stringify(await mine.look(anna, id))).not.toContain("hunter2");
    expect(lines.join()).not.toContain("hunter2");
  }, 120_000);

  it("picks from a list with the keyboard", async () => {
    await desk();
    click(120);
    key("ArrowDown");
    key("Enter");
    await free();
    expect((await mine.look(anna, id)).text).toContain('"size Medium"');
  }, 120_000);

  it("stops an agent in the middle of its work", async () => {
    const { stateId, elements } = await desk();
    const field = elements.find((element) => element.name === "Name")?.ref ?? 0;
    const working = mine.act(anna, id, stateId, Array.from({ length: 20 }, () => ({ do: "fill", element: field, text: "agent" }) as const));
    await sleep(300);
    click(170);
    const result = await working;
    expect(result.stopped?.reason).toBe("paused");
    expect(result.notRun).toBeGreaterThan(0);
    await free();
    expect((await mine.look(anna, id)).text).toContain('"clicked true"');
  }, 120_000);

  it("keeps the browser for as long as the user wants", async () => {
    await desk();
    mine.keep(id, true);
    await sleep(700);
    expect(shown()?.yours).toBe("kept");
    await expect(mine.look(anna, id)).rejects.toThrow("using this themselves");
    mine.keep(id, false);
    await free();
    await expect(mine.look(anna, id)).resolves.toBeDefined();
  }, 120_000);

  it("shows the user a message and waits with the agent until it is closed", async () => {
    await desk();
    click(220);
    await vi.waitFor(() => expect(shown()?.dialog).toMatchObject({ kind: "alert", message: "Welcome" }), 30_000);
    await sleep(700);
    expect(shown()?.yours).toBe("now");
    mine.input(id, { kind: "answer", dialog: shown()?.dialog?.id ?? "", accept: true });
    await free();
    expect(shown()?.dialog).toBeUndefined();
  }, 120_000);

  it("lets the user answer what an agent's click asked", async () => {
    const seen = await desk();
    await mine.act(anna, id, seen.stateId, [{ do: "click", element: seen.elements.find((element) => element.name === "More")?.ref ?? 0 }]);
    mine.input(id, { kind: "answer", dialog: shown()?.dialog?.id ?? "", accept: true });
    await free();
    expect((await mine.look(anna, id)).text).toContain('"ok true"');
  }, 120_000);

  it("asks before Enter sends a message, and tells the agent to go on when nobody answered", async () => {
    const send = async () => {
      await free();
      const { stateId } = await mine.look(anna, id);
      await mine.act(anna, id, stateId, [{ do: "goto", address: `${base}/chat` }]);
      const seen = await mine.look(anna, id);
      const field = seen.elements.find((element) => element.name === "Message")?.ref ?? 0;
      askedClicks.length = 0;
      return mine.act(anna, id, seen.stateId, [{ do: "fill", element: field, text: "hi" }, { do: "press", key: "Enter" }]);
    };
    clickAnswer = "skipped";
    const skipped = await send();
    expect(skipped.steps.map((step) => step.outcome)).toEqual(["done", "refused"]);
    expect(JSON.stringify(skipped)).toContain("Nobody answered, so this was skipped: it sends a message");
    expect(askedClicks).toEqual(["message Send"]);
    expect((await mine.look(anna, id)).text).not.toContain("sent hi");
    clickAnswer = "allow";
    expect((await send()).steps.map((step) => step.outcome)).toEqual(["done", "done"]);
    expect((await mine.look(anna, id)).text).toContain("sent hi");
  }, 120_000);

  it("asks before Enter presses the button of a form that spends money", async () => {
    await free();
    const { stateId } = await mine.look(anna, id);
    await mine.act(anna, id, stateId, [{ do: "goto", address: `${base}/order` }]);
    const seen = await mine.look(anna, id, { find: "Amount" });
    askedClicks.length = 0;
    clickAnswer = "skipped";
    const result = await mine.act(anna, id, seen.stateId, [{ do: "fill", element: seen.elements[0]?.ref ?? 0, text: "2" }, { do: "press", key: "Enter" }]);
    clickAnswer = "allow";
    expect(result.steps.map((step) => step.outcome)).toEqual(["done", "refused"]);
    expect(askedClicks).toEqual(["buy Buy now"]);
    expect((await mine.look(anna, id)).text).not.toContain("bought");
  }, 120_000);

  it("asks the user before OK when the click before it was risky, and not otherwise", async () => {
    const press = async (name: string) => {
      const seen = await desk();
      const { observation } = await mine.act(anna, id, seen.stateId, [{ do: "click", element: seen.elements.find((element) => element.name === name)?.ref ?? 0 }]);
      return mine.act(anna, id, observation?.stateId ?? "", [{ do: "answer", dialog: observation?.dialog?.id ?? "", accept: true }]);
    };
    askedDialogs.length = 0;
    expect((await press("More")).steps[0]?.outcome).toBe("done");
    expect(askedDialogs).toEqual([]);
    answer = "deny";
    expect((await press("Delete account")).steps[0]?.outcome).toBe("refused");
    expect(askedDialogs).toEqual([{ kind: "confirm", message: "Really?", risk: "delete_account" }]);
    expect((await press("Next")).steps[0]?.outcome).toBe("refused");
    expect(askedDialogs.at(-1)).toEqual({ kind: "confirm", message: "Pay now?", risk: "buy" });
    // Still open, and Cancel needs nobody.
    const waiting = await mine.look(anna, id);
    await mine.act(anna, id, waiting.stateId, [{ do: "answer", dialog: waiting.dialog?.id ?? "", accept: false }]);
    expect((await mine.look(anna, id)).text).toContain('"next false"');
    answer = "allow";
    expect((await press("Delete account")).steps[0]?.outcome).toBe("done");
    expect((await mine.look(anna, id)).text).toContain('"gone true"');
  }, 120_000);
});
