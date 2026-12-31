import { describe, expect, it } from "vitest";
import { FirefoxSession, type FirefoxTab } from "./firefox.js";

function tab(page: (ask: { readonly do: string }) => unknown): FirefoxTab {
  return {
    open: () => true,
    now: () => undefined,
    page: async (ask) => page(ask),
    go: async () => undefined,
    picture: async () => new Uint8Array(),
  };
}

describe("Firefox session addresses", () => {
  it("passes the page address and link addresses, also when an older extension sends no link address", async () => {
    const session = new FirefoxSession(
      tab((ask) => {
        if (ask.do !== "look") throw new Error("Unexpected ask.");
        return {
          document: "doc-1",
          address: "https://example.com/list?q=tea",
          changes: 1,
          loading: false,
          title: "List",
          nodes: [
            { key: 1, role: "link", name: "Item", address: "https://example.com/item?token=abc", states: [] },
            { key: 2, role: "link", name: "Old", states: [] },
          ],
        };
      }),
      async () => undefined,
    );
    const seen = await session.observe({ all: true });
    expect(seen.address).toBe("https://example.com/list?q=tea");
    expect(seen.scope).toBe("example.com");
    expect(seen.elements).toEqual([
      { ref: 1, role: "link", name: "Item", address: "https://example.com/item?token=abc" },
      { ref: 2, role: "link", name: "Old" },
    ]);
    expect(seen.text).not.toContain("token=abc");
  });
});
