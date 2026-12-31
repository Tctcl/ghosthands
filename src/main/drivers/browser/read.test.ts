import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import type { ReadBatch, ReadPage, ReadResult } from "../../../shared/extract/types.js";
import { parseHtml } from "../../../shared/extract/test/html.js";
import { ReadStepStopped, type Driver, type Session, type Target } from "../contract.js";
import { DriverHost, type ActionLogEntry, type HostAgent, type HostRules } from "../host.js";
import { FirefoxSession, type FirefoxTab } from "./firefox.js";
import { extractionExpressionFor, readNeedsRetry } from "./read.js";

const anna: HostAgent = { id: "1", name: "anna" };
const TAB = { kind: "fake", id: "fake-1" };

function fakeDriver(read: (batch: ReadBatch, signal: AbortSignal) => Promise<ReadResult>): Driver {
  const session: Session = {
    connected: () => true,
    observe: async () => ({ stateId: "s", elements: [], text: "" }),
    act: async () => ({ steps: [] }),
    read,
    releaseAll: async () => undefined,
    close: async () => undefined,
  };
  return {
    kind: "fake",
    capabilities: { actions: [], streams: [], maxTargets: 1 },
    discover: async (): Promise<readonly Target[]> => [{ id: "fake-1", name: "Fake", running: true }],
    open: async () => session,
  };
}

function makeHost(read: (batch: ReadBatch, signal: AbortSignal) => Promise<ReadResult>, rules: Partial<HostRules>) {
  const log: ActionLogEntry[] = [];
  const host = new DriverHost({
    drivers: [fakeDriver(read)],
    rules: {
      permission: async (question) => rules.permission?.(question) ?? true,
      risk: (context) => rules.risk?.(context),
      confirm: async (context, risk) => rules.confirm?.(context, risk) ?? false,
      watched: () => rules.watched?.(anna, TAB) ?? true,
      draw: async (context) => rules.draw?.(context),
      log: (entry) => {
        log.push(entry);
        rules.log?.(entry);
      },
    },
  });
  return { host, log };
}

