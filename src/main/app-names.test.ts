import { describe, expect, it, vi } from "vitest";
import type { AppNames } from "../shared/app-names.js";
import { AppNameStore } from "./app-names.js";

function files(saved?: string) {
  const store = new Map<string, string>(saved === undefined ? [] : [["names.json", saved]]);
  return { read: (name: string) => store.get(name), write: (name: string, text: string) => void store.set(name, text) };
}

describe("AppNameStore", () => {
  it("asks each phone once, only for missing names, and remembers them", async () => {
    const disk = files();
    const ask = vi.fn<(serial: string) => Promise<AppNames>>(async () => ({ "com.example.app": "Example" }));
    const changed = vi.fn<(names: AppNames) => void>();
    const store = new AppNameStore(disk, ask, changed);
    await store.want([], ["PHONE"]);
    expect(ask).not.toHaveBeenCalled();
    await store.want(["com.example.app"], ["PHONE", "OTHER"]);
    await store.want(["com.missing.app"], ["PHONE"]);
    expect(ask.mock.calls).toEqual([["PHONE"]]);
    expect(changed).toHaveBeenCalledOnce();
    expect(new AppNameStore(disk, ask, changed).names()).toEqual({ "com.example.app": "Example" });
  });

  it("goes on without names when the phone or the file is broken", async () => {
    const store = new AppNameStore(files("{"), () => Promise.reject(new Error("gone")), () => undefined);
    await store.want(["com.example.app"], ["PHONE"]);
    expect(store.names()).toEqual({});
  });
});
