import { describe, expect, it } from "vitest";
import type { AcpEvent, AcpPermissionRequest, AcpSessionSnapshot } from "../../../shared/acp.js";
import { applyAcpEvent, INITIAL_ACP_CHAT_STATE } from "./state";

function snapshot(overrides: Partial<AcpSessionSnapshot> = {}): AcpSessionSnapshot {
  return {
    sessionId: "s1",
    agentId: "opencode",
    agentName: "OpenCode",
    tokenName: "opencode",
    slot: 1,
    turn: 1,
    status: "running",
    request: "Do the thing",
    plan: [],
    toolCalls: [],
    panels: [],
    ...overrides,
  };
}

function permission(requestId: string, sessionId = "s1"): AcpPermissionRequest {
  return {
    requestId,
    sessionId,
    agentId: "opencode",
    agentName: "OpenCode",
    tokenName: "opencode",
    slot: 1,
    toolCallId: "call",
    title: "Run tests",
    kind: "execute",
    options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
    bypassesGhosthands: false,
  };
}

describe("applyAcpEvent", () => {
  it("resets message and thought on a new turn but keeps them for plan snapshots", () => {
    let state = applyAcpEvent(INITIAL_ACP_CHAT_STATE, { kind: "session", session: snapshot() });
    state = applyAcpEvent(state, { kind: "message", sessionId: "s1", turn: 1, text: "Hello " });
    state = applyAcpEvent(state, { kind: "message", sessionId: "s1", turn: 1, text: "world" });
    state = applyAcpEvent(state, { kind: "thought", sessionId: "s1", turn: 1, text: "Hmm" });
    expect(state.message).toBe("Hello world");
    expect(state.thought).toBe("Hmm");

    state = applyAcpEvent(state, {
      kind: "session",
      session: snapshot({ plan: [{ content: "One", priority: "high", status: "in_progress" }] }),
    });
    expect(state.message).toBe("Hello world");

    state = applyAcpEvent(state, { kind: "session", session: snapshot({ turn: 2, request: "Next" }) });
    expect(state.message).toBe("");
    expect(state.thought).toBe("");

    state = applyAcpEvent(state, { kind: "message", sessionId: "s1", turn: 1, text: "old turn" });
    expect(state.message).toBe("");
  });

  it("keeps earlier requests, and marks the ones a restarted agent has forgotten", () => {
    let state = applyAcpEvent(INITIAL_ACP_CHAT_STATE, {
      kind: "session",
      session: snapshot({ turn: 0, status: "ready", request: "" }),
    });
    state = applyAcpEvent(state, { kind: "session", session: snapshot({ request: "Open settings" }) });
    expect(state.history).toEqual([]);
    state = applyAcpEvent(state, { kind: "message", sessionId: "s1", turn: 1, text: "Opened." });
    state = applyAcpEvent(state, { kind: "session", session: snapshot({ request: "Open settings", status: "done" }) });
    state = applyAcpEvent(state, { kind: "session", session: snapshot({ turn: 2, request: "Go back" }) });
    expect(state.history).toMatchObject([
      { request: "Open settings", message: "Opened.", status: "done", forgotten: false },
    ]);
    state = applyAcpEvent(state, { kind: "session", session: snapshot({ turn: 2, request: "Go back", status: "stopped" }) });
    state = applyAcpEvent(state, {
      kind: "session",
      session: snapshot({ sessionId: "s2", turn: 0, status: "ready", request: "" }),
    });
    expect(state.history).toMatchObject([
      { request: "Open settings", forgotten: true },
      { request: "Go back", status: "stopped", forgotten: true },
    ]);
  });

  it("joins streamed thought pieces and starts a new line after a tool call or message", () => {
    let state = applyAcpEvent(INITIAL_ACP_CHAT_STATE, { kind: "session", session: snapshot() });
    state = applyAcpEvent(state, { kind: "thought", sessionId: "s1", turn: 1, text: "Let me " });
    state = applyAcpEvent(state, { kind: "thought", sessionId: "s1", turn: 1, text: "list devices first." });
    expect(state.thought).toBe("Let me list devices first.");

    state = applyAcpEvent(state, {
      kind: "session",
      session: snapshot({ toolCalls: [{ toolCallId: "call-1", title: "List devices", status: "in_progress" }] }),
    });
    state = applyAcpEvent(state, { kind: "thought", sessionId: "s1", turn: 1, text: "Open calculator " });
    state = applyAcpEvent(state, { kind: "thought", sessionId: "s1", turn: 1, text: "via the launcher." });
    expect(state.thought).toBe("Let me list devices first.\nOpen calculator via the launcher.");

    state = applyAcpEvent(state, { kind: "message", sessionId: "s1", turn: 1, text: "Done." });
    state = applyAcpEvent(state, { kind: "thought", sessionId: "s1", turn: 1, text: "Now check the result." });
    expect(state.thought).toBe("Let me list devices first.\nOpen calculator via the launcher.\nNow check the result.");
  });

  it("adds and clears permission prompts, clearing them when the session ends", () => {
    let state = applyAcpEvent(INITIAL_ACP_CHAT_STATE, { kind: "session", session: snapshot() });
    state = applyAcpEvent(state, { kind: "permission", request: permission("p1") });
    state = applyAcpEvent(state, { kind: "permission", request: permission("p1") });
    state = applyAcpEvent(state, { kind: "permission", request: permission("p2") });
    expect(state.permissions.map((item) => item.requestId)).toEqual(["p1", "p2"]);
    state = applyAcpEvent(state, { kind: "permission-done", requestId: "p1" });
    expect(state.permissions.map((item) => item.requestId)).toEqual(["p2"]);

    state = applyAcpEvent(state, { kind: "session", session: snapshot({ status: "stopped" }) });
    expect(state.permissions).toEqual([]);
  });

  it("ignores message chunks for another turn or session", () => {
    let state = applyAcpEvent(INITIAL_ACP_CHAT_STATE, { kind: "session", session: snapshot() });
    const next: AcpEvent = { kind: "message", sessionId: "s1", turn: 0, text: "stale" };
    expect(applyAcpEvent(state, next)).toBe(state);
    const other: AcpEvent = { kind: "thought", sessionId: "other", turn: 1, text: "stale" };
    expect(applyAcpEvent(state, other)).toBe(state);
    state = applyAcpEvent(state, { kind: "message", sessionId: "s1", turn: 1, text: "ok" });
    expect(state.message).toBe("ok");
  });
});
