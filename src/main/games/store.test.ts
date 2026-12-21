import { describe, expect, it } from "vitest";
import { gameProfileSchema, parseGameProfileJson, serializeGameProfile, type GameProfile } from "../../shared/games.js";
import { GameProfileStore, type GameProfileFiles } from "./store.js";

class MemoryFiles implements GameProfileFiles {
  readonly entries = new Map<string, string>();
  list(): readonly string[] {
    return [...this.entries.keys()];
  }
  read(name: string): string | undefined {
    return this.entries.get(name);
  }
  write(name: string, content: string): void {
    this.entries.set(name, content);
  }
  remove(name: string): void {
    this.entries.delete(name);
  }
}

function profile(packageName: string, name: string): GameProfile {
  return gameProfileSchema.parse({
    package: packageName,
    name,
    controls: [
      {
        id: "tap-1",
        label: "Tap",
        kind: "tap",
        position: { x: 0.5, y: 0.5 },
        bindings: [{ type: "key", code: "Space" }],
      },
    ],
  });
}

describe("GameProfileStore", () => {
  it("saves one JSON file per package and lists by name", () => {
    const files = new MemoryFiles();
    const store = new GameProfileStore(files);
    store.save(profile("com.example.zeta", "Zeta"));
    store.save(profile("com.example.alpha", "Alpha"));

    expect([...files.entries.keys()]).toEqual(["com.example.zeta.json", "com.example.alpha.json"]);
    expect(store.list().map((item) => item.name)).toEqual(["Alpha", "Zeta"]);
    expect(files.entries.get("com.example.alpha.json")).toContain('"schemaVersion": 1');
  });

  it("gets, replaces and deletes a profile by package", () => {
    const store = new GameProfileStore(new MemoryFiles());
    store.save(profile("com.example.game", "First"));
    expect(store.get("com.example.game")?.name).toBe("First");

    store.save(profile("com.example.game", "Second"));
    expect(store.list()).toHaveLength(1);
    expect(store.get("com.example.game")?.name).toBe("Second");

    expect(store.delete("com.example.game")).toBe(true);
    expect(store.delete("com.example.game")).toBe(false);
    expect(store.get("com.example.game")).toBeUndefined();
    expect(store.get("../escape")).toBeUndefined();
    expect(store.delete("../escape")).toBe(false);
  });

  it("skips invalid files and mismatched packages", () => {
    const files = new MemoryFiles();
    const store = new GameProfileStore(files);
    store.save(profile("com.example.keep", "Keep"));
    files.write("broken.json", "{ not json");
    files.write("wrong.json", JSON.stringify({ package: "com.example.wrong", name: "No controls", controls: [] }));
    files.write("other.json", serializeGameProfile(profile("com.example.real", "Mismatch")));

    expect(store.list().map((item) => item.package)).toEqual(["com.example.keep"]);
    expect(store.get("com.example.other")).toBeUndefined();
    expect(store.get("com.example.real")).toBeUndefined();
  });

  it("round-trips exported profile JSON", () => {
    const saved = profile("com.example.game", "Round trip");
    expect(parseGameProfileJson(serializeGameProfile(saved))).toEqual(saved);
  });
});
