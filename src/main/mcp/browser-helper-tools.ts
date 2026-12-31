import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { AdapterReading } from "../../shared/adapters/state.js";
import { helperReadingText } from "../../shared/helpers.js";
import { formatScope, parseScope, scopeCovers, scopeFromDriver, scopeLabel } from "../../shared/scope.js";
import type { AgentSession } from "../agents/identity.js";
import type { Browsers } from "../core/browsers.js";
import type { Desktops } from "../core/desktops.js";
import type { Action, ActionKind, Observation } from "../drivers/contract.js";
import type { HostActResult } from "../drivers/host.js";
import { DriverHelper, type DriverHelperHost, type DriverMove } from "../helpers/driver-helper.js";
import type { HelperStore } from "../helpers/helper-store.js";
import type { HelperRoom } from "../helpers/locked-room.js";

type HelperTarget = "browser" | "app";

const targets = {
  browser: z.string().regex(/^browser-[1-9]$/).describe("From browser_open, such as browser-1."),
  app: z.string().regex(/^app-\d{1,5}$/).describe("From desktop_apps, such as app-1."),
} as const;
const moveSchema = z.union([
  z.string().trim().min(1).max(200),
  z.object({ do: z.string().trim().min(1).max(200), when: z.string().trim().min(1).max(200).optional() }).strict(),
]);

function schemasFor(field: HelperTarget) {
  const target = targets[field];
  return {
    state: z
      .object({
        [field]: target,
        condition: z.string().trim().min(1).max(200).optional().describe("Wait until this is true over the helper's values, such as total >= 10."),
        timeout_ms: z.number().int().min(100).max(55_000).default(30_000),
      })
      .strict(),
    act: z
      .object({
        [field]: target,
        action: z.string().trim().min(1).max(200).optional().describe("One action from the state tool, such as search."),
        actions: z.array(moveSchema).min(1).max(10).optional().describe("Several actions in order, each a name or { do, when }."),
        timeout_ms: z.number().int().min(100).max(50_000).default(20_000),
      })
      .strict(),
  };
}

const BROWSER_SCHEMAS = schemasFor("browser");
const DESKTOP_SCHEMAS = schemasFor("app");

const DESCRIPTIONS = {
  browser_state:
    "Reads the allowed website helper: screen, values, actions and rows, marked as page content. With condition, waits until it is true over the values. The user must have allowed this exact code in Settings, Apps. Without a helper use browser_look.",
  browser_do:
    "Does named actions from browser_state in order, through the same permissions, questions, log and cursor as browser_act. Stops when paused or the page leaves the helper's site. Returns the new state and changes.",
  desktop_state:
    "Reads the allowed program helper: screen, values, actions and rows, marked as page content. With condition, waits until it is true over the values. The user must have allowed this exact code in Settings, Apps. Without a helper use desktop_look.",
  desktop_do:
    "Does named actions from desktop_state in order, through the same permissions, questions, log and cursor as desktop_act. Stops when paused or the user takes over. Returns the new state and changes.",
};

function toolsFor(field: HelperTarget, prefix: "browser" | "desktop", schemas: { state: z.ZodType; act: z.ZodType }): readonly Tool[] {
  const names = { state: `${prefix}_state`, act: `${prefix}_do` } as const;
  return [
    {
      name: names.state,
      description: DESCRIPTIONS[names.state],
      inputSchema: z.toJSONSchema(schemas.state, { io: "input" }) as Tool["inputSchema"],
      annotations: { readOnlyHint: true },
    },
    {
      name: names.act,
      description: DESCRIPTIONS[names.act],
      inputSchema: z.toJSONSchema(schemas.act, { io: "input" }) as Tool["inputSchema"],
    },
  ];
}

export const BROWSER_HELPER_TOOLS: readonly Tool[] = toolsFor("browser", "browser", BROWSER_SCHEMAS);
export const DESKTOP_HELPER_TOOLS: readonly Tool[] = toolsFor("app", "desktop", DESKTOP_SCHEMAS);

const text = (message: string): CallToolResult => ({ content: [{ type: "text", text: message }] });

type ScopedHelperStore = Pick<HelperStore, "allowed" | "waitsFor" | "list">;

export interface ScopedHelperService {
  readonly store: ScopedHelperStore;
  readonly room: HelperRoom;
  open(agent: AgentSession, scope: string, targetId: string, host: DriverHelperHost): DriverHelper;
}

interface HelperChoice {
  readonly scope: string;
  readonly waiting: boolean;
}

