import { describe, expect, it, vi } from "vitest";
import type { PickerChoice } from "./choices.js";
import type { PickerFetch } from "./client.js";
import { decide, decideRequest, decideWithProbabilities, readDecision, readDecisionWithProbabilities } from "./decide.js";

const choices: readonly PickerChoice[] = [
  { number: 1, text: "scroll down", action: { kind: "scroll", direction: "down" } },
  { number: 2, text: "done", action: { kind: "done" } },
];
const answer = (choice: string): string =>
  JSON.stringify({ answers: { next: { type: "choice", choice, probabilities: { "1": 0.8, "2": 0.2 }, confidence: 0.6 } } });

describe("decision models", () => {
  it("sends the screen as data and every choice as an option", () => {
    const request = decideRequest("d1", { goal: "Find\nit", steps: ["back"], choices, screenText: ["Hello\u0000 there"] });
    expect(request).toMatchObject({
      state: { goal: "Find it", steps_done: ["back"], text_on_the_phone_screen: ["Hello there"] },
      questions: { next: { criteria: { "1": expect.stringContaining("scroll down"), "2": expect.stringContaining("already reached") } } },
    });
  });

  it("reads only an answer that is on the list", () => {
    expect(readDecision(answer("1"), choices)).toEqual({ number: 1, probability: 0.8 });
    for (const text of [answer("3"), "{}", "tap 1", ""]) expect(readDecision(text, choices)).toBeUndefined();
  });

  it("can return the whole probability list, highest first", () => {
    expect(readDecisionWithProbabilities(answer("1"), choices)).toEqual({
      number: 1,
      probability: 0.8,
      probabilities: [
        { number: 1, probability: 0.8 },
        { number: 2, probability: 0.2 },
      ],
    });
    expect(readDecisionWithProbabilities("{}", choices)).toBeUndefined();
  });

  it("returns the probabilities through decideWithProbabilities", async () => {
    const fetch = vi.fn<PickerFetch>(async () => new Response(answer("2")));
    const input = { goal: "g", steps: [], choices };
    expect(await decideWithProbabilities({ address: "http://127.0.0.1:8080/v1", model: "d1", fetch }, input)).toEqual({
      number: 2,
      probability: 0.2,
      probabilities: [
        { number: 1, probability: 0.8 },
        { number: 2, probability: 0.2 },
      ],
    });
  });

  it("asks only a server on this computer", async () => {
    const fetch = vi.fn<PickerFetch>(async () => new Response(answer("2")));
    const input = { goal: "g", steps: [], choices };
    expect(await decide({ address: "http://127.0.0.1:8080/v1", model: "d1", fetch }, input)).toEqual({ number: 2, probability: 0.2 });
    expect(fetch).toHaveBeenCalledWith("http://127.0.0.1:8080/v1/systemone", expect.objectContaining({ redirect: "error" }));
    await expect(decide({ address: "http://example.org", model: "d1", fetch }, input)).rejects.toThrow("on this computer");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("says when the server has no decision model", async () => {
    const fetch = async (): Promise<Response> => new Response("{}", { status: 501 });
    await expect(decide({ address: "http://localhost:1", model: "x", fetch }, { goal: "g", steps: [], choices })).rejects.toThrow("no decision model");
  });
});
