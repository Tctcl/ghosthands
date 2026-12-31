import { describe, expect, it } from "vitest";
import type { ActivityEntry } from "../../shared/agents.js";
import {
  activityTooltip,
  actorOf,
  filterTimeline,
  foldRepeats,
  formatTimelineTime,
  groupTimelineReads,
  mergeTimeline,
  pageReadAddress,
  plainAddress,
  readableAction,
  timelineActorLabel,
  timelineEmptyMessage,
  timelineResult,
  userActivityEntry,
} from "./timeline";

function entry(overrides: Partial<ActivityEntry> & { readonly agentName: string; readonly time: string }): ActivityEntry {
  return {
    slot: 1,
    serial: "SERIAL1",
    deviceName: "Pixel 8",
    tool: "tap",
    summary: "tapped at (412, 880)",
    ok: true,
    ...overrides,
  };
}

describe("folding repeats", () => {
  const tap = (index: number, more: Partial<ActivityEntry> = {}) =>
    entry({ agentName: "pixie", time: `2026-12-25T05:14:3${index}.000Z`, tool: "tap_element", summary: `tapped element ${index}`, ...more });

  it("folds the same action in a row and keeps the newest time", () => {
    const rows = foldRepeats([tap(5), tap(4), tap(3)]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ times: 3, entry: { time: "2026-12-25T05:14:35.000Z" } });
  });

  it("keeps other agents, other phones, failures and pictures apart", () => {
    const rows = foldRepeats([tap(6), tap(5, { agentName: "claude" }), tap(4), tap(3, { serial: "SERIAL2" }), tap(2, { ok: false }), tap(1, { hasPicture: true }), tap(0, { hasPicture: true })]);
    expect(rows.map((row) => row.times)).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });
});

describe("grouping page reads", () => {
  const base = {
    agentName: "claude-code",
    time: "2026-12-21T09:41:00.000Z",
    serial: "browser-1",
    tool: "browser_act",
    ok: true,
  };
  const read = (address: string, index: number) =>
    entry({ ...base, time: `2026-12-21T09:41:0${index}.000Z`, summary: `read ${address}` });

  it("reads one page in plain words without the scheme and keeps the full address in the tooltip", () => {
    const one = read("https://www.example.com/shop", 0);
    expect(pageReadAddress(one)).toBe("https://www.example.com/shop");
    expect(readableAction(one)).toBe("Read example.com/shop");
    expect(activityTooltip(one)).toBe("https://www.example.com/shop");
  });

  it("groups five reads from one call into one row with each site and full tooltips", () => {
    const rows = foldRepeats([
      read("https://www.example.com/a", 5),
      read("https://shop.example.org/b", 4),
      read("https://third.example.net/", 3),
      read("https://fourth.example.com/x", 2),
      read("https://fifth.example.com/y?q=1", 1),
    ]);
    const groups = groupTimelineReads(rows);
    expect(groups).toHaveLength(1);
    const group = groups[0];
    expect(group?.kind).toBe("reads");
    if (group?.kind !== "reads") return;
    expect(group.pages).toBe(5);
    expect(group.addresses).toEqual([
      "example.com/a",
      "shop.example.org/b",
      "third.example.net",
      "fourth.example.com/x",
      "fifth.example.com/y?q=1",
    ]);
    expect(group.fullAddresses[0]).toBe("https://www.example.com/a");
    expect(group.rows).toHaveLength(5);
  });

  it("keeps other actions between reads as their own rows", () => {
    const rows = foldRepeats([
      read("https://example.com/a", 3),
      read("https://example.com/b", 2),
      entry({ ...base, time: "2026-12-21T09:41:01.500Z", summary: "goto https://example.com/c" }),
      read("https://example.com/d", 0),
    ]);
    const groups = groupTimelineReads(rows);
    expect(groups.map((group) => group.kind)).toEqual(["reads", "row", "row"]);
  });
});

describe("timeline filters by actor", () => {
  const you = entry({ agentName: "you", actor: "you", time: "2026-12-21T09:41:00.000Z", tool: "key", summary: "pressed Home" });
  const agent = entry({ agentName: "claude-code", actor: "agent", time: "2026-12-21T09:41:02.000Z" });
  const script = entry({ agentName: "nightly-check", actor: "script", time: "2026-12-21T09:41:04.000Z", tool: "run_macro", summary: "ran macro Order coffee" });
  const legacyScript = entry({ agentName: "script-sync", time: "2026-12-21T09:41:06.000Z", tool: "screenshot", summary: "took a screenshot" });
  const legacyYou = entry({ agentName: "user", time: "2026-12-21T09:41:08.000Z", tool: "key", summary: "pressed Back" });
  const all = [you, agent, script, legacyScript, legacyYou];

  it("classifies explicit actors and falls back to names for older entries", () => {
    expect(actorOf(you)).toBe("you");
    expect(actorOf(agent)).toBe("agent");
    expect(actorOf(script)).toBe("script");
    expect(actorOf(legacyScript)).toBe("script");
    expect(actorOf(legacyYou)).toBe("you");
    expect(actorOf(entry({ agentName: "script", time: "2026-12-21T09:41:00.000Z" }))).toBe("script");
  });

  it("returns all entries for All and only matching actors for each filter", () => {
    expect(filterTimeline(all, "all")).toEqual(all);
    expect(filterTimeline(all, "you").map((item) => item.agentName)).toEqual(["you", "user"]);
    expect(filterTimeline(all, "agent").map((item) => item.agentName)).toEqual(["claude-code"]);
    expect(filterTimeline(all, "script").map((item) => item.agentName)).toEqual(["nightly-check", "script-sync"]);
  });

  it("gives each empty filter a plain message", () => {
    expect(timelineEmptyMessage("script")).toBe("No script actions yet.");
    expect(timelineEmptyMessage("you")).toBe("No actions from you yet.");
    expect(timelineEmptyMessage("agent")).toBe("No agent actions yet.");
    expect(timelineEmptyMessage("all")).toContain("No activity yet");
  });
});

