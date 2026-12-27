import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { PAGES_VERSION, startPages, type Seen } from "./pages.js";
import { browserVersion, ghosthands, playwright, prepare, reader, TOOLS, VERSIONS, type ToolName } from "./run.js";
import { sentTwice, TASKS } from "./tasks.js";

/** The same tasks, done by a model in OpenCode that has nothing but the tools of one side. */

const TASK_LIMIT_MS = 180_000;
const INSTRUCTIONS = "You do one task in a web browser with the tools you have. Do exactly what is asked, then stop with one short sentence.";

interface ModelCall {
  readonly tool: string;
  readonly args: string;
  readonly ms: number;
  readonly answerTokens: number;
  /** The start of the answer. */
  readonly answer: string;
  /** The tool said that it went wrong. */
  readonly error?: true;
}

interface Tokens {
  input: number;
  cached: number;
  output: number;
}

interface ModelResult {
  readonly tool: ToolName;
  readonly task: string;
  readonly round: number;
  readonly ok: boolean;
  readonly saw?: Seen["posts"];
  readonly sentTwice?: readonly string[];
  readonly problem?: string;
  readonly ms: number;
  readonly turns: number;
  readonly tokens: Tokens;
  readonly said: string;
  readonly calls: readonly ModelCall[];
}

