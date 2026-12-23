import { describe, expect, it } from "vitest";
import {
  AgentControlStore,
  agentControlCandidates,
  agentControlTarget,
  parseAgentControls,
  serializeAgentControls,
  type AgentControlFile,
} from "./agent-controls.js";

function memoryFile(initial?: string): AgentControlFile & { text: string | undefined } {
  const file = {
    text: initial,
    read: () => file.text,
    write: (text: string) => {
      file.text = text;
    },
  };
  return file;
}

describe("AgentControlStore", () => {
  it("keeps pause and phone limits for each nickname and reloads them from JSON", () => {
    const file = memoryFile();
    const store = new AgentControlStore(file);
    store.setPaused("claude-code", true);
    store.setPhones("nightly-check", ["SERIAL1", "SERIAL1"]);
    expect(store.isPaused("claude-code")).toBe(true);
    expect(store.allowsPhone("nightly-check", "SERIAL1")).toBe(true);
    expect(store.allowsPhone("nightly-check", "SERIAL2")).toBe(false);
    expect(store.effective("nightly-check").phones).toEqual(["SERIAL1"]);

    const reloaded = new AgentControlStore(file);
    expect(reloaded.list()).toEqual(store.list());
    expect(reloaded.isPaused("claude-code")).toBe(true);
    expect(reloaded.allowsPhone("nightly-check", "SERIAL2")).toBe(false);
  });

  it("removes a record once pause is off and all phones are allowed again", () => {
    const file = memoryFile();
    const store = new AgentControlStore(file);
    store.setPaused("codex", true);
    store.setPaused("codex", false);
    expect(store.list()).toEqual([]);
    store.setPhones("codex", ["SERIAL1"]);
    expect(store.list()).toHaveLength(1);
    store.setPhones("codex", null);
    expect(store.list()).toEqual([]);
  });

  it("keeps an explicit empty phone list as no phones allowed", () => {
    const store = new AgentControlStore(memoryFile());
    store.setPhones("codex", []);
    expect(store.effective("codex").phones).toEqual([]);
    expect(store.allowsPhone("codex", "SERIAL1")).toBe(false);
  });

  it("applies the base name's pause and phone limit to suffixed duplicate nicknames", () => {
    const store = new AgentControlStore(memoryFile());
    store.setPaused("claude-code", true);
    store.setPhones("claude-code", ["SERIAL1"]);
    expect(store.isPaused("claude-code-2")).toBe(true);
    expect(store.allowsPhone("claude-code-2", "SERIAL1")).toBe(true);
    expect(store.allowsPhone("claude-code-2", "SERIAL2")).toBe(false);
    expect(agentControlCandidates("claude-code-2")).toEqual(["claude-code", "claude-code-2"]);
    expect(agentControlCandidates("claude-code-3")).toEqual(["claude-code", "claude-code-3"]);
  });

  it("combines limits from base and exact records so the exact record cannot weaken the base", () => {
    const store = new AgentControlStore(memoryFile());
    store.setPhones("claude-code", ["SERIAL1", "SERIAL2"]);
    store.setPhones("claude-code-2", ["SERIAL2", "SERIAL3"]);
    expect(store.effective("claude-code-2").phones).toEqual(["SERIAL2"]);
    store.setPaused("claude-code", true);
    store.setPaused("claude-code-2", false);
    expect(store.isPaused("claude-code-2")).toBe(true);
  });

  it("targets the base control name when a duplicate is known", () => {
    expect(agentControlTarget("claude-code-2", ["claude-code", "claude-code-2"])).toBe("claude-code");
    expect(agentControlTarget("claude-code-2", ["claude-code", "claude-code-3"])).toBe("claude-code");
    expect(agentControlTarget("ci-2", ["ci-2"])).toBe("ci-2");
  });

  it("ignores a broken file and bad records", () => {
    expect(parseAgentControls("{ broken")).toEqual([]);
    expect(parseAgentControls(JSON.stringify([{ nickname: "ok", paused: "yes" }]))).toEqual([]);
    const good = [{ nickname: "ci", paused: true, phones: ["SERIAL1"] as string[] | null }];
    expect(parseAgentControls(serializeAgentControls(good))).toEqual(good);
  });
});
