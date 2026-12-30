import { describe, expect, it } from "vitest";
import type { WrittenHelper } from "../../../../shared/written-helpers.js";
import { appIcon, appsOf, nameOf } from "./AppsSettings";
import type { Known } from "./AppsSettings";

const version = (scope: string) => ({
  scope,
  name: "Reader",
  about: "Reads things on this scope and reports them.",
  pictures: [],
  code: "function read() { return null; }",
  hash: "a".repeat(64),
  madeBy: "claude",
  date: "2026-12-30",
});

function known(helpers: readonly WrittenHelper[]): Known {
  return { adapters: [], maps: [], helpers, pages: [] };
}

describe("setting apps list with helpers", () => {
  it("lists a website helper with its host name and globe icon", () => {
    const helpers: WrittenHelper[] = [{ scope: "web:example.com", allowed: version("web:example.com") }];
    const [web] = appsOf(known(helpers));
    if (web === undefined) throw new Error("No entry.");
    expect(web).toMatchObject({ scope: "web:example.com", kind: "web", helper: { scope: "web:example.com" } });
    expect(nameOf(web, {})).toBe("example.com");
    expect(appIcon(web)).toBe("globe");
  });

  it("lists a desktop helper with the program name and monitor icon", () => {
    const helpers: WrittenHelper[] = [{ scope: "desktop:example.exe", allowed: version("desktop:example.exe") }];
    const [desktop] = appsOf(known(helpers));
    if (desktop === undefined) throw new Error("No entry.");
    expect(desktop).toMatchObject({ scope: "desktop:example.exe", kind: "desktop" });
    expect(nameOf(desktop, {})).toBe("example");
    expect(appIcon(desktop)).toBe("monitor");
  });

  it("keeps an Android helper with its app and shows its known app name", () => {
    const helpers: WrittenHelper[] = [{ scope: "android:com.example.app", package: "com.example.app", allowed: version("android:com.example.app") }];
    const [app] = appsOf(known(helpers));
    if (app === undefined) throw new Error("No entry.");
    expect(app).toMatchObject({ scope: "android:com.example.app", kind: "android", package: "com.example.app" });
    expect(nameOf(app, { "com.example.app": "Example" })).toBe("Example");
    expect(appIcon(app)).toBeUndefined();
  });
});