/** The allowed helper that covers this page: its own site first, then a parent domain. */
function helperForPage(store: ScopedHelperStore, pageScope: string): HelperChoice | undefined {
  const list = store.list();
  const covering = list
    .filter((item) => item.allowed !== undefined && scopeCovers(item.scope, pageScope))
    .toSorted((a, b) => (parseScope(b.scope)?.target.length ?? 0) - (parseScope(a.scope)?.target.length ?? 0));
  const allowed = covering[0];
  if (allowed !== undefined) return { scope: allowed.scope, waiting: false };
  if (store.allowed(pageScope) !== undefined) return { scope: pageScope, waiting: false };
  const waiting = store.waitsFor(pageScope)
    ? pageScope
    : list.find((item) => item.allowed === undefined && item.waiting !== undefined && scopeCovers(item.scope, pageScope))?.scope;
  return waiting === undefined ? undefined : { scope: waiting, waiting: true };
}

function scopeOf(raw: string | undefined, kind: "browser" | "desktop"): string | undefined {
  const fromScope = scopeFromDriver(raw, kind === "browser" ? "browser" : "desktop", kind === "browser" ? "web" : "desktop");
  return fromScope === undefined ? undefined : formatScope(fromScope);
}

function stateText(reading: AdapterReading): string {
  return helperReadingText(reading);
}

export interface ScopedHelperTarget {
  readonly prefix: "browser" | "desktop";
  readonly kind: "browser" | "desktop";
  readonly look: (id: string, request?: { readonly all?: boolean | "helper" }) => Promise<Observation>;
  readonly scope: (id: string) => Promise<string | undefined>;
  readonly act: (id: string, stateId: string, actions: readonly Action[]) => Promise<HostActResult>;
  readonly check: (id: string) => void;
  readonly actions: (id: string) => readonly ActionKind[];
  readonly noun: string;
}

interface ScopedToolTarget extends ScopedHelperTarget {
  readonly field: HelperTarget;
  readonly schemas: { state: z.ZodType; act: z.ZodType };
}

/** Opens the allowed helper for a page or program, without running anything yet. */
export async function openScopedHelper(
  helpers: ScopedHelperService | undefined,
  agent: AgentSession,
  target: ScopedHelperTarget,
  targetId: string,
): Promise<DriverHelper> {
  const pageScope = scopeOf(await target.scope(targetId), target.kind);
  if (pageScope === undefined) throw new Error(`This ${target.noun} has no scope a helper can work in.`);
  if (helpers === undefined) throw new Error("Written helpers aren't available in this copy of Ghosthands.");
  const found = helperForPage(helpers.store, pageScope);
  if (found === undefined) throw new Error(`There is no helper for ${scopeLabel(pageScope)}. Use ${target.prefix}_look and ${target.prefix}_act, or save one with save_helper.`);
  if (found.waiting) throw new Error(`The helper for ${scopeLabel(found.scope)} waits for the user's OK. Ask them to look at it in Settings, Apps.`);
  if (helpers.store.allowed(found.scope) === undefined) throw new Error(`There is no helper for ${scopeLabel(pageScope)}.`);
  const host: DriverHelperHost = {
    kind: target.kind,
    capabilities: { actions: target.actions(targetId) },
    now: Date.now,
    sleep: (ms) => new Promise((resolve) => void setTimeout(resolve, ms)),
    observe: (request) => target.look(targetId, request),
    act: (stateId, actions) => target.act(targetId, stateId, actions),
    check: () => target.check(targetId),
    size: () => undefined,
    show: () => undefined,
  };
  return helpers.open(agent, found.scope, targetId, host);
}

/** Runs actions through the same helper path as browser_do and desktop_do. */
export async function playScopedHelper(
  helpers: ScopedHelperService | undefined,
  agent: AgentSession,
  target: ScopedHelperTarget,
  targetId: string,
  moves: readonly DriverMove[],
  timeoutMs: number,
): Promise<{ readonly helper: DriverHelper; readonly played: Awaited<ReturnType<DriverHelper["play"]>> }> {
  const helper = await openScopedHelper(helpers, agent, target, targetId);
  const played = await helper.play(moves, timeoutMs);
  return { helper, played };
}

