import { describe, expect, it, vi } from "vitest";
import { PermissionBroker, type Answer, type PermissionRequest } from "./permissions.js";

const view: PermissionRequest = { agentId: "a1", serial: "S", capability: "view" };
const control: PermissionRequest = { ...view, capability: "control" };

describe("PermissionBroker", () => {
  it("asks once and remembers the answer", async () => {
    const ask = vi.fn<(r: PermissionRequest) => Promise<Answer>>(async () => "allow");
    const broker = new PermissionBroker(ask);
    expect(await broker.check(view)).toBe("allow");
    expect(await broker.check(view)).toBe("allow");
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("shares one prompt between concurrent requests", async () => {
    let answer: (a: Answer) => void = () => undefined;
    const ask = vi.fn<(r: PermissionRequest) => Promise<Answer>>(() => new Promise((resolve) => (answer = resolve)));
    const broker = new PermissionBroker(ask);
    const both = Promise.all([broker.check(control), broker.check(control)]);
    answer("deny");
    expect(await both).toEqual(["deny", "deny"]);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("lets control imply view", async () => {
    const ask = vi.fn<(r: PermissionRequest) => Promise<Answer>>(async () => "allow");
    const broker = new PermissionBroker(ask);
    await broker.check(control);
    expect(await broker.check(view)).toBe("allow");
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("reports pending when nobody answers in time, and remembers a later answer", async () => {
    vi.useFakeTimers();
    let answer: (a: Answer) => void = () => undefined;
    const ask = vi.fn<(r: PermissionRequest) => Promise<Answer>>(() => new Promise((resolve) => (answer = resolve)));
    const broker = new PermissionBroker(ask, 1000);
    const first = broker.check(view);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await first).toBe("pending");
    answer("allow");
    await vi.advanceTimersByTimeAsync(0);
    expect(await broker.check(view)).toBe("allow");
    expect(ask).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("forgets an agent's answers", async () => {
    const ask = vi.fn<(r: PermissionRequest) => Promise<Answer>>(async () => "allow");
    const broker = new PermissionBroker(ask);
    await broker.check(view);
    broker.forgetAgent("a1");
    await broker.check(view);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("lists remembered answers and forgets a pending answer before it settles", async () => {
    let resolve: (answer: Answer) => void = () => undefined;
    const ask = vi.fn<(r: PermissionRequest) => Promise<Answer>>();
    ask.mockImplementationOnce(() => new Promise((done) => (resolve = done)));
    ask.mockResolvedValue("allow");
    const broker = new PermissionBroker(ask);
    const pending = broker.check(view);
    broker.forgetAgent("a1");
    resolve("allow");
    expect(await pending).toBe("allow");
    expect(broker.list()).toEqual([]);
    await expect(broker.check(view)).resolves.toBe("allow");
    expect(ask).toHaveBeenCalledTimes(2);
    expect(broker.list()).toEqual([
      { agentId: "a1", serial: "S", capability: "view", answer: "allow" },
    ]);
  });

  it("asks separately for the camera and microphone", async () => {
    const ask = vi.fn<(r: PermissionRequest) => Promise<Answer>>(async () => "allow");
    const broker = new PermissionBroker(ask);
    await broker.check(control);
    expect(await broker.check({ ...view, capability: "front_camera" })).toBe("allow");
    expect(await broker.check({ ...view, capability: "mic" })).toBe("allow");
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("skips the prompt for a remembered grant and forgets one answer on revoke", async () => {
    const ask = vi.fn<(r: PermissionRequest) => Promise<Answer>>(async () => "allow");
    const saved = new Set(["a1\nS\ncontrol"]);
    const broker = new PermissionBroker(
      ask,
      50_000,
      (request) =>
        saved.has(`${request.agentId}\n${request.serial}\n${request.capability}`) ||
        (request.capability === "view" && saved.has(`${request.agentId}\n${request.serial}\ncontrol`)),
    );
    expect(await broker.check(control)).toBe("allow");
    expect(await broker.check(view)).toBe("allow");
    expect(ask).not.toHaveBeenCalled();

    const other: PermissionRequest = { ...view, agentId: "a2" };
    expect(await broker.check(other)).toBe("allow");
    broker.forget(other);
    expect(await broker.check(other)).toBe("allow");
    expect(ask).toHaveBeenCalledTimes(2);
  });
});
