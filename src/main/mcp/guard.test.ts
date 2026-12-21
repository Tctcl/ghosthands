import { describe, expect, it } from "vitest";
import { guardRequest } from "./guard.js";

const ok = { host: "127.0.0.1:47110", origin: undefined, authorization: "Bearer gh_abc" };

describe("guardRequest", () => {
  it("accepts a local request with a bearer token", () => {
    expect(guardRequest(ok, 47110)).toEqual({ ok: true, token: "gh_abc" });
    expect(guardRequest({ ...ok, host: "localhost:47110" }, 47110).ok).toBe(true);
  });

  it("rejects other hosts, browser origins and missing tokens", () => {
    expect(guardRequest({ ...ok, host: "evil.example:47110" }, 47110)).toMatchObject({ ok: false, status: 403 });
    expect(guardRequest({ ...ok, host: "127.0.0.1:1234" }, 47110)).toMatchObject({ ok: false, status: 403 });
    expect(guardRequest({ ...ok, host: undefined }, 47110)).toMatchObject({ ok: false, status: 403 });
    expect(guardRequest({ ...ok, origin: "https://example.com" }, 47110)).toMatchObject({ ok: false, status: 403 });
    expect(guardRequest({ ...ok, authorization: undefined }, 47110)).toMatchObject({ ok: false, status: 401 });
    expect(guardRequest({ ...ok, authorization: "Basic abc" }, 47110)).toMatchObject({ ok: false, status: 401 });
  });
});