function registerScopedHelperTools(
  server: McpServer,
  agent: AgentSession,
  helpers: ScopedHelperService | undefined,
  target: ScopedToolTarget,
  answer: (args: unknown, work: () => Promise<CallToolResult>) => Promise<CallToolResult>,
): void {
  const stateName = `${target.prefix}_state`;
  const actName = `${target.prefix}_do`;
  const fields = target.schemas;

  server.registerTool(stateName, { inputSchema: fields.state }, (args) =>
    answer(args, async () => {
      const targetId = targetIdOf(args, target.field);
      const condition = optionalString(args, "condition");
      const timeoutMs = optionalNumber(args, "timeout_ms") ?? 30_000;
      const helper = await openScopedHelper(helpers, agent, target, targetId);
      if (condition !== undefined) {
        const waited = await helper.wait(condition, timeoutMs);
        const seconds = (waited.waitedMs / 1000).toFixed(1);
        return text(`${waited.met ? `True after ${seconds} s.` : `Not true within ${seconds} s. Call again to keep waiting.`}\n${stateText(waited.state)}`);
      }
      return text(stateText(await helper.read()));
    }),
  );

  server.registerTool(actName, { inputSchema: fields.act }, (args) =>
    answer(args, async () => {
      const targetId = targetIdOf(args, target.field);
      const moves = movesOf(args);
      const timeoutMs = optionalNumber(args, "timeout_ms") ?? 20_000;
      const { played } = await playScopedHelper(helpers, agent, target, targetId, moves, timeoutMs);
      const lines = played.moves.map((move) => {
        const changed = move.changed.length === 0 ? "" : ` (${move.changed.join(", ")})`;
        return move.ok ? `Done: ${move.do}${changed}` : `Failed: ${move.do}. ${JSON.stringify(move.problem ?? "")}${changed}`;
      });
      const output = text([...lines, stateText(played.state)].join("\n"));
      return played.moves.every((move) => move.ok) ? output : { ...output, isError: true };
    }),
  );
}

function argsObject(args: unknown): Record<string, unknown> {
  if (typeof args !== "object" || args === null || Array.isArray(args)) return {};
  const record: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) record[key] = value;
  return record;
}

function movesOf(args: unknown): DriverMove[] {
  const object = argsObject(args);
  const single = typeof object["action"] === "string" ? object["action"] : undefined;
  const raw = object["actions"];
  if ((single === undefined) === (raw === undefined)) throw new Error("Give action or actions, not both.");
  if (single !== undefined) return [{ do: single }];
  if (!Array.isArray(raw)) throw new Error("Give action or actions, not both.");
  return raw.map((item): DriverMove => {
    if (typeof item === "string") return { do: item };
    if (typeof item === "object" && item !== null && "do" in item && typeof item.do === "string") {
      return { do: item.do, ...("when" in item && typeof item.when === "string" ? { when: item.when } : {}) };
    }
    throw new Error("Give each action as a name or { do, when }.");
  });
}

function targetIdOf(args: unknown, field: HelperTarget): string {
  const value = argsObject(args)[field];
  if (typeof value !== "string") throw new Error(`Give ${field}.`);
  return value;
}

function optionalString(args: unknown, key: string): string | undefined {
  const value = argsObject(args)[key];
  return typeof value === "string" ? value : undefined;
}

function optionalNumber(args: unknown, key: string): number | undefined {
  const value = argsObject(args)[key];
  return typeof value === "number" ? value : undefined;
}

/** The tools that run a website's helper. Only there when browsers are turned on. */
export function registerBrowserHelperTools(
  server: McpServer,
  agent: AgentSession,
  browsers: Browsers,
  helpers: ScopedHelperService | undefined,
  answer: (args: unknown, work: () => Promise<CallToolResult>) => Promise<CallToolResult>,
): void {
  registerScopedHelperTools(
    server,
    agent,
    helpers,
    {
      prefix: "browser",
      field: "browser",
      kind: "browser",
      schemas: BROWSER_SCHEMAS,
      look: (id, request) => browsers.look(agent, id, request ?? {}),
      scope: (id) => browsers.helperScope(agent, id),
      act: (id, stateId, actions) => browsers.act(agent, id, stateId, actions),
      check: (id) => browsers.helperCheck(agent, id),
      actions: () => browsers.helperActions(),
      noun: "page",
    },
    answer,
  );
}

/** The tools that run an app's helper on this computer. Only there when desktop control is turned on. */
export function registerDesktopHelperTools(
  server: McpServer,
  agent: AgentSession,
  desktops: Desktops,
  helpers: ScopedHelperService | undefined,
  answer: (args: unknown, work: () => Promise<CallToolResult>) => Promise<CallToolResult>,
): void {
  registerScopedHelperTools(
    server,
    agent,
    helpers,
    {
      prefix: "desktop",
      field: "app",
      kind: "desktop",
      schemas: DESKTOP_SCHEMAS,
      look: (id, request) => desktops.look(agent, id, request),
      scope: (id) => desktops.helperScope(agent, id),
      act: (id, stateId, actions) => desktops.act(agent, id, stateId, actions),
      check: (id) => desktops.helperCheck(agent, id),
      actions: () => desktops.helperActions(),
      noun: "app",
    },
    answer,
  );
}
