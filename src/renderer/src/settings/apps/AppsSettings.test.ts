import { describe, expect, it } from "vitest";
import type { KnowledgeFile } from "../../../../shared/knowledge.js";
import type { WrittenHelper } from "../../../../shared/written-helpers.js";
import { appIcon, appsOf, entryIcon, filterApps, nameOf, needsAppsFilter } from "./AppsSettings";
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
    expect(entryIcon(app)).toBe("phone");
  });

  it("lists website and program pages in the same list, even without a helper", () => {
    const page = (file: string, about: KnowledgeFile["about"], name: string, text: string): KnowledgeFile => ({
      file,
      about,
      name,
      kinds: [],
      companies: [],
      entries: [{ id: "abc123", type: "lesson", text }],
      text: "",
    });
    const pages = [
      page("web.example.com.md", "web", "example.com", "The menu is on the left."),
      page("desktop.notes.exe.md", "desktop", "notes.exe", "Save with Ctrl+S."),
      page("kind.editor.md", "kind", "editor", "Editor kind note."),
    ];
    const apps = appsOf({ adapters: [], maps: [], helpers: [], pages });
    expect(apps.map((app) => app.scope)).toEqual(["web:example.com", "desktop:notes.exe"]);
    const website = apps.find((app) => app.kind === "web");
    const program = apps.find((app) => app.kind === "desktop");
    if (website === undefined || program === undefined) throw new Error("Entries missing.");
    expect(website.page?.entries[0]?.text).toBe("The menu is on the left.");
    expect(appIcon(website)).toBe("globe");
    expect(entryIcon(website)).toBe("globe");
    expect(nameOf(program, {})).toBe("notes");
    expect(appIcon(program)).toBe("monitor");
    expect(entryIcon(program)).toBe("monitor");
    expect(filterApps(apps, "menu", "all", {}).map((app) => app.scope)).toEqual(["web:example.com"]);
    expect(filterApps(apps, "", "desktop", {}).map((app) => app.scope)).toEqual(["desktop:notes.exe"]);
    expect(filterApps(apps, "ctrl+s", "web", {})).toEqual([]);
  });

  it("shows search and filter only after ten entries", () => {
    expect(needsAppsFilter(10)).toBe(false);
    expect(needsAppsFilter(11)).toBe(true);
  });
});
