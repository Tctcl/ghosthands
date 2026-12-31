import { describe, expect, it } from "vitest";
import { macroSchema, type Macro } from "../../shared/macros.js";
import { MacroStore, type MacroFiles } from "./store.js";

class MemoryFiles implements MacroFiles {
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

function macro(id: string, name: string, createdBy = "user"): Macro {
  return macroSchema.parse({
    id,
    name,
    createdBy,
    steps: [{ kind: "wait", ms: 100 }],
  });
}

describe("MacroStore", () => {
  it("saves one JSON file per macro and lists them by name", () => {
    const files = new MemoryFiles();
    const store = new MacroStore(files);
    store.save(macro("b", "Zeta"));
    store.save(macro("a", "Alpha"));

    expect([...files.entries.keys()]).toEqual(["b.json", "a.json"]);
    expect(store.list().map((item) => item.name)).toEqual(["Alpha", "Zeta"]);
    expect(files.entries.get("a.json")).toContain('"schemaVersion": 2');
  });

  it("tells the window about every saved, changed and deleted macro", () => {
    const store = new MacroStore(new MemoryFiles());
    let told = 0;
    const stop = store.onChange(() => (told += 1));
    store.save(macro("a", "Alpha"));
    store.update("a", { name: "Beta" });
    store.delete("a");
    store.delete("a");
    expect(told).toBe(3);
    stop();
    store.save(macro("a", "Alpha"));
    expect(told).toBe(3);
  });

  it("finds by id or name, ignoring name case and surrounding spaces", () => {
    const store = new MacroStore(new MemoryFiles());
    const saved = store.save(macro("coffee-1", "Order coffee"));
    expect(store.get(saved.id)?.name).toBe("Order coffee");
    expect(store.find("coffee-1")?.id).toBe("coffee-1");
    expect(store.find("Order coffee")?.id).toBe("coffee-1");
    expect(store.find("  order COFFEE ")?.id).toBe("coffee-1");
    expect(store.find("missing")).toBeUndefined();
  });

  it("updates name and steps while keeping id and creator", () => {
    const store = new MacroStore(new MemoryFiles());
    store.save(macro("m1", "Old", "claude-code"));
    const renamed = store.update("m1", { name: "New" });
    expect(renamed).toMatchObject({ id: "m1", name: "New", createdBy: "claude-code" });
    const edited = store.update("m1", { steps: [{ kind: "key", key: "home" }] });
    expect(edited.steps).toEqual([{ kind: "key", key: "home" }]);
    expect(() => store.update("missing", { name: "x" })).toThrow(/No macro with id missing/);
    expect(() => store.update("m1", { name: " " })).toThrow(/Too small/i);
  });

  it("deletes macros and skips invalid files", () => {
    const files = new MemoryFiles();
    const store = new MacroStore(files);
    store.save(macro("m1", "Keep"));
    store.save(macro("m2", "Remove"));
    files.write("broken.json", "{ not json");
    files.write("wrong.json", JSON.stringify({ id: "x", name: "No steps", createdBy: "user", steps: [] }));
    expect(store.list().map((item) => item.id)).toEqual(["m1", "m2"]);
    expect(store.delete("m2")).toBe(true);
    expect(store.delete("m2")).toBe(false);
    expect(store.list().map((item) => item.id)).toEqual(["m1"]);
  });
});
