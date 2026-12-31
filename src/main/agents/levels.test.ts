import { describe, expect, it } from "vitest";
import { agentPolicyRequestSchema, AgentLevels } from "./levels.js";

function memory(text?: string) {
  const file = { text, read: () => file.text, write: (next: string) => void (file.text = next) };
  return file;
}

describe("AgentLevels", () => {
  it("starts at Ask and keeps a level for each token across restarts", () => {
    const file = memory();
    const levels = new AgentLevels(file);
    expect(levels.policy("codex")).toEqual({ level: "ask", unasked: [] });
    levels.set("codex", { level: "yolo", unasked: [] });
    levels.set(null, { level: "yolo_light", unasked: ["post", "buy", "post"] });
    const again = new AgentLevels(file);
    expect(again.policy("codex").level).toBe("yolo");
    expect(again.policy(null)).toEqual({ level: "yolo_light", unasked: ["buy", "post"] });
    expect(again.policy("other").level).toBe("ask");
    expect(again.state().yoloExplained).toBe(true);
    expect(again.state().helpersInYolo).toBe(false);
    levels.setHelpersInYolo(true);
    expect(new AgentLevels(file).state().helpersInYolo).toBe(true);
    expect(new AgentLevels(file).policy("codex").level).toBe("yolo");
  });

  it("reads an older levels file without the helpers setting as off", () => {
    const old = '{"shared":{"level":"yolo","unasked":[]},"named":[],"yoloExplained":true}';
    const levels = new AgentLevels(memory(old));
    expect(levels.policy(null).level).toBe("yolo");
    expect(levels.state().helpersInYolo).toBe(false);
  });

  it("forgets a removed token, so a later one with that name asks", () => {
    const levels = new AgentLevels(memory());
    levels.set("codex", { level: "yolo", unasked: [] });
    levels.remove("codex");
    expect(levels.policy("codex").level).toBe("ask");
  });

  it.each(["{ broken", "[]", '{"shared":{"level":"root","unasked":[]},"named":[],"yoloExplained":true}'])("means Ask when the file can't be read: %s", (text) => {
    expect(new AgentLevels(memory(text)).policy(null).level).toBe("ask");
  });

  it("refuses unknown levels, steps and extra fields from the window", () => {
    const good = { name: null, level: "yolo_light", unasked: ["post"] };
    expect(agentPolicyRequestSchema.safeParse(good).success).toBe(true);
    for (const bad of [{ ...good, level: "god" }, { ...good, unasked: ["tokens"] }, { ...good, name: "" }, { ...good, extra: 1 }]) {
      expect(agentPolicyRequestSchema.safeParse(bad).success).toBe(false);
    }
  });
});
