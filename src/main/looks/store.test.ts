import { describe, expect, it } from "vitest";
import { defaultDeviceLook, parseStoredLooks, type DeviceLookRecord } from "../../shared/looks.js";
import { LookStore, type LooksFile } from "./store.js";

function memoryFile(initial?: string): LooksFile & { readonly writes: string[] } {
  const writes: string[] = [];
  let content = initial;
  return {
    writes,
    read: () => content,
    write: (text) => {
      content = text;
      writes.push(text);
    },
  };
}

describe("LookStore", () => {
  it("starts empty when the file is missing, empty or broken", () => {
    expect(new LookStore(memoryFile()).list()).toEqual([]);
    expect(new LookStore(memoryFile("")).list()).toEqual([]);
    expect(new LookStore(memoryFile("{ broken")).list()).toEqual([]);
  });

  it("remembers a device by hardware id with a default look and last seen time", () => {
    const file = memoryFile();
    const store = new LookStore(file, () => new Date("2026-12-22T12:00:00.000Z"));
    const record = store.rememberConnection({
      hardwareId: "8F3CA19D2B7E4C10",
      serial: "R5CT1234567",
      kind: "android",
      model: "Pixel_7_Pro",
    });
    expect(record.nickname).toBe("Pixel 7 Pro");
    expect(record.icon).toBe("phone");
    expect(record.lastSeen).toBe("2026-12-22T12:00:00.000Z");
    expect(record.serials).toEqual(["R5CT1234567"]);

    const saved = new LookStore(file);
    expect(saved.get("8F3CA19D2B7E4C10")?.nickname).toBe("Pixel 7 Pro");
    expect(file.writes).toHaveLength(1);
    expect(file.writes[0]).toContain('"schemaVersion": 1');
    expect(file.writes[0]).toContain("8F3CA19D2B7E4C10");
  });

  it("maps USB and Wi-Fi serials to the same remembered look", () => {
    let now = new Date("2026-12-22T12:00:00.000Z");
    const store = new LookStore(memoryFile(), () => now);
    store.rememberConnection({
      hardwareId: "8F3CA19D2B7E4C10",
      serial: "R5CT1234567",
      kind: "android",
      model: "Pixel_7_Pro",
    });
    store.set({
      hardwareId: "8F3CA19D2B7E4C10",
      nickname: "My phone",
      icon: "tablet",
      color: "blue",
    });
    now = new Date("2026-12-22T13:00:00.000Z");
    const record = store.rememberConnection({
      hardwareId: "8F3CA19D2B7E4C10",
      serial: "192.168.1.5:5555",
      kind: "android",
      model: "Pixel_7_Pro",
    });
    expect(store.list()).toHaveLength(1);
    expect(record.nickname).toBe("My phone");
    expect(record.icon).toBe("tablet");
    expect(record.color).toBe("blue");
    expect(record.lastSeen).toBe("2026-12-22T13:00:00.000Z");
    expect(record.serials).toEqual(["192.168.1.5:5555", "R5CT1234567"]);
  });

  it("updates a look without losing last seen or serials", () => {
    const store = new LookStore(memoryFile(), () => new Date("2026-12-22T12:00:00.000Z"));
    store.rememberConnection({
      hardwareId: "4D2117C0E9A80000",
      serial: "192.168.1.42",
      kind: "switch",
    });
    const updated = store.set({
      hardwareId: "4D2117C0E9A80000",
      nickname: "Living room Switch",
      icon: "tv",
      color: "pink",
    });
    expect(updated.nickname).toBe("Living room Switch");
    expect(updated.icon).toBe("tv");
    expect(updated.color).toBe("pink");
    expect(updated.serials).toEqual(["192.168.1.42"]);
    expect(updated.lastSeen).toBe("2026-12-22T12:00:00.000Z");
  });

  it("refuses invalid looks without writing", () => {
    const file = memoryFile();
    const store = new LookStore(file);
    expect(() =>
      store.set({ hardwareId: "abc", nickname: " ", icon: "phone", color: "mint" }),
    ).toThrow(/Enter a nickname/);
    expect(file.writes).toHaveLength(0);
  });

  it("forgets a look and ignores unknown hardware ids", () => {
    const file = memoryFile();
    const store = new LookStore(file);
    store.rememberConnection({ hardwareId: "abc123", serial: "abc123", kind: "android" });
    expect(store.forget("missing")).toBe(false);
    expect(file.writes).toHaveLength(1);
    expect(store.forget("abc123")).toBe(true);
    expect(store.list()).toEqual([]);
    expect(new LookStore(file).list()).toEqual([]);
    expect(file.writes).toHaveLength(2);
  });

  it("reloads stored records and ignores corrupt entries", () => {
    const good: DeviceLookRecord = {
      ...defaultDeviceLook("abc123", "Pixel_8", "android"),
      lastSeen: "2026-12-22T12:00:00.000Z",
      serials: ["abc123"],
    };
    const file = memoryFile(
      JSON.stringify({
        schemaVersion: 1,
        looks: {
          abc123: good,
          broken: { hardwareId: "broken", nickname: "", icon: "phone", color: "mint", lastSeen: "bad", serials: [] },
        },
      }),
    );
    expect(parseStoredLooks(file.read())).toEqual([good]);
    expect(new LookStore(file).get("broken")).toBeUndefined();
  });
});
