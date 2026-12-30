import { describe, expect, it } from "vitest";
import { DEFAULT_PRO_SETTINGS, proSettingsSchema, type ProSettings } from "../../shared/pro-camera.js";
import { ProSettingsStore, type ProSettingsFile } from "./pro-settings-store.js";

function memoryFile(initial?: string): ProSettingsFile & { text: string | undefined } {
  const file = {
    text: initial,
    read: () => file.text,
    write: (text: string) => {
      file.text = text;
    },
  };
  return file;
}

const SETTINGS: ProSettings = proSettingsSchema.parse({ ...DEFAULT_PRO_SETTINGS, lens: "0:5", iso: 200, shutterNs: 4_000_000 });

describe("ProSettingsStore", () => {
  it("remembers settings per phone and lens and reads them again", () => {
    const file = memoryFile();
    const store = new ProSettingsStore(file);
    expect(store.get("SERIAL1", "0:5")).toBeUndefined();
    store.set("SERIAL1", "0:5", SETTINGS);
    expect(store.get("SERIAL1", "0:5")).toEqual(SETTINGS);
    expect(store.get("SERIAL2", "0:5")).toBeUndefined();
    const again = new ProSettingsStore(file);
    expect(again.get("SERIAL1", "0:5")).toEqual(SETTINGS);
  });

  it("keeps good entries from a partly malformed file", () => {
    const file = memoryFile(
      JSON.stringify({
        SERIAL1: { "0:5": SETTINGS, bad: { nope: 1 } },
        SERIAL2: "nonsense",
      }),
    );
    const store = new ProSettingsStore(file);
    expect(store.get("SERIAL1", "0:5")).toEqual(SETTINGS);
    expect(store.get("SERIAL2", "0")).toBeUndefined();
    expect(new ProSettingsStore(memoryFile("{")).get("SERIAL1", "0")).toBeUndefined();
  });
});
