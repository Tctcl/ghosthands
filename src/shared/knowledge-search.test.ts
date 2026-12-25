import { describe, expect, it } from "vitest";
import { searchTexts } from "./knowledge-search.js";

const NOTES = [
  "Archived chats sit in one row above the newest chat.",
  "Schedule send hides behind the three dots.",
  "The sleep timer is in the three dots menu of the player.",
  "Wait until the page stops moving before tapping.",
];
const find = (query: string, limit = 5): string[] => searchTexts(NOTES, (note) => note, query, limit);

describe("searchTexts", () => {
  it("finds other forms of a word and forgives typos", () => {
    expect(find("scheduled sending")[0]).toBe(NOTES[1]);
    expect(find("archvied chat")[0]).toBe(NOTES[0]);
    expect(find("slep timer")[0]).toBe(NOTES[2]);
  });

  it("counts rare words more than common ones", () => {
    expect(find("dots player")[0]).toBe(NOTES[2]);
  });

  it("ignores filler words unless there is nothing else", () => {
    expect(find("what is the equalizer")).toEqual([]);
    expect(searchTexts(["To be or not", "Chess"], (note) => note, "to be", 5)).toEqual(["To be or not"]);
  });

  it("copes with nothing to search and keeps the limit", () => {
    expect(searchTexts([], (note: string) => note, "chat", 5)).toEqual([]);
    expect(find("")).toEqual([]);
    expect(find("dots", 1)).toHaveLength(1);
  });
});
