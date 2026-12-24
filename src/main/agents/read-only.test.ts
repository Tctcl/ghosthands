import { describe, expect, it } from "vitest";
import { ReadOnlyPhones, type KnownPhone } from "./read-only.js";

function setup(known: KnownPhone[], initial?: string) {
  let content = initial;
  const file = {
    read: () => content,
    write: (text: string) => {
      content = text;
    },
  };
  return { file, phones: new ReadOnlyPhones(file, () => known) };
}

describe("ReadOnlyPhones", () => {
  it("keeps the lock when the phone comes back with another address", () => {
    const known: KnownPhone[] = [{ hardwareId: "HW1", serials: ["192.168.1.5:5555"] }];
    const { file, phones } = setup(known);
    phones.set("192.168.1.5:5555", true);
    known[0] = { hardwareId: "HW1", serials: ["192.168.1.9:40001", "192.168.1.5:5555"] };
    const reloaded = new ReadOnlyPhones(file, () => known);
    expect(reloaded.has("192.168.1.9:40001")).toBe(true);
    expect(reloaded.serials()).toContain("192.168.1.9:40001");
  });

  it("leaves other known phones alone, but not ones it does not recognise yet", () => {
    const { phones } = setup([
      { hardwareId: "HW1", serials: ["A"] },
      { hardwareId: "HW2", serials: ["B"] },
    ]);
    expect(phones.has("unknown")).toBe(false);
    phones.set("A", true);
    expect(phones.has("B")).toBe(false);
    expect(phones.has("unknown")).toBe(true);
    phones.set("A", false);
    expect(phones.has("A")).toBe(false);
    expect(phones.serials()).toEqual([]);
  });

  it("starts empty when the file is broken", () => {
    expect(setup([], "{ broken").phones.serials()).toEqual([]);
  });
});
