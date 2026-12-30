import { describe, expect, it, vi } from "vitest";
import type { ReadBatch, ReadPage, ReadResult } from "../../../shared/extract/types.js";
import type { Driver, Session, Target } from "../contract.js";
import { DriverHost, type ActionLogEntry, type HostAgent, type HostRules } from "../host.js";
import { FirefoxSession, type FirefoxTab } from "./firefox.js";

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
      confirm: async () => false,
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
    expect(scopes).toEqual(["a.test", "b.test"]);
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
    expect(result.pages[0]?.error).toContain("can't see other.test");
    expect(result.pages[0]?.text).toBeUndefined();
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
