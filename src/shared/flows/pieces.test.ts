import { describe, expect, it } from "vitest";
import {
  PIECE_IDS,
  PIECES,
  chatModelSettingsSchema,
  decisionModelSettingsSchema,
  getPiece,
  isPieceId,
  readScreenSettingsSchema,
  repeatSettingsSchema,
} from "./pieces.js";

describe("piece catalogue", () => {
  it("lists all eleven pieces with kinds, needs, gives and children", () => {
    expect([...PIECE_IDS]).toEqual([
      "first_that_works",
      "all_in_order",
      "repeat",
      "replay",
      "read_screen",
      "check_done",
      "list_choices",
      "decision_model",
      "chat_model",
      "act",
      "hand_back",
    ]);
    for (const id of PIECE_IDS) {
      expect(PIECES[id].title.length).toBeGreaterThan(0);
      expect(PIECES[id].about.length).toBeGreaterThan(0);
      expect(isPieceId(id)).toBe(true);
      expect(getPiece(id)).toBeDefined();
    }
    expect(PIECES.first_that_works.kind).toBe("order");
    expect(PIECES.repeat.children?.min).toBe(1);
    expect(PIECES.all_in_order.children?.min).toBe(1);
    expect(PIECES.read_screen.kind).toBe("look");
    expect(PIECES.read_screen.gives).toEqual(["screen"]);
    expect(PIECES.read_screen.uses_up).toEqual(["choices", "answer"]);
    expect(PIECES.check_done.needs).toEqual(["screen"]);
    expect(PIECES.check_done.uses_up).toEqual([]);
    expect(PIECES.list_choices.needs).toEqual(["screen"]);
    expect(PIECES.list_choices.gives).toEqual(["choices"]);
    expect(PIECES.list_choices.uses_up).toEqual(["answer"]);
    expect(PIECES.decision_model.needs).toEqual(["choices"]);
    expect(PIECES.decision_model.gives).toEqual(["answer"]);
    expect(PIECES.chat_model.gives).toEqual(["answer"]);
    expect(PIECES.act.needs).toEqual(["choices", "answer"]);
    expect(PIECES.act.uses_up).toEqual(["screen", "choices", "answer"]);
    expect(getPiece("act")?.children).toBeUndefined();
    expect(PIECES.hand_back.kind).toBe("end");
    expect(getPiece("nope")).toBeUndefined();
    expect(isPieceId("nope")).toBe(false);
  });

  it("fills defaults for repeat, read_screen, decision_model and chat_model", () => {
    expect(repeatSettingsSchema.parse({})).toEqual({ max_steps: 12 });
    expect(readScreenSettingsSchema.parse({})).toEqual({ wait_for_page: true });
    expect(decisionModelSettingsSchema.parse({})).toEqual({ model: "d1-2B", needs: 0.5 });
    expect(chatModelSettingsSchema.parse({})).toEqual({ model: "Qwen3.5-4B" });
    expect(decisionModelSettingsSchema.parse({ model: "other-model", needs: 1 })).toEqual({
      model: "other-model",
      needs: 1,
    });
  });

  it("checks the bounds and types of each setting", () => {
    expect(repeatSettingsSchema.safeParse({ max_steps: 1 }).success).toBe(true);
    expect(repeatSettingsSchema.safeParse({ max_steps: 30 }).success).toBe(true);
    expect(repeatSettingsSchema.safeParse({ max_steps: 0 }).success).toBe(false);
    expect(repeatSettingsSchema.safeParse({ max_steps: 31 }).success).toBe(false);
    expect(repeatSettingsSchema.safeParse({ max_steps: 2.5 }).success).toBe(false);
    expect(readScreenSettingsSchema.safeParse({ wait_for_page: false }).success).toBe(true);
    expect(readScreenSettingsSchema.safeParse({ wait_for_page: "yes" }).success).toBe(false);
    expect(decisionModelSettingsSchema.safeParse({ needs: 0 }).success).toBe(true);
    expect(decisionModelSettingsSchema.safeParse({ needs: -0.1 }).success).toBe(false);
    expect(decisionModelSettingsSchema.safeParse({ needs: 1.1 }).success).toBe(false);
    expect(decisionModelSettingsSchema.safeParse({ needs: "0.5" }).success).toBe(false);
  });

  it("rejects unknown settings and addresses in model settings", () => {
    for (const id of PIECE_IDS) {
      expect(PIECES[id].settings.safeParse({ unknown_setting: 1 }).success).toBe(false);
    }
    expect(decisionModelSettingsSchema.safeParse({ model: "http://localhost:11434" }).success).toBe(false);
    expect(chatModelSettingsSchema.safeParse({ model: "https://example.com/api" }).success).toBe(false);
    expect(decisionModelSettingsSchema.safeParse({ model: "d1-2B", url: "http://localhost" }).success).toBe(false);
    expect(chatModelSettingsSchema.safeParse({ model: "Qwen3.5-4B", endpoint: "local" }).success).toBe(false);
  });
});
