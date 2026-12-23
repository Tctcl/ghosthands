import { describe, expect, it } from "vitest";
import { connectedAgents, createSession, nextSlot, slugNickname, uniqueNickname } from "./identity.js";

describe("slugNickname", () => {
  it("lowercases, replaces runs and trims to 32 characters", () => {
    expect(slugNickname("Claude Code")).toBe("claude-code");
    expect(slugNickname("  My__Agent!!  ")).toBe("my-agent");
    expect(slugNickname("a".repeat(40))).toBe("a".repeat(32));
    expect(slugNickname("a".repeat(31) + " b")).toBe("a".repeat(31));
  });

  it("falls back to agent", () => {
    expect(slugNickname(undefined)).toBe("agent");
    expect(slugNickname("")).toBe("agent");
    expect(slugNickname("!!!")).toBe("agent");
  });

  it("never lets an agent take the user's name", () => {
    expect(slugNickname("you")).toBe("agent");
    expect(slugNickname(" YOU! ")).toBe("agent");
    expect(slugNickname("youtube")).toBe("youtube");
  });
});

describe("uniqueNickname", () => {
  it("keeps a free name and appends -2, -3 when taken", () => {
    expect(uniqueNickname("codex", [])).toBe("codex");
    expect(uniqueNickname("codex", ["codex"])).toBe("codex-2");
    expect(uniqueNickname("codex", ["codex", "codex-2"])).toBe("codex-3");
  });

  it("keeps suffixed names within 32 characters", () => {
    const base = "a".repeat(32);
    const result = uniqueNickname(base, [base]);
    expect(result).toHaveLength(32);
    expect(result.endsWith("-2")).toBe(true);
  });
});

describe("nextSlot", () => {
  it("hands out colour slots in order and reuses free ones", () => {
    expect(nextSlot([])).toBe(1);
    expect(nextSlot([1, 2])).toBe(3);
    expect(nextSlot([2])).toBe(1);
    expect(nextSlot([1, 2, 3, 4])).toBe(1);
    expect(nextSlot([1, 2, 3, 4, 1])).toBe(2);
  });
});

describe("connectedAgents", () => {
  it("lists nicknames and slots", () => {
    const session = createSession("s1");
    session.nickname = "codex";
    session.slot = 2;
    expect(connectedAgents([session])).toEqual([{ nickname: "codex", slot: 2 }]);
  });

  it("creates a verified, locked session from a named token", () => {
    const session = createSession("s1", { kind: "named", id: "t1", name: "Nightly Check", slot: 3 });
    expect(session).toMatchObject({
      nickname: "nightly-check",
      slot: 3,
      verified: true,
      nameLocked: true,
    });
    expect(connectedAgents([session])).toEqual([{ nickname: "nightly-check", slot: 3, verified: true }]);
    expect(createSession("s2", { kind: "shared" })).toEqual({ id: "s2", nickname: "agent", slot: 1 });
  });
});
