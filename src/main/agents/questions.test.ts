import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import { askUserInputSchema } from "../../shared/actions/schemas.js";
import { executeAction } from "../actions/execute.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";
import { QuestionBoard } from "./questions.js";
import type { QuestionPrompt } from "../../shared/questions.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";

function setup() {
  const events: AgentsEvent[] = [];
  const log: string[] = [];
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => ({ width: 1080, height: 2400 }),
    waitRunning: async () => undefined,
    input: () => undefined,
    startApp: () => undefined,
    pasteText: () => undefined,
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(DEVICES);
    return Buffer.from("");
  });
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    send: (event) => {
      events.push(event);
    },
    appendLog: (line) => {
      log.push(line);
    },
    screenshotMaxSide: 1280,
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return { hub, agent, events, log };
}

function questionEvents(events: readonly AgentsEvent[]) {
  return events.filter(
    (event): event is Extract<AgentsEvent, { readonly kind: "question" }> => event.kind === "question",
  );
}

function doneEvents(events: readonly AgentsEvent[]) {
  return events.filter(
    (event): event is Extract<AgentsEvent, { readonly kind: "questionDone" }> => event.kind === "questionDone",
  );
}

function activityEntries(events: readonly AgentsEvent[]) {
  return events.filter(
    (event): event is Extract<AgentsEvent, { readonly kind: "activity" }> => event.kind === "activity",
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("askUserInputSchema", () => {
  it("accepts question text with defaults and validates the documented limits", () => {
    const parsed = askUserInputSchema.parse({ question: "Enter the code" });
    expect(parsed.timeout_s).toBe(50);
    expect(askUserInputSchema.safeParse({ question: "a".repeat(500) }).success).toBe(true);
    expect(askUserInputSchema.safeParse({ question: "a".repeat(501) }).success).toBe(false);
    expect(askUserInputSchema.safeParse({ question: "" }).success).toBe(false);
    expect(askUserInputSchema.safeParse({ choices: ["Only one"], question: "Pick" }).success).toBe(false);
    expect(
      askUserInputSchema.safeParse({ question: "Pick", choices: ["1", "2", "3", "4", "5", "6", "7"] }).success,
    ).toBe(false);
    expect(
      askUserInputSchema.safeParse({ question: "Pick", choices: ["ok", "a".repeat(61)] }).success,
    ).toBe(false);
    expect(askUserInputSchema.safeParse({ question: "Wait", timeout_s: 4 }).success).toBe(false);
    expect(askUserInputSchema.safeParse({ question: "Wait", timeout_s: 51 }).success).toBe(false);
    expect(askUserInputSchema.safeParse({ question: "Wait", timeout_s: 5 }).success).toBe(true);
    expect(askUserInputSchema.safeParse({ question: "Wait", timeout_s: 50 }).success).toBe(true);
    expect(askUserInputSchema.safeParse({}).success).toBe(false);
    expect(askUserInputSchema.safeParse({ question_id: "abc" }).success).toBe(true);
  });
});

describe("ask_user", () => {
  it("asks with the agent's name and colour and returns a typed answer to the asking agent", async () => {
    const { hub, agent, events, log } = setup();
    const waiting = hub.askUser(agent, { question: "Enter the login code", timeoutMs: 50_000 });
    const asked = questionEvents(events)[0];
    expect(asked).toBeDefined();
    if (asked === undefined) return;
    expect(asked.question).toMatchObject({
      agentName: "claude-code",
      slot: 1,
      question: "Enter the login code",
      allowText: true,
      secret: false,
    });
    expect(asked.question.deviceName).toBeUndefined();
    expect(hub.state().questions).toHaveLength(1);

    expect(hub.answerQuestion(asked.question.id, { kind: "text", text: "123456" })).toBe(true);
    await expect(waiting).resolves.toEqual({
      status: "answered",
      answer: "123456",
      question_id: asked.question.id,
    });
    expect(doneEvents(events).map((event) => event.id)).toEqual([asked.question.id]);
    expect(hub.state().questions).toEqual([]);
    expect(hub.answerQuestion(asked.question.id, { kind: "decline" })).toBe(false);

    const entry = activityEntries(events).at(-1)?.entry;
    expect(entry).toMatchObject({ tool: "ask_user", agentName: "claude-code", summary: "answered", ok: true });
    expect(log.at(-1)).toContain('"summary":"answered"');
    expect(log.at(-1)).not.toContain("123456");
  });

  it("offers choices as buttons, rejects text unless allow_text is on, and declines", async () => {
    const { hub, agent, events } = setup();
    const first = hub.askUser(agent, {
      question: "Which one?",
      choices: ["First option", "Second option"],
      timeoutMs: 50_000,
    });
    const asked = questionEvents(events)[0];
    if (asked === undefined) throw new Error("missing question");
    expect(asked.question.choices).toEqual(["First option", "Second option"]);
    expect(asked.question.allowText).toBe(false);
    expect(hub.answerQuestion(asked.question.id, { kind: "text", text: "custom" })).toBe(false);
    expect(hub.answerQuestion(asked.question.id, { kind: "choice", index: 2 })).toBe(false);
    expect(hub.answerQuestion(asked.question.id, { kind: "choice", index: 1 })).toBe(true);
    await expect(first).resolves.toEqual({
      status: "answered",
      answer: "Second option",
      choice_index: 1,
      question_id: asked.question.id,
    });

    const second = hub.askUser(agent, {
      question: "Continue?",
      choices: ["Yes", "No"],
      allowText: true,
      timeoutMs: 50_000,
    });
    const next = questionEvents(events)[1];
    if (next === undefined) throw new Error("missing second question");
    expect(next.question.allowText).toBe(true);
    expect(hub.answerQuestion(next.question.id, { kind: "decline" })).toBe(true);
    await expect(second).resolves.toEqual({ status: "declined", question_id: next.question.id });
    expect(activityEntries(events).at(-1)?.entry.summary).toBe("declined");
    expect(hub.state().questions).toEqual([]);
  });

  it("always allows text when there are no choices", async () => {
    const shown: QuestionPrompt[] = [];
    const board = new QuestionBoard({ show: (prompt) => shown.push(prompt), hide: () => undefined });
    const asked = board.ask({ id: "a", nickname: "agent", slot: 1 }, { question: "Which code?", allowText: false, timeoutMs: 5_000 });
    const prompt = shown[0];
    expect(prompt?.allowText).toBe(true);
    expect(board.answer(prompt?.id ?? "", { kind: "text", text: "42" })).toBe(true);
    await expect(asked).resolves.toMatchObject({ result: { status: "answered", answer: "42" } });
  });

  it("returns pending on timeout, keeps the question open, and continues with question_id", async () => {
    const { hub, agent, events } = setup();
    const first = hub.askUser(agent, { question: "Type the code", timeoutMs: 5_000 });
    const asked = questionEvents(events)[0];
    if (asked === undefined) throw new Error("missing question");
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(first).resolves.toEqual({ status: "pending", question_id: asked.question.id });
    expect(hub.state().questions).toHaveLength(1);
    expect(doneEvents(events)).toHaveLength(0);

    const second = hub.askUser(agent, { questionId: asked.question.id, timeoutMs: 10_000 });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(hub.answerQuestion(asked.question.id, { kind: "text", text: "246810" })).toBe(true);
    await expect(second).resolves.toEqual({
      status: "answered",
      answer: "246810",
      question_id: asked.question.id,
    });
    expect(questionEvents(events)).toHaveLength(1);
    expect(doneEvents(events)).toHaveLength(1);
  });

  it("keeps an answer made after timeout for the next question_id call", async () => {
    const { hub, agent, events } = setup();
    const first = hub.askUser(agent, { question: "Are you done?", timeoutMs: 5_000 });
    const asked = questionEvents(events)[0];
    if (asked === undefined) throw new Error("missing question");
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(first).resolves.toEqual({ status: "pending", question_id: asked.question.id });

    expect(hub.answerQuestion(asked.question.id, { kind: "text", text: "yes" })).toBe(true);
    expect(hub.state().questions).toEqual([]);
    expect(doneEvents(events)).toHaveLength(1);

    await expect(hub.askUser(agent, { questionId: asked.question.id, timeoutMs: 5_000 })).resolves.toEqual({
      status: "answered",
      answer: "yes",
      question_id: asked.question.id,
    });
    await expect(hub.askUser(agent, { questionId: asked.question.id, timeoutMs: 5_000 })).rejects.toThrow(
      /No open question/,
    );
  });

  it("allows one open question per agent and at most five in total", async () => {
    const { hub, agent, events } = setup();
    const waiting = hub.askUser(agent, { question: "First?", timeoutMs: 50_000 });
    await expect(hub.askUser(agent, { question: "Second?", timeoutMs: 50_000 })).rejects.toThrow(
      /already have an open question/,
    );
    const firstId = questionEvents(events)[0]?.question.id;
    if (firstId === undefined) throw new Error("missing question");
    hub.answerQuestion(firstId, { kind: "decline" });
    await expect(waiting).resolves.toEqual({ status: "declined", question_id: firstId });

    const waiters: Promise<unknown>[] = [];
    const agents = [agent];
    waiters.push(hub.askUser(agent, { question: "One?", timeoutMs: 50_000 }));
    for (let index = 2; index <= 5; index++) {
      const next = hub.openSession(createSession(`session-${index}`), `agent-${index}`);
      agents.push(next);
      waiters.push(hub.askUser(next, { question: `Question ${index}?`, timeoutMs: 50_000 }));
    }
    const sixth = hub.openSession(createSession("session-6"), "agent-6");
    await expect(hub.askUser(sixth, { question: "Six?", timeoutMs: 50_000 })).rejects.toThrow(
      /already 5 open questions/,
    );

    const open = hub.state().questions;
    expect(open).toHaveLength(5);
    hub.answerQuestion(open[0]?.id ?? "", { kind: "decline" });
    await waiters[0];
    const sixthWaiter = hub.askUser(sixth, { question: "Six?", timeoutMs: 50_000 });
    for (const question of hub.state().questions) hub.answerQuestion(question.id, { kind: "decline" });
    await Promise.all([...waiters.slice(1), sixthWaiter]);
    expect(agents).toHaveLength(5);
    expect(hub.state().questions).toEqual([]);
  });

  it("keeps the question when paused, returns the pause error, and continues after resume", async () => {
    const { hub, agent, events } = setup();
    const waiting = hub.askUser(agent, { question: "Pause me", timeoutMs: 50_000 });
    const asked = questionEvents(events)[0];
    if (asked === undefined) throw new Error("missing question");
    hub.setPaused(true);
    await expect(waiting).rejects.toThrow(/paused all agents/);
    expect(hub.state().questions).toHaveLength(1);
    expect(doneEvents(events)).toHaveLength(0);
    await expect(hub.askUser(agent, { questionId: asked.question.id, timeoutMs: 50_000 })).rejects.toThrow(
      /paused all agents/,
    );

    hub.setPaused(false);
    const resumed = hub.askUser(agent, { questionId: asked.question.id, timeoutMs: 50_000 });
    expect(hub.answerQuestion(asked.question.id, { kind: "text", text: "after resume" })).toBe(true);
    await expect(resumed).resolves.toEqual({
      status: "answered",
      answer: "after resume",
      question_id: asked.question.id,
    });
  });

  it("removes the question and ends the waiting call when the agent session ends", async () => {
    const { hub, agent, events } = setup();
    const waiting = hub.askUser(agent, { question: "Still there?", timeoutMs: 50_000 });
    const asked = questionEvents(events)[0];
    if (asked === undefined) throw new Error("missing question");
    hub.closeSession(agent);
    await expect(waiting).rejects.toThrow(/session ended/);
    expect(hub.state().questions).toEqual([]);
    expect(doneEvents(events).map((event) => event.id)).toEqual([asked.question.id]);
    expect(hub.answerQuestion(asked.question.id, { kind: "text", text: "late" })).toBe(false);
    await expect(hub.askUser(agent, { questionId: asked.question.id, timeoutMs: 50_000 })).rejects.toThrow(
      /No open question/,
    );
  });

  it("removes a timed-out question when its session ends", async () => {
    const { hub, agent, events } = setup();
    const waiting = hub.askUser(agent, { question: "Later?", timeoutMs: 5_000 });
    const asked = questionEvents(events)[0];
    if (asked === undefined) throw new Error("missing question");
    await vi.advanceTimersByTimeAsync(5_000);
    await waiting;
    expect(hub.state().questions).toHaveLength(1);
    hub.closeSession(agent);
    expect(hub.state().questions).toEqual([]);
    expect(doneEvents(events).map((event) => event.id)).toEqual([asked.question.id]);
    expect(hub.answerQuestion(asked.question.id, { kind: "text", text: "late" })).toBe(false);
  });

  it("never records a secret answer in events, logs, state or error text", async () => {
    const secret = "hunter2-login-code";
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { hub, agent, events, log } = setup();
    const other = hub.openSession(createSession("session-2"), "other-agent");
    const waiting = hub.askUser(agent, { question: "Enter the secret code", secret: true, timeoutMs: 50_000 });
    const asked = questionEvents(events)[0];
    if (asked === undefined) throw new Error("missing question");
    expect(asked.question.secret).toBe(true);
    await expect(hub.askUser(other, { questionId: asked.question.id, timeoutMs: 50_000 })).rejects.toThrow(
      /No open question/,
    );
    expect(hub.answerQuestion(asked.question.id, { kind: "text", text: secret })).toBe(true);
    const result = await waiting;
    expect(result).toEqual({ status: "answered", answer: secret, question_id: asked.question.id });
    expect(hub.state().questions).toEqual([]);
    await expect(hub.askUser(other, { questionId: asked.question.id, timeoutMs: 50_000 })).rejects.toThrow(
      /No open question/,
    );

    const entry = activityEntries(events)
      .map((event) => event.entry)
      .filter((candidate) => candidate.agentName === "claude-code")
      .at(-1);
    expect(entry?.summary).toBe("answered (hidden)");
    expect(log.some((line) => line.includes('"summary":"answered (hidden)"'))).toBe(true);
    const everything = JSON.stringify({
      events,
      log,
      state: hub.state(),
      console: [...consoleSpy.mock.calls, ...errorSpy.mock.calls],
    });
    expect(everything).not.toContain(secret);
    consoleSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it("includes the device name when a serial is given", async () => {
    const { hub, agent, events } = setup();
    const waiting = hub.askUser(agent, {
      question: "Check the phone screen",
      serial: "SERIAL1",
      timeoutMs: 50_000,
    });
    await vi.advanceTimersByTimeAsync(0);
    const asked = questionEvents(events)[0];
    if (asked === undefined) throw new Error("missing question");
    expect(asked.question.serial).toBe("SERIAL1");
    expect(asked.question.deviceName).toBe("Pixel 8");
    hub.answerQuestion(asked.question.id, { kind: "text", text: "looks right" });
    await waiting;
    expect(activityEntries(events).at(-1)?.entry.deviceName).toBe("Pixel 8");
  });

  it("runs through executeAction without needing a control permission", async () => {
    const { hub, agent, events } = setup();
    const waiting = executeAction({ hub, agent }, "ask_user", { question: "Ready?", timeout_s: 10 });
    const asked = questionEvents(events)[0];
    if (asked === undefined) throw new Error("missing question");
    hub.answerQuestion(asked.question.id, { kind: "text", text: "ready" });
    await expect(waiting).resolves.toEqual({
      status: "answered",
      answer: "ready",
      question_id: asked.question.id,
    });
    expect(events.some((event) => event.kind === "permission")).toBe(false);
  });
});
