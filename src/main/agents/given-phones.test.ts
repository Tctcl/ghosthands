import { describe, expect, it } from "vitest";
import { GivenPhones } from "./given-phones.js";

const memory = (initial?: string) => {
  const file = { text: initial, read: () => file.text, write: (text: string) => void (file.text = text) };
  return file;
};

describe("GivenPhones", () => {
  const known = [{ hardwareId: "HW1", serials: ["USB1", "192.168.1.5:5555"] }];

  it("knows the phone again over another connection and after a restart", () => {
    const file = memory();
    new GivenPhones(file, () => known).give("USB1", "codex");
    const again = new GivenPhones(file, () => known);
    expect(again.ownerOf("192.168.1.5:5555")).toBe("codex");
    expect(again.ownerOf("OTHER")).toBeUndefined();
    expect(again.list()).toEqual([{ agent: "codex", serials: ["HW1", "USB1", "192.168.1.5:5555"] }]);
  });

  it("has one owner per phone and can be taken back", () => {
    const phones = new GivenPhones(memory(), () => known);
    phones.give("USB1", "codex");
    phones.give("192.168.1.5:5555", "claude-code");
    expect(phones.ownerOf("USB1")).toBe("claude-code");
    expect(phones.hasPhone("codex")).toBe(false);
    phones.give("USB1", null);
    expect(phones.ownerOf("USB1")).toBeUndefined();
    phones.give("OTHER", "codex");
    phones.takeAll("codex");
    expect(phones.list()).toEqual([]);
  });

  it("starts empty when the file is broken", () => {
    expect(new GivenPhones(memory("{oops"), () => known).list()).toEqual([]);
  });
});