describe("readable timeline rows", () => {
  it("rewrites tool summaries into plain steps", () => {
    expect(readableAction(entry({ agentName: "claude-code", time: "2026-12-21T09:41:00.000Z" }))).toBe(
      "Tapped the screen at (412, 880)",
    );
    expect(
      readableAction(
        entry({
          agentName: "claude-code",
          time: "2026-12-21T09:41:00.000Z",
          tool: "type_text",
          summary: "typed 12 characters",
        }),
      ),
    ).toBe("Typed 12 characters");
    expect(
      readableAction(
        entry({
          agentName: "claude-code",
          time: "2026-12-21T09:41:00.000Z",
          tool: "run_macro",
          summary: "ran macro Order coffee",
        }),
      ),
    ).toBe("Ran macro Order coffee");
    expect(
      readableAction(
        entry({
          agentName: "claude-code",
          time: "2026-12-21T09:41:00.000Z",
          tool: "open_room",
          summary: "",
        }),
      ),
    ).toBe("Opened a room");
  });

  it("speaks browser and desktop steps in plain words and keeps the full address for the tooltip", () => {
    const base = { agentName: "claude-code", time: "2026-12-21T09:41:00.000Z", serial: "browser-1", tool: "browser_act" };
    const goto = entry({ ...base, summary: "goto https://www.example.com/shop?token=abc" });
    expect(readableAction(goto)).toBe("Open example.com/shop?token=abc");
    expect(plainAddress("https://example.com/")).toBe("example.com");
    expect(activityTooltip(goto)).toBe("https://www.example.com/shop?token=abc");
    expect(readableAction(entry({ ...base, summary: "back" }))).toBe("Go back");
    expect(readableAction(entry({ ...base, summary: 'click button "Add to cart"' }))).toBe(
      'Click the button "Add to cart"',
    );
    expect(readableAction(entry({ ...base, summary: 'fill 2 searchbox "Search", 22 characters' }))).toBe(
      'Type 22 characters in the search field "Search"',
    );
    expect(readableAction(entry({ ...base, summary: 'fill 2 edit "Your name", 4 characters' }))).toBe(
      'Type 4 characters in the text field "Your name"',
    );
    expect(readableAction(entry({ ...base, summary: 'click listitem "Row 120"' }))).toBe(
      'Click the list item "Row 120"',
    );
    expect(readableAction(entry({ ...base, summary: 'click 3 listitem "Row 120"' }))).toBe(
      'Click the list item "Row 120"',
    );
    expect(readableAction(entry({ ...base, summary: "switch to tab 2" }))).toBe("Switch to tab 2");
    expect(readableAction(entry({ ...base, summary: "press a character key" }))).toBe("Press a key");
  });

  it("says held, paused, failed and done in words", () => {
    const base = { agentName: "claude-code", time: "2026-12-21T09:41:00.000Z" };
    expect(timelineResult(entry({ ...base }))).toBe("Done");
    expect(timelineResult(entry({ ...base, ok: false }))).toBe("Refused or failed");
    expect(timelineResult(entry({ ...base, held: true }))).toBe("Held by you");
    expect(timelineResult(entry({ ...base, paused: true }))).toBe("Paused");
    expect(timelineActorLabel(entry({ ...base, actor: "agent" }))).toBe("claude-code");
    expect(timelineActorLabel(entry({ ...base, agentName: "you", actor: "you" }))).toBe("You");
    expect(timelineActorLabel(entry({ ...base, agentName: "nightly", actor: "script" }))).toBe("nightly");
  });

  it("formats times and merges newest first with a limit", () => {
    const older = entry({ agentName: "a", time: "2026-12-21T09:40:00.000Z" });
    const newer = entry({ agentName: "b", time: "2026-12-21T09:42:00.000Z" });
    const local = userActivityEntry({
      time: "2026-12-21T09:41:00.000Z",
      serial: "SERIAL1",
      deviceName: "Pixel 8",
      summary: "pressed Home",
      tool: "key",
    });
    expect(local.actor).toBe("you");
    expect(local.agentName).toBe("you");
    expect(mergeTimeline([older], [newer, local], 2).map((item) => item.agentName)).toEqual(["b", "you"]);
    expect(formatTimelineTime("not a date")).toBe("not a date");
    expect(formatTimelineTime("2026-12-21T09:41:00.000Z")).toMatch(/\d{2}:\d{2}:\d{2}/);
  });
});