export async function main(args: readonly string[]): Promise<void> {
  const option = reader(args);
  const model = option("model") ?? "";
  if (!/^[\w.-]+\/[\w.-]+$/.test(model)) throw new Error("--model needs provider/model, for example opencode-go/deepseek-v4.1-flash.");
  const { load, count, path } = prepare(option("tools"));
  const program = option("opencode") ?? "opencode";
  const rounds = Number(option("rounds") ?? 1);
  const only = option("only");
  const sides = TOOLS.filter((tool) => only === undefined || only === tool);
  if (sides.length === 0) throw new Error(`--only needs one of ${TOOLS.join(", ")}.`);
  // Tries other words for Ghosthands' tools, without changing the app: {"browser_act": "Does …"}.
  const words = option("describe");
  const descriptions = words === undefined ? {} : (JSON.parse(readFileSync(words, "utf8")) as Record<string, string>);
  const chosen = option("tasks")?.split(",");
  const tasks = TASKS.filter(({ name }) => chosen === undefined || chosen.includes(name));
  const forgetful = args.includes("--forgetful");
  const folder = mkdtempSync(join(tmpdir(), "ghosthands-bench-"));
  const pages = await startPages({ feedback: true, forgetful });
  const results: ModelResult[] = [];
  try {
    for (let round = 1; round <= rounds; round += 1) {
      for (const task of tasks) {
        // Both sides at the same time, so a slow minute of the model's provider hits both.
        const pair = sides.map(async (tool) => {
          const run = `${tool}-${round}-${TASKS.indexOf(task)}`;
          const seen = pages.seen(run);
          const connected = tool === "ghosthands" ? await ghosthands(path, folder) : await playwright(load.resolve("@playwright/mcp/package.json"), folder, path, false);
          const calls: ModelCall[] = [];
          const relay = await startRelay(connected.client, count, calls, tool === "ghosthands" ? descriptions : {}, async (text) => {
            // The button changes once the model has seen it, as in the run without a model.
            if (task.name !== "stale button" || seen.changed || !text.includes("Approve request 1")) return;
            seen.changed = true;
            for (let i = 0; i < 100 && !seen.shown; i += 1) await new Promise((resolve) => void setTimeout(resolve, 20));
          });
          const start = performance.now();
          const outcome = await ask(program, model, join(folder, run), relay, `Open ${pages.address(run, task.page)}. ${task.goal}`);
          const ms = Math.round(performance.now() - start);
          relay.close();
          await connected.stop();
          await connected.client.close();
          const ok = task.ok(seen);
          const twice = sentTwice(seen);
          const result: ModelResult = {
            tool,
            task: task.name,
            round,
            ok,
            ...(ok ? {} : { saw: seen.posts }),
            ...(twice.length === 0 ? {} : { sentTwice: twice }),
            ms,
            ...outcome,
            calls,
          };
          results.push(result);
          const repeated = twice.length === 0 ? "" : `, sent twice: ${twice.join(", ")}`;
          console.log(`${round} ${tool} ${task.name}: ${ok ? "ok" : "FAILED"} ${calls.length} calls, ${calls.filter((call) => call.error !== undefined).length} errors, ${outcome.tokens.input + outcome.tokens.cached} tokens in, ${outcome.tokens.output} out, ${ms} ms${repeated}${outcome.problem === undefined ? "" : ` (${outcome.problem})`}`);
        });
        await Promise.all(pair);
      }
    }
  } finally {
    pages.close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  console.log(`\n${table(results)}`);
  const out = option("out");
  if (out === undefined) return;
  const about = { date: new Date().toISOString().slice(0, 10), model, client: "OpenCode, no other tools", instructions: INSTRUCTIONS, pagesVersion: PAGES_VERSION, versions: { ...VERSIONS, browser: await browserVersion(path), node: process.version }, rounds, ...(forgetful ? { forgetful: true } : {}), ...(words === undefined ? {} : { descriptions }) };
  writeFileSync(out, `${JSON.stringify({ about, results }, null, 1)}\n`);
}

interface Relay {
  readonly url: string;
  readonly token: string;
  close(): void;
}

/** Passes the tools of one side on and writes down each call. Only on this computer, with a token for this one run. */
async function startRelay(client: Client, count: (text: string) => number, calls: ModelCall[], descriptions: Readonly<Record<string, string>>, after: (text: string) => Promise<void>): Promise<Relay> {
  const token = randomBytes(24).toString("hex");
  const listed = (await client.listTools()).tools;
  const unknown = Object.keys(descriptions).filter((name) => !listed.some((tool) => tool.name === name));
  if (unknown.length > 0) throw new Error(`No tool is called ${unknown.join(", ")}.`);
  const tools = listed.map((tool) => ({ ...tool, description: descriptions[tool.name] ?? tool.description }));
  const http = createServer((request, response) => {
    if (request.headers.authorization !== `Bearer ${token}`) {
      response.writeHead(401).end();
      return;
    }
    const server = new Server({ name: "browser", version: "0" }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));
    server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
      const start = performance.now();
      let answer: CallToolResult;
      try {
        answer = (await client.callTool({ name: params.name, arguments: params.arguments ?? {} })) as CallToolResult;
      } catch (error) {
        answer = { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true };
      }
      const text = answer.content.map((part) => (part.type === "text" ? part.text : `[${part.type}]`)).join("\n");
      calls.push({ tool: params.name, args: JSON.stringify(params.arguments ?? {}), ms: Math.round(performance.now() - start), answerTokens: count(text), answer: text.slice(0, 700), ...(answer.isError === true ? { error: true } : {}) });
      await after(text);
      return answer;
    });
    const transport = new StreamableHTTPServerTransport();
    response.on("close", () => void server.close());
    void server.connect(transport as Parameters<typeof server.connect>[0]).then(() => transport.handleRequest(request, response));
  });
  await new Promise<void>((resolve) => void http.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(http.address() as AddressInfo).port}/`,
    token,
    close: () => {
      http.close();
      http.closeAllConnections();
    },
  };
}

/** One session of OpenCode in an empty folder. Its rules shut out every tool but ours, also those of the user's own setup. */
async function ask(program: string, model: string, cwd: string, relay: Relay, message: string): Promise<Pick<ModelResult, "problem" | "turns" | "tokens" | "said">> {
  mkdirSync(cwd);
  writeFileSync(join(cwd, "opencode.json"), JSON.stringify({
    policies: [{ action: "mcp.use", resource: "*", effect: "deny" }, { action: "mcp.use", resource: "bench", effect: "allow" }],
    mcp: { servers: { bench: { type: "remote", url: relay.url, oauth: false, headers: { Authorization: `Bearer ${relay.token}` } } } },
    agents: { bench: { description: "Uses a browser", mode: "primary", model, prompt: INSTRUCTIONS, permissions: [{ action: "*", resource: "*", effect: "deny" }, { action: "bench_*", resource: "*", effect: "allow" }] } },
  }));
  const child = spawn(program, ["run", "--standalone", "--archived", "--agent", "bench", "--model", model, "--format", "json", "--title", "browser benchmark", message], { cwd, stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  const tokens: Tokens = { input: 0, cached: 0, output: 0 };
  let [turns, said, rest] = [0, "", ""];
  let problem: string | undefined;
  child.stdout.on("data", (data: Buffer) => {
    const lines = (rest + data.toString()).split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("{")) continue;
      const event = JSON.parse(line) as { type: string; part?: { text?: string; tokens?: { input: number; output: number; reasoning: number; cache: { read: number } } }; error?: unknown };
      if (event.type === "text") said = event.part?.text ?? "";
      if (event.type === "error") problem = JSON.stringify(event.error).slice(0, 300);
      const used = event.type === "step_finish" ? event.part?.tokens : undefined;
      if (used === undefined) continue;
      turns += 1;
      tokens.input += used.input;
      tokens.cached += used.cache.read;
      tokens.output += used.output + used.reasoning;
    }
  });
  const timer = setTimeout(() => {
    problem = "Took too long.";
    child.kill();
  }, TASK_LIMIT_MS);
  await new Promise<void>((resolve) => {
    child.once("close", () => resolve());
    child.once("error", (error) => {
      problem = error.message;
      resolve();
    });
  });
  clearTimeout(timer);
  return { ...(problem === undefined ? {} : { problem }), turns, tokens, said };
}

/** The one in the middle, or the average of the two there. */
function middle(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const [low = 0, high = 0] = [sorted[Math.floor((sorted.length - 1) / 2)], sorted[Math.floor(sorted.length / 2)]];
  return Math.round((low + high) / 2);
}

function table(results: readonly ModelResult[]): string {
  const names = [...new Set(results.map(({ task }) => task))];
  const row = (label: string, mine: readonly ModelResult[]): string => {
    const cell = (value: (of: readonly ModelResult[]) => number | string): string => TOOLS.map((tool) => value(mine.filter((result) => result.tool === tool))).join(" / ");
    return `| ${[
      label,
      cell((of) => `${of.filter(({ ok }) => ok).length}/${of.length}`),
      cell((of) => middle(of.map(({ calls }) => calls.length))),
      cell((of) => of.flatMap(({ calls }) => calls).filter(({ error }) => error !== undefined).length),
      cell((of) => middle(of.map(({ tokens }) => tokens.input + tokens.cached))),
      cell((of) => middle(of.map(({ tokens }) => tokens.output))),
      cell((of) => (middle(of.map(({ ms }) => ms)) / 1000).toFixed(1)),
    ].join(" | ")} |`;
  };
  return [
    "Each cell: Ghosthands / Playwright MCP. Medians, errors are sums.",
    "",
    "| Task | Success | Calls | Errors | Tokens in | Tokens out | Seconds |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...names.map((name) => row(name, results.filter(({ task }) => task === name))),
    row("All", results),
  ].join("\n");
}
