import { describe, expect, it } from "vitest";
import { fuzzyScoreText, rankByQuery } from "./search";

interface TestItem {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly keywords?: readonly string[];
}

function item(
  id: string,
  title: string,
  extras: { readonly subtitle?: string; readonly keywords?: readonly string[] } = {},
): TestItem {
  return {
    id,
    title,
    ...(extras.subtitle === undefined ? {} : { subtitle: extras.subtitle }),
    ...(extras.keywords === undefined ? {} : { keywords: extras.keywords }),
  };
}

describe("fuzzy command search ranking", () => {
  it("ranks exact, prefix, substring and subsequence title matches in that order", () => {
    const items = [
      item("subsequence", "Only pen"),
      item("substring", "Reopen"),
      item("prefix", "Open a room"),
      item("exact", "Open"),
    ];
    expect(rankByQuery("open", items).map((entry) => entry.id)).toEqual([
      "exact",
      "prefix",
      "substring",
      "subsequence",
    ]);
  });

  it("keeps title matches ahead of keyword matches and drops non-matches", () => {
    const items = [
      item("keyword", "Capture", { keywords: ["screenshot", "screen grab"] }),
      item("title", "Take a screenshot"),
      item("unrelated", "Record a macro"),
    ];
    const ranked = rankByQuery("screenshot", items);
    expect(ranked.map((entry) => entry.id)).toEqual(["title", "keyword"]);
    expect(fuzzyScoreText("screenshot", "unrelated text")).toBeUndefined();
  });

  it("matches every token across title, subtitle and keywords regardless of order", () => {
    const items = [
      item("phone-only", "Phone screen", { subtitle: "Pixel 7 Pro" }),
      item("camera-pixel", "Back camera", { subtitle: "Pixel 7 Pro" }),
      item("camera-generic", "Front camera", { subtitle: "Galaxy S23" }),
    ];
    expect(rankByQuery("camera pixel", items).map((entry) => entry.id)).toEqual(["camera-pixel"]);
    expect(rankByQuery("pixel camera", items).map((entry) => entry.id)).toEqual(["camera-pixel"]);
  });

  it("scores a boundary substring above an inner substring", () => {
    const boundary = fuzzyScoreText("camera", "Back camera");
    const inner = fuzzyScoreText("camera", "Photocamera");
    expect(boundary).toBeDefined();
    expect(inner).toBeDefined();
    if (boundary === undefined || inner === undefined) return;
    expect(boundary).toBeGreaterThan(inner);
  });

  it("is case and accent insensitive", () => {
    const items = [item("audio", "Áudio routing")];
    expect(rankByQuery("AUDIO", items).map((entry) => entry.id)).toEqual(["audio"]);
    expect(rankByQuery("audio", items).map((entry) => entry.id)).toEqual(["audio"]);
  });

  it("returns every item in order for an empty query and nothing for unmatched text", () => {
    const items = [item("a", "Back"), item("b", "Home"), item("c", "Recents")];
    expect(rankByQuery("   ", items).map((entry) => entry.id)).toEqual(["a", "b", "c"]);
    expect(rankByQuery("zzzz", items)).toEqual([]);
  });
});
