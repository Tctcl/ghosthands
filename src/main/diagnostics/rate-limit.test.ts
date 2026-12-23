import { describe, expect, it } from "vitest";
import { RepeatLimiter, WindowLimiter } from "./rate-limit.js";

describe("RepeatLimiter", () => {
  it("allows one entry per key per window and carries the suppressed count", () => {
    let now = 0;
    const limiter = new RepeatLimiter(10_000, () => now);
    expect(limiter.check("same")).toEqual({ allowed: true, suppressed: 0 });
    expect(limiter.check("other")).toEqual({ allowed: true, suppressed: 0 });
    now = 1000;
    expect(limiter.check("same").allowed).toBe(false);
    now = 2000;
    expect(limiter.check("same").allowed).toBe(false);
    now = 9999;
    expect(limiter.check("same").allowed).toBe(false);
    now = 10_000;
    expect(limiter.check("same")).toEqual({ allowed: true, suppressed: 3 });
    now = 10_500;
    expect(limiter.check("same").allowed).toBe(false);
  });
});

describe("WindowLimiter", () => {
  it("allows up to the limit per window and reports dropped checks next window", () => {
    let now = 0;
    const limiter = new WindowLimiter(2, 1000, () => now);
    expect(limiter.check("ipc").allowed).toBe(true);
    expect(limiter.check("ipc").allowed).toBe(true);
    expect(limiter.check("ipc").allowed).toBe(false);
    expect(limiter.check("ipc").allowed).toBe(false);
    now = 1000;
    expect(limiter.check("ipc")).toEqual({ allowed: true, suppressed: 2 });
    expect(limiter.check("ipc").allowed).toBe(true);
    expect(limiter.check("ipc").allowed).toBe(false);
  });
});
