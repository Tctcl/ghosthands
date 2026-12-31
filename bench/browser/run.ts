import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { cpus, platform, release, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createSession } from "../../src/main/agents/identity.js";
import { loadConfig } from "../../src/main/config.js";
import { Browsers } from "../../src/main/core/browsers.js";
import { BrowserDriver } from "../../src/main/drivers/browser/driver.js";
import { findBrowser, launchBrowser } from "../../src/main/drivers/browser/launch.js";
import { registerBrowserTools } from "../../src/main/mcp/browser-tools.js";
import { GhosthandsHands, PlaywrightHands, type Call, type Hands } from "./hands.js";
import { PAGES_VERSION, startPages, type Pages, type Seen } from "./pages.js";
import { sentTwice, TASKS } from "./tasks.js";

export const VERSIONS = { "@playwright/mcp": "0.0.88", "gpt-tokenizer": "4.1.2" } as const;
export const TOOLS = ["ghosthands", "playwright-mcp"] as const;
export type ToolName = (typeof TOOLS)[number];
const TASK_LIMIT_MS = 60_000;

interface Result {
  readonly tool: ToolName;
  readonly task: string;
  readonly round: number;
  readonly ok: boolean;
  /** What reached the server, when that was wrong. */
  readonly saw?: Seen["posts"];
  /** Actions that reached the server more than once. */
  readonly sentTwice?: readonly string[];
  /** What stopped the script. The result is still what the server saw. */
  readonly problem?: string;
  readonly ms: number;
  readonly actions: number;
  readonly calls: readonly Call[];
}

export function reader(args: readonly string[]): (name: string) => string | undefined {
  return (name) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined);
}

/** Checks what has to be installed and finds the browser. */
export function prepare(folder: string | undefined): { readonly load: NodeJS.Require; readonly count: (text: string) => number; readonly path: string } {
  const tools = resolve(folder ?? "");
  const load = createRequire(join(tools, "package.json"));
  for (const [name, version] of Object.entries(VERSIONS)) {
    let found = "nothing";
    try {
      found = (JSON.parse(readFileSync(join(tools, "node_modules", name, "package.json"), "utf8")) as { version: string }).version;
    } catch {
      // Said below.
    }
    if (found !== version) throw new Error(`Needs ${name} ${version} in the folder after --tools, found ${found}. See bench/browser/README.md.`);
  }
  const { encode } = load("gpt-tokenizer/encoding/o200k_base") as { encode(text: string): readonly number[] };
  const count = (text: string): number => encode(text).length;

  const { browser: config } = loadConfig();
  const path = findBrowser({ platform: process.platform, chosen: config.path, programFolders: config.programFolders });
  if (path === undefined) throw new Error("No Chrome, Edge or Chromium was found. Set GHOSTHANDS_BROWSER_PATH.");
  return { load, count, path };
}

export async function main(args: readonly string[]): Promise<void> {
  const option = reader(args);
  const { load, count, path } = prepare(option("tools"));
  const rounds = Number(option("rounds") ?? 5);
  const chosen = option("task");
  const defaults = args.includes("--playwright-defaults");
  const forgetful = args.includes("--forgetful");
  const folder = mkdtempSync(join(tmpdir(), "ghosthands-bench-"));
  const pages = await startPages({ forgetful });
  const results: Result[] = [];
  const starts: { readonly tool: ToolName; readonly ms: number }[] = [];
  const definitions: Partial<Record<ToolName, { readonly tools: number; readonly tokens: number }>> = {};
  try {
    for (let round = 1; round <= rounds; round += 1) {
      // Taking turns at going first, so a busy moment of the computer doesn't always hit the same one.
      for (const tool of round % 2 === 1 ? TOOLS : TOOLS.toReversed()) {
        const connected = tool === "ghosthands" ? await ghosthands(path, folder) : await playwright(load.resolve("@playwright/mcp/package.json"), folder, path, defaults);
        const listed = (await connected.client.listTools()).tools;
        definitions[tool] = { tools: listed.length, tokens: count(JSON.stringify(listed)) };
        const hands = tool === "ghosthands" ? new GhosthandsHands(connected.client, count) : new PlaywrightHands(connected.client, count);
        await hands.open();
        starts.push({ tool, ms: hands.calls[0]?.ms ?? 0 });
        for (const task of TASKS) {
          if (chosen !== undefined && task.name !== chosen) continue;
          const result = await one(hands, task, pages, tool, round);
          results.push(result);
          const twice = result.sentTwice === undefined ? "" : `, sent twice: ${result.sentTwice.join(", ")}`;
          console.log(`${round} ${tool} ${task.name}: ${result.ok ? "ok" : "FAILED"} ${result.calls.length} calls ${result.ms} ms${twice}${result.problem === undefined ? "" : ` (${result.problem.slice(0, 200)})`}`);
          if (args.includes("--calls")) console.log(result.calls.map((call) => `    ${call.tool} ${call.ms} ms ${call.answerTokens} tokens${call.error === true ? " error" : ""}`).join("\n"));
        }
        await hands.close();
        await connected.stop();
      }
    }
  } finally {
    pages.close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  console.log(`\n${table(results, definitions, starts)}`);
  const out = option("out");
  if (out === undefined) return;
  const about = {
    date: new Date().toISOString().slice(0, 10),
    pagesVersion: PAGES_VERSION,
    versions: { ...VERSIONS, browser: await browserVersion(path), node: process.version },
    system: { platform: platform(), release: release(), processor: cpus()[0]?.model.trim() },
    tokens: "o200k_base from gpt-tokenizer, on the text of each call and answer. Models count differently.",
    playwrightOptions: defaults ? [] : PLAYWRIGHT_OPTIONS,
    rounds,
    ...(forgetful ? { forgetful: true } : {}),
  };
  writeFileSync(out, `${JSON.stringify({ about, definitions, starts, results }, null, 1)}\n`);
}

async function one(hands: Hands, task: (typeof TASKS)[number], pages: Pages, tool: ToolName, round: number): Promise<Result> {
  const run = `${tool}-${round}-${TASKS.indexOf(task)}`;
  const seen = pages.seen(run);
  hands.calls = [];
  hands.actions = 0;
  let problem: string | undefined;
  let timer: NodeJS.Timeout | undefined;
  const start = performance.now();
  try {
    const work = hands.go(pages.address(run, task.page)).then(() => task.run(hands, seen));
    const limit = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Took too long.")), TASK_LIMIT_MS);
    });
    await Promise.race([work, limit]);
  } catch (error) {
    problem = error instanceof Error ? error.message : String(error);
  }
  clearTimeout(timer);
  const ms = Math.round(performance.now() - start);
  // The page tells the server right after the click.
  await new Promise((done) => void setTimeout(done, 200));
  const ok = task.ok(seen);
  const twice = sentTwice(seen);
  return {
    tool,
    task: task.name,
    round,
    ok,
    ...(ok ? {} : { saw: seen.posts }),
    ...(twice.length === 0 ? {} : { sentTwice: twice }),
    ...(problem === undefined ? {} : { problem }),
    ms,
    actions: hands.actions,
    calls: hands.calls,
  };
}