describe("DriverHost.read", () => {
  it("asks permission and draws per website, logs each page, and hands the pages back", async () => {
    const scopes: (string | undefined)[] = [];
    const draws: string[] = [];
    const seenBatch: ReadBatch[] = [];
    const read = async (batch: ReadBatch): Promise<ReadResult> => {
      seenBatch.push(batch);
      const pages: ReadPage[] = [];
      for (const [index, address] of (batch.addresses ?? []).entries()) {
        const scope = new URL(address).host;
        await batch.onStep({ index, address, scope });
        const page: ReadPage = { requested: address, address, title: "T", site: scope, readAt: "2026-12-30T12:00:00.000Z", what: batch.what, text: `text ${index}` };
        pages.push(page);
        batch.onResult?.(index, page);
      }
      return { pages };
    };
    const { host, log } = makeHost(read, {
      permission: async ({ scope }) => {
        if (scope !== undefined) scopes.push(scope);
        return true;
      },
      draw: async ({ step }) => {
        draws.push(step.scope ?? "-");
      },
    });
    const result = await host.read(anna, TAB, { addresses: ["https://a.test/one", "https://b.test/two"], what: "text" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages.map((page) => page.text)).toEqual(["text 0", "text 1"]);
    expect(scopes).toEqual(["a.test", "a.test", "b.test", "b.test"]);
    expect(draws).toEqual(["a.test", "b.test"]);
    expect(seenBatch[0]?.what).toBe("text");
    expect(log.filter((entry) => entry.phase === "sending").map((entry) => entry.phase === "sending" ? entry.action : "")).toEqual(["read https://a.test/one", "read https://b.test/two"]);
    expect(log.filter((entry) => entry.phase === "ended").map((entry) => entry.phase === "ended" ? entry.outcome : "")).toEqual(["done", "done"]);
  });

  it("refuses more than 10 addresses and asks again for a final site after a redirect", async () => {
    const read = async (batch: ReadBatch): Promise<ReadResult> => ({
      pages: [
        {
          requested: batch.addresses?.[0],
          address: "https://other.test/landing",
          title: "Landing",
          site: "other.test",
          readAt: "2026-12-30T12:00:00.000Z",
          what: "text",
          text: "secret landing text",
        },
      ],
    });
    const { host } = makeHost(read, {
      permission: async ({ scope }) => scope !== "other.test",
    });
    const tooMany = await host.read(anna, TAB, { addresses: Array.from({ length: 11 }, (_, index) => `https://a.test/${index}`) });
    expect(tooMany).toMatchObject({ ok: false, outcome: "refused", reason: "limit" });
    const result = await host.read(anna, TAB, { addresses: ["https://start.test/"] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages[0]).toMatchObject({ site: "other.test", error: expect.stringContaining("can't see other.test") });
    expect(result.pages[0]?.title).toBeUndefined();
    expect(result.pages[0]?.address).toBeUndefined();
    expect(result.pages[0]?.text).toBeUndefined();
  });

  function scriptedRead(state: { opened: string[]; stopOnResult?: boolean }) {
    return async (batch: ReadBatch, signal: AbortSignal): Promise<ReadResult> => {
      const pages: ReadPage[] = [];
      for (const [index, address] of (batch.addresses ?? []).entries()) {
        if (signal.aborted) break;
        const scope = new URL(address).host;
        try {
          await batch.onStep({ index, address, scope });
        } catch (error) {
          if (error instanceof ReadStepStopped) {
            if (error.page !== undefined) {
              pages.push(error.page);
              await batch.onResult?.(index, error.page);
            }
            break;
          }
          throw error;
        }
        state.opened.push(address);
        const page: ReadPage = { requested: address, address, title: "T", site: scope, readAt: "2026-12-30T12:00:00.000Z", what: batch.what, text: `text ${index}` };
        pages.push(page);
        const decision = await batch.onResult?.(index, page);
        if (decision?.page !== undefined) pages[index] = decision.page;
        if (decision?.stop !== undefined) break;
      }
      return { pages };
    };
  }

  it("needs control permission like goto before opening an address, so a view-only agent opens nothing", async () => {
    const state = { opened: [] as string[] };
    const capabilities: string[] = [];
    const { host } = makeHost(scriptedRead(state), {
      permission: async ({ capability }) => {
        capabilities.push(capability);
        return capability === "view";
      },
    });
    const result = await host.read(anna, TAB, { addresses: ["https://a.test/one"], what: "text" });
    expect(result).toMatchObject({ ok: false, outcome: "refused", reason: "permission" });
    expect(state.opened).toEqual([]);
    expect(capabilities).toContain("control");
  });

  it("runs risk and confirm checks like goto before opening an address", async () => {
    const state = { opened: [] as string[] };
    const risks: string[] = [];
    const { host } = makeHost(scriptedRead(state), {
      permission: async () => true,
      risk: () => "it spends money",
      confirm: async () => {
        risks.push("asked");
        return false;
      },
    });
    const result = await host.read(anna, TAB, { addresses: ["https://a.test/one"], what: "text" });
    expect(result).toMatchObject({ ok: false, outcome: "refused", reason: "permission" });
    expect(state.opened).toEqual([]);
    expect(risks).toEqual(["asked"]);
  });

  it("stops before the next address when paused between page 2 and 3", async () => {
    const state = { opened: [] as string[] };
    let hostRef: DriverHost | undefined;
    const base = scriptedRead(state);
    const read = async (batch: ReadBatch, signal: AbortSignal): Promise<ReadResult> => {
      const wrapped: ReadBatch = {
        ...batch,
        onResult: async (index, page) => {
          const decision = await batch.onResult?.(index, page);
          if (index === 1) void hostRef?.pause();
          return decision;
        },
      };
      return base(wrapped, signal);
    };
    const { host } = makeHost(read, { permission: async () => true });
    hostRef = host;
    const result = await host.read(anna, TAB, { addresses: ["https://a.test/1", "https://b.test/2", "https://c.test/3"], what: "text" });
    expect(result).toMatchObject({ ok: false, outcome: "held", reason: "paused" });
    expect(state.opened).toEqual(["https://a.test/1", "https://b.test/2"]);
  });

  it("keeps pages already read and marks a pending permission as waiting", async () => {
    const state = { opened: [] as string[] };
    const { host } = makeHost(scriptedRead(state), {
      permission: async ({ scope }) => (scope === "b.test" ? "pending" : true),
    });
    const result = await host.read(anna, TAB, {
      addresses: ["https://a.test/1", "https://b.test/2", "https://c.test/3"],
      what: "text",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(state.opened).toEqual(["https://a.test/1"]);
    expect(result.pages).toHaveLength(2);
    expect(result.pages[0]?.text).toBe("text 0");
    expect(result.pages[1]).toMatchObject({ site: "b.test", waiting: true, error: expect.stringContaining("hasn't answered") });
    expect(result.pages[1]?.title).toBeUndefined();
    expect(result.pages[1]?.address).toBeUndefined();
  });

  it("keeps pages already read and marks a pending redirect site as waiting before the next address", async () => {
    const state = { opened: [] as string[] };
    const read = async (batch: ReadBatch, signal: AbortSignal): Promise<ReadResult> => {
      const pages: ReadPage[] = [];
      for (const [index, address] of (batch.addresses ?? []).entries()) {
        if (signal.aborted) break;
        const scope = new URL(address).host;
        try {
          await batch.onStep({ index, address, scope });
        } catch (error) {
          if (error instanceof ReadStepStopped) break;
          throw error;
        }
        state.opened.push(address);
        const targetSite = index === 1 ? "pending.test" : scope;
        const page: ReadPage = {
          requested: address,
          address: `https://${targetSite}/landing`,
          title: "Landing",
          site: targetSite,
          readAt: "2026-12-30T12:00:00.000Z",
          what: "text",
          text: `text ${index}`,
        };
        pages.push(page);
        const decision = await batch.onResult?.(index, page);
        if (decision?.page !== undefined) pages[index] = decision.page;
        if (decision?.stop !== undefined) break;
      }
      return { pages };
    };
    let yes = 0;
    const { host } = makeHost(read, {
      permission: async ({ scope }) => {
        yes += 1;
        return scope !== "pending.test" ? true : "pending";
      },
    });
    const result = await host.read(anna, TAB, {
      addresses: ["https://a.test/1", "https://b.test/2", "https://c.test/3"],
      what: "text",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(state.opened).toEqual(["https://a.test/1", "https://b.test/2"]);
    expect(result.pages).toHaveLength(2);
    expect(result.pages[0]?.text).toBe("text 0");
    expect(result.pages[1]).toMatchObject({ site: "pending.test", waiting: true });
    expect(result.pages[1]?.title).toBeUndefined();
    expect(result.pages[1]?.address).toBeUndefined();
    expect(yes).toBeGreaterThan(0);
  });

  it("stops the read on pause and reports it as held", async () => {
    let calls = 0;
    let paused = false;
    let hostRef: DriverHost | undefined;
    const read = async (batch: ReadBatch, signal: AbortSignal): Promise<ReadResult> => {
      const pages: ReadPage[] = [];
      for (const [index, address] of (batch.addresses ?? []).entries()) {
        if (signal.aborted) break;
        calls += 1;
        await batch.onStep({ index, address, scope: hostOf(address) });
        if (signal.aborted) break;
        pages.push({ requested: address, address, title: "T", site: hostOf(address), readAt: "2026-12-30T12:00:00.000Z", what: "text", text: `text ${index}` });
      }
      return { pages };
    };
    const hostOf = (address: string): string => new URL(address).host;
    const { host } = makeHost(read, {
      draw: async () => {
        if (!paused) {
          paused = true;
          void hostRef?.pause();
        }
      },
    });
    hostRef = host;
    const result = await host.read(anna, TAB, { addresses: ["https://a.test/one", "https://b.test/two"], what: "text" });
    expect(result).toMatchObject({ ok: false, outcome: "held", reason: "paused" });
    expect(calls).toBeLessThanOrEqual(2);
  });

  it("refuses when nobody can see the target", async () => {
    const read = vi.fn<() => Promise<ReadResult>>(async () => ({ pages: [] }));
    const { host } = makeHost(read, { watched: () => false });
    const result = await host.read(anna, TAB, { addresses: ["https://a.test/"], what: "text" });
    expect(result).toMatchObject({ ok: false, outcome: "held", reason: "watcher" });
    expect(read).not.toHaveBeenCalled();
  });
});

describe("readNeedsRetry", () => {
  it("asks to look again for empty text or missing lists and products, but not for a challenge", () => {
    const base = { address: "https://example.test/", title: "" };
    expect(readNeedsRetry({ ...base, text: "" }, "text")).toBe(true);
    expect(readNeedsRetry({ ...base, text: "Hello" }, "text")).toBe(false);
    expect(readNeedsRetry({ ...base, list: [] }, "list")).toBe(true);
    expect(readNeedsRetry({ ...base, list: [{ name: "Lamp" }] }, "list")).toBe(false);
    expect(readNeedsRetry({ ...base, links: [] }, "links")).toBe(true);
    expect(readNeedsRetry({ ...base, links: [{ name: "Lamp", address: "https://shop.test/" }] }, "links")).toBe(false);
    expect(readNeedsRetry({ ...base, products: [{}] }, "product")).toBe(true);
    expect(readNeedsRetry({ ...base, products: [{}], seenPrices: ["49 €"] }, "product")).toBe(false);
    expect(readNeedsRetry({ ...base, products: [{ name: "Lamp" }] }, "product")).toBe(false);
    expect(readNeedsRetry({ ...base, text: "", challenge: { kind: "captcha", reason: "Captcha" } }, "text")).toBe(false);
    expect(readNeedsRetry({ ...base, list: [], challenge: { kind: "blocked", reason: "Blocked" } }, "list")).toBe(false);
  });
});

describe("built extraction function", () => {
  it("works when serialized after esbuild keepNames adds __name helpers", { timeout: 30_000 }, () => {
    const entry = fileURLToPath(new URL("../../../shared/extract/extract.ts", import.meta.url));
    const built = buildSync({
      entryPoints: [entry],
      bundle: true,
      format: "iife",
      globalName: "BuiltExtract",
      platform: "neutral",
      target: "es2024",
      keepNames: true,
      write: false,
    }).outputFiles[0]?.text;
    expect(built).toBeDefined();
    expect(built).toContain("__name");
    const builtFunction = new Function(`${built ?? ""}; return BuiltExtract.extractPage;`)() as (document: unknown, options: unknown) => unknown;
    expect(builtFunction.toString()).toContain("__name");
    const doc = parseHtml(readFileSync(join(import.meta.dirname, "../../../shared/extract/fixtures/article.html"), "utf8"));
    const expression = extractionExpressionFor(builtFunction.toString(), { what: "text", address: "https://example.test/page" });
    const page = new Function("document", `return ${expression}`)(doc) as { readonly text?: string; readonly published?: string };
    expect(page.text).toContain("# How to choose a lamp");
    expect(page.published).toBe("2026-01-15T09:30:00Z");
  });
});

describe("FirefoxSession.read", () => {
  it("asks for a reload when the extension is older and doesn't know extract", async () => {
    const tab: FirefoxTab = {
      open: () => true,
      now: () => undefined,
      page: async (ask) => {
        if (ask.do === "state") return { document: "d1", address: "https://example.test/page", changes: 0, loading: false };
        if (ask.do === "extract") throw new Error("That page request isn't valid.");
        throw new Error("unexpected");
      },
      go: async () => undefined,
      picture: async () => new Uint8Array(),
    };
    const session = new FirefoxSession(tab, async () => undefined);
    const read = session.read;
    expect(read).toBeDefined();
    if (read === undefined) return;
    await expect(read.call(session, { what: "text", onStep: async () => undefined }, new AbortController().signal)).rejects.toThrow(/older than Ghosthands.*Reload/u);
  });

  it("reads the current page and gets the extracted result from the page script", async () => {
    const asks: unknown[] = [];
    const tab: FirefoxTab = {
      open: () => true,
      now: () => undefined,
      page: async (ask) => {
        if (ask.do === "state") return { document: "d1", address: "https://example.test/page", changes: 0, loading: false };
        if (ask.do === "extract") {
          asks.push(ask);
          return {
            address: "https://example.test/page",
            title: "Example",
            site: "example.test",
            products: [{ name: "Lamp", price: "5" }],
          };
        }
        throw new Error("unexpected");
      },
      go: async () => undefined,
      picture: async () => new Uint8Array(),
    };
    const session = new FirefoxSession(tab, async () => undefined);
    const read = session.read;
    expect(read).toBeDefined();
    if (read === undefined) return;
    const steps: string[] = [];
    const result = await read.call(
      session,
      { what: "product", onStep: async (step) => void steps.push(step.address) },
      new AbortController().signal,
    );
    expect(asks).toEqual([{ do: "extract", what: "product" }]);
    expect(steps).toEqual(["https://example.test/page"]);
    expect(result.pages[0]).toMatchObject({ address: "https://example.test/page", title: "Example", site: "example.test", what: "product" });
    expect(result.pages[0]?.products).toEqual([{ name: "Lamp", price: "5" }]);
  });
});