export interface Connected {
  readonly client: Client;
  stop(): Promise<void>;
}

/** The same tools, host, checks, cursor pause and log lines as in the app. Only the user's answers are given: always yes. */
export async function ghosthands(path: string, folder: string): Promise<Connected> {
  const driver = new BrowserDriver(() => launchBrowser(path, join(folder, "profiles"), { thisComputer: true }));
  const agent = Object.assign(createSession("bench"), { nickname: "bench" });
  const browsers: Browsers = new Browsers({
    driver,
    saved: { list: () => [], remove: async () => undefined },
    dataDir: folder,
    hub: {
      assertAgentCanAct: () => undefined,
      hasSession: () => true,
      askForBrowser: async () => "allow",
      askForBrowserClick: async () => "allow",
      askForBrowserDialog: async () => "allow",
      askForBrowserUpload: async () => "deny",
      noteBrowser: () => undefined,
    },
    send: (event) => {
      if (event.kind === "open") browsers.watch(1, event.browser.id, true);
    },
    draw: () => undefined,
    clipboard: { read: async () => "", write: async () => undefined },
    appendLog: () => undefined,
  });
  const server = new McpServer({ name: "ghosthands", version: "0" });
  registerBrowserTools(server, agent, browsers, async (_args, work) => {
    try {
      return await work();
    } catch (error) {
      return { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true };
    }
  });
  const client = new Client({ name: "bench", version: "0" });
  const [here, there] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(there), client.connect(here)]);
  return {
    client,
    stop: async () => {
      for (const { id } of browsers.list()) await browsers.end(id);
    },
  };
}

/** Without a window and without keeping a profile, like the other side. Everything else as it comes. */
const PLAYWRIGHT_OPTIONS = ["--headless", "--isolated"];

export async function playwright(manifest: string, folder: string, path: string, defaults: boolean): Promise<Connected> {
  const client = new Client({ name: "bench", version: "0" });
  const cwd = mkdtempSync(join(folder, "playwright-"));
  const options = defaults ? [] : [...PLAYWRIGHT_OPTIONS, "--executable-path", path];
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(manifest, "..", "cli.js"), ...options], cwd, stderr: "ignore" }));
  return { client, stop: () => Promise.resolve() };
}

export async function browserVersion(path: string): Promise<string> {
  const folder = mkdtempSync(join(tmpdir(), "ghosthands-bench-"));
  const browser = await launchBrowser(path, folder);
  const { product } = await browser.cdp.send<{ product: string }>("Browser.getVersion");
  await browser.close();
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  return product.replace("Headless", "");
}

const middle = (values: readonly number[]): number => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

function table(results: readonly Result[], definitions: Partial<Record<ToolName, { readonly tools: number; readonly tokens: number }>>, starts: readonly { readonly tool: ToolName; readonly ms: number }[]): string {
  const rows = TASKS.filter((task) => results.some((result) => result.task === task.name)).map((task) => {
    const cells = TOOLS.map((tool) => {
      const mine = results.filter((result) => result.tool === tool && result.task === task.name);
      const of = (value: (result: Result) => number): number => middle(mine.map(value));
      return {
        ok: `${mine.filter((result) => result.ok).length}/${mine.length}`,
        calls: of((result) => result.calls.length),
        read: of((result) => sum(result.calls.map((call) => call.answerTokens))),
        sent: of((result) => sum(result.calls.map((call) => call.sentTokens))),
        ms: of((result) => result.ms),
        perAction: of((result) => Math.round(result.ms / Math.max(1, result.actions))),
      };
    });
    const both = (key: "ok" | "calls" | "read" | "sent" | "ms" | "perAction"): string => cells.map((cell) => cell[key]).join(" / ");
    return `| ${task.name} | ${both("ok")} | ${both("calls")} | ${both("read")} | ${both("sent")} | ${both("ms")} | ${both("perAction")} |`;
  });
  return [
    "Each cell: Ghosthands / Playwright MCP. Medians.",
    "",
    "| Task | Success | Calls | Answer tokens | Sent tokens | Time in ms | ms per action |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
    ...TOOLS.map((tool) => `${tool}: ${definitions[tool]?.tools ?? 0} tools described in ${definitions[tool]?.tokens ?? 0} tokens, browser ready after ${middle(starts.filter((start) => start.tool === tool).map(({ ms }) => ms))} ms`),
  ].join("\n");
}
