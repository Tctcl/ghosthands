import { afterEach, describe, expect, it, vi } from "vitest";
import type { Action, ActionBatch, ActResult } from "./contract.js";
import { FakeDevice, FakeDriver } from "./fake.js";
import { DriverHost, describeAction, type ActionLogEntry, type HostOptions, type HostRules } from "./host.js";

const ANNA = { id: "1", name: "anna" };
const BEN = { id: "2", name: "ben" };
const CLEO = { id: "3", name: "cleo" };
const TAB = { kind: "fake", id: "tab-1" };
const ENTER: Action = { do: "press", key: "Enter" };

function setup(rules: Partial<HostRules> = {}, options: Partial<HostOptions> = {}, maxTargets = 4) {
  const devices = [new FakeDevice("tab-1", true, "s"), new FakeDevice("tab-2", true, "s"), new FakeDevice("new", false, "s")];
  const driver = new FakeDriver(devices, { maxTargets });
  const log: ActionLogEntry[] = [];
  const host = new DriverHost({
    drivers: [driver],
    rules: {
      permission: async () => true,
      risk: () => undefined,
      confirm: async () => false,
      watched: () => true,
      draw: async () => undefined,
      log: (entry) => void log.push(entry),
      ...rules,
    },
    stopMs: 20,
    ...options,
  });
  const look = async (agent = ANNA, target = TAB) => {
    const seen = await host.observe(agent, target);
    if (!seen.ok) throw new Error(seen.message);
    return seen.observation;
  };
  const [device] = devices;
  if (device === undefined) throw new Error("No device.");
  return { host, driver, devices, device, log, look };
}

/** Replaces what the driver does with a batch. */
function acting(driver: FakeDriver, act: (batch: ActionBatch, signal: AbortSignal) => Promise<ActResult>): void {
  const open = driver.open.bind(driver);
  driver.open = async (target, how) => Object.assign(await open(target, how), { act });
}

const outcomes = (result: Pick<ActResult, "steps">): string[] => result.steps.map((step) => step.outcome);

describe("DriverHost", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks for every action, not once per batch", async () => {
    let asked = 0;
    const { host, look, device } = setup({ permission: async ({ capability }) => capability === "view" || ++asked < 3 });
    const { stateId } = await look();
    const result = await host.act(ANNA, TAB, stateId, [ENTER, ENTER, ENTER, ENTER]);
    expect(outcomes(result)).toEqual(["done", "done", "refused"]);
    expect(result.notRun).toBe(1);
    expect(device.received).toHaveLength(2);
  });

  it("asks about the exact risky action and sends nothing after a no", async () => {
    const confirm = vi.fn<HostRules["confirm"]>(async () => false);
    const { host, look, device, log } = setup({ risk: ({ step }) => (step.element?.name === "Check out" ? "buys something" : undefined), confirm });
    const seen = await look();
    const ref = seen.elements.find((element) => element.name === "Check out")?.ref ?? 0;
    const result = await host.act(ANNA, TAB, seen.stateId, [ENTER, { do: "click", element: ref }]);
    expect(outcomes(result)).toEqual(["done", "refused"]);
    expect(confirm.mock.calls[0]?.[0]).toMatchObject({ action: { do: "click", element: ref }, step: { index: 1 } });
    expect(device.received).toEqual(["press"]);
    expect(log.filter((entry) => entry.phase === "sending")).toHaveLength(1);
  });

  it("stops when nobody watches any more", async () => {
    let watched = true;
    const { host, look, device } = setup({ watched: () => watched, draw: async ({ step }) => void (watched = step.index < 1) });
    const { stateId } = await look();
    expect(outcomes(await host.act(ANNA, TAB, stateId, [ENTER, ENTER, ENTER]))).toEqual(["done", "held"]);
    expect(device.received).toHaveLength(1);
    expect(await host.observe(ANNA, TAB)).toMatchObject({ ok: false, outcome: "held" });
  });

  it("sends nothing when the action can't be drawn or written down", async () => {
    const broken = (): never => {
      throw new Error("Broken.");
    };
    for (const rules of [{ draw: async () => broken() }, { log: broken }]) {
      const { host, look, device } = setup(rules);
      const { stateId } = await look();
      expect(outcomes(await host.act(ANNA, TAB, stateId, [ENTER, ENTER]))).toEqual(["failed"]);
      expect(device.received).toEqual([]);
    }
  });

  it("writes an action down before it is sent, without typed text", async () => {
    const received: number[] = [];
    const test: ReturnType<typeof setup> = setup({ log: (entry) => void (entry.phase === "sending" && received.push(test.device.received.length)) });
    const { stateId } = await test.look();
    await test.host.act(ANNA, TAB, stateId, [ENTER, ENTER]);
    expect(received).toEqual([0, 1]);

    expect(describeAction({ do: "fill", element: 2, text: "hunter2" })).toBe("fill 2, 7 characters");
    expect(describeAction({ do: "press", key: "x" })).toBe("press a character key");
    expect(describeAction({ do: "goto", address: "https://me:pw@shop.example/reset?token=abc#x" })).toBe("goto https://shop.example/reset");
  });

  it("marks actions by position as unchecked and refuses what the driver can't do", async () => {
    const { host, look, log } = setup();
    const { stateId } = await look();
    await host.act(ANNA, TAB, stateId, [{ do: "click_at", at: { x: 1, y: 2 } }]);
    expect(log[0]).toMatchObject({ phase: "sending", unchecked: true });
    expect(outcomes(await host.act(ANNA, TAB, stateId, [{ do: "back" }]))).toEqual(["refused"]);
    expect(outcomes(await host.act(ANNA, TAB, stateId, []))).toEqual(["refused"]);
    expect(outcomes(await host.act(ANNA, TAB, stateId, Array.from({ length: 21 }, () => ENTER)))).toEqual(["refused"]);
  });

  it("reads the scope without observing, with the same view permission for target and scope", async () => {
    const asks: string[] = [];
    const { host, driver, device } = setup({
      permission: async ({ capability, scope }) => {
        asks.push(`${capability} ${scope ?? "-"}`);
        return scope !== "other.example";
      },
    });
    const open = driver.open.bind(driver);
    driver.open = async (target, how) =>
      Object.assign(await open(target, how), {
        observe: async () => {
          throw new Error("scope must not observe");
        },
      });
    device.site = "shop.example";
    expect(await host.scope(ANNA, TAB)).toEqual({ ok: true, scope: "shop.example" });
    expect(asks).toEqual(["view -", "view shop.example"]);
    device.site = "other.example";
    expect(await host.scope(ANNA, TAB)).toMatchObject({ ok: false, outcome: "refused", reason: "permission" });
    expect(device.received).toEqual([]);
  });

  it("hands the page address and link addresses to the agent unchanged", async () => {
    const { look, device } = setup();
    device.pageAddress = "https://example.com/list?q=tea";
    device.items = [{ ...device.item("link", "Item"), address: "https://example.com/item?token=abc" }];
    const seen = await look();
    expect(seen.address).toBe("https://example.com/list?q=tea");
    expect(seen.elements).toMatchObject([{ role: "link", name: "Item", address: "https://example.com/item?token=abc" }]);
    expect(seen.elements[0]?.address).toBe("https://example.com/item?token=abc");
  });

  it("compares with an earlier state only when it belongs to the agent", async () => {
    const { host, look, device } = setup();
    const { stateId } = await look();
    device.replace("Clock");
    const changes = await host.observe(ANNA, TAB, { since: stateId });
    expect(changes).toMatchObject({ ok: true, observation: { since: stateId, elements: [{ name: "Clock" }] } });
    expect(await host.observe(BEN, TAB, { since: stateId })).toMatchObject({ ok: false, outcome: "refused" });
  });

  it("gives and logs one of a few reasons for every early end", async () => {
    const reasons = async (rules: Partial<HostRules>, actions: readonly Action[], before?: (host: DriverHost) => Promise<void>) => {
      const { host, look, log } = setup(rules);
      const { stateId } = await look();
      await before?.(host);
      const { stopped } = await host.act(ANNA, TAB, stateId, actions);
      const logged = log.flatMap((entry) => (entry.phase === "stopped" ? [entry.reason] : []));
      expect(logged).toEqual(stopped === undefined ? [] : [stopped.reason]);
      return stopped?.reason;
    };
    let watched = true;
    expect(await reasons({}, [ENTER])).toBeUndefined();
    expect(await reasons({}, [{ do: "click", element: 99 }])).toBe("stale");
    expect(await reasons({}, [ENTER], (host) => host.pause())).toBe("paused");
    expect(await reasons({}, [ENTER], (host) => host.takeOver(TAB))).toBe("paused");
    expect(await reasons({ permission: async ({ capability }) => capability === "view" }, [ENTER])).toBe("permission");
    expect(await reasons({ risk: () => "buys something" }, [ENTER])).toBe("permission");
    expect(await reasons({ watched: () => watched, draw: async () => void (watched = false) }, [ENTER])).toBe("watcher");
    expect(await reasons({}, [])).toBe("limit");
    expect(await reasons({}, [{ do: "back" }])).toBe("driver");
  });

  it("keeps only a short piece of the texts around an element", async () => {
    const risk = vi.fn<HostRules["risk"]>(() => undefined);
    const { host, driver, look } = setup({ risk });
    acting(driver, async ({ onStep }) => {
      await onStep({ index: 0, around: Array.from({ length: 500 }, () => "x".repeat(5_000)) });
      return { steps: [{ outcome: "done" }] };
    });
    const { stateId } = await look();
    await host.act(ANNA, TAB, stateId, [ENTER]);
    const around = risk.mock.calls[0]?.[0].step.around ?? [];
    expect(around).toHaveLength(20);
    expect(around.every((text) => text.length === 120)).toBe(true);
  });

  it("never passes a state id of one target to another", async () => {
    const { host, driver, look } = setup();
    const act = vi.fn<() => Promise<ActResult>>(async () => ({ steps: [] }));
    acting(driver, act);
    const { stateId } = await look();
    await look(ANNA, { kind: "fake", id: "tab-2" });
    expect(outcomes(await host.act(ANNA, { kind: "fake", id: "tab-2" }, stateId, [ENTER]))).toEqual(["refused"]);
    expect(act).not.toHaveBeenCalled();
  });

  describe("with a driver that misbehaves", () => {
    it("calls an action unknown when the driver crashes after it was let through", async () => {
      const { host, driver, look, log } = setup();
      acting(driver, async ({ onStep }) => {
        await onStep({ index: 0 });
        await onStep({ index: 1 });
        throw new Error("Crashed.");
      });
      const { stateId } = await look();
      expect(outcomes(await host.act(ANNA, TAB, stateId, [ENTER, ENTER, ENTER]))).toEqual(["done", "unknown"]);
      expect(log.flatMap((entry) => (entry.phase === "ended" ? [entry.outcome] : []))).toEqual(["done", "unknown"]);
      expect(outcomes(await host.act(ANNA, TAB, stateId, [ENTER]))).toEqual(["refused"]);
    });

    it("doesn't believe a driver that says it did what was never let through", async () => {
      const { host, driver, look } = setup();
      acting(driver, async () => ({ steps: [{ outcome: "done" }] }));
      const { stateId } = await look();
      expect(outcomes(await host.act(ANNA, TAB, stateId, [ENTER]))).toEqual(["unknown"]);
    });

    it("stops waiting for a driver that hangs, and lets nothing more through", async () => {
      const { host, driver, look, device } = setup();
      let later: Promise<void> | undefined;
      let wake = (): void => undefined;
      const asleep = new Promise<void>((resolve) => {
        wake = resolve;
      });
      acting(driver, async ({ onStep }) => {
        await onStep({ index: 0 });
        device.pressed.add("finger");
        await asleep;
        later = onStep({ index: 1 });
        await later;
        return { steps: [] };
      });
      const { stateId } = await look();
      const running = host.act(ANNA, TAB, stateId, [ENTER, ENTER]);
      await vi.waitFor(() => expect(device.pressed.size).toBe(1));
      await host.pause();
      expect(outcomes(await running)).toEqual(["unknown"]);
      expect(device.pressed.size).toBe(0);
      host.resume();
      const fresh = await look();
      expect(outcomes(await host.act(ANNA, TAB, fresh.stateId, [ENTER]))).toEqual(["refused"]);
      wake();
      await vi.waitFor(() => expect(later).toBeDefined());
      await expect(later).rejects.toThrow("must not run");
    });
  });

  describe("stopping", () => {
    it("starts paused after a restart and works again after resume", async () => {
      const { host, look } = setup({}, { paused: true });
      expect(await host.observe(ANNA, TAB)).toMatchObject({ ok: false, outcome: "held" });
      expect(await host.pool(ANNA, "fake")).toMatchObject({ ok: false, outcome: "held" });
      host.resume();
      expect((await look()).elements).not.toHaveLength(0);
    });

    it("ends an open question on pause, and a late yes doesn't count", async () => {
      let answer = (_yes: boolean): void => undefined;
      const { host, look, device } = setup({
        permission: ({ capability }) => (capability === "view" ? Promise.resolve(true) : new Promise((resolve) => (answer = resolve))),
      });
      const { stateId } = await look();
      const running = host.act(ANNA, TAB, stateId, [ENTER]);
      await new Promise((resolve) => setTimeout(resolve, 0));
      await host.pause();
      expect(outcomes(await running)).toEqual(["held"]);
      host.resume();
      answer(true);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(device.received).toEqual([]);
    });

    it("pauses one agent and leaves the other working", async () => {
      const { host, look } = setup();
      await host.pause(ANNA.id);
      expect(await host.observe(ANNA, TAB)).toMatchObject({ outcome: "held" });
      const { stateId } = await look(BEN);
      expect(outcomes(await host.act(BEN, TAB, stateId, [ENTER]))).toEqual(["done"]);
    });

    it("holds agents while the user has the target", async () => {
      const { host, look } = setup();
      const { stateId } = await look();
      await host.takeOver(TAB);
      expect(outcomes(await host.act(ANNA, TAB, stateId, [ENTER]))).toEqual(["held"]);
      host.handBack(TAB);
      expect((await host.act(ANNA, TAB, stateId, [ENTER])).stopped?.reason).toBe("stale");
      expect(outcomes(await host.act(ANNA, TAB, (await look()).stateId, [ENTER]))).toEqual(["done"]);
    });

    it("gives the lease to another agent after a quiet time", async () => {
      let now = 0;
      const { host, look } = setup({}, { quietMs: 1_000, now: () => now });
      const [anna, ben] = [await look(), await look(BEN)];
      await host.act(ANNA, TAB, anna.stateId, [ENTER]);
      expect(outcomes(await host.act(BEN, TAB, ben.stateId, [ENTER]))).toEqual(["refused"]);
      now = 1_000;
      expect(outcomes(await host.act(BEN, TAB, ben.stateId, [ENTER]))).toEqual(["done"]);
    });
  });

  it("marks declined answers and permissions with a real field", async () => {
    const denied = vi.fn<HostRules["confirm"]>(async () => false);
    const skipped = vi.fn<HostRules["confirm"]>(async () => "skipped");
    for (const confirm of [denied, skipped]) {
      const { host, look } = setup({ risk: () => "buys something", confirm });
      const { stateId } = await look();
      const result = await host.act(ANNA, TAB, stateId, [ENTER]);
      expect(result.steps[0]?.outcome).toBe("refused");
      expect(result.stopped).toMatchObject({ reason: "permission", declined: true });
    }
    const { host } = setup({ permission: async () => false });
    expect(await host.observe(ANNA, TAB)).toMatchObject({ ok: false, outcome: "refused", declined: true });
  });

  it("lets a macro holder's lease go on handBack", async () => {
    const { host, look } = setup();
    const MACRO = { id: "user-macro", name: "you" };
    await host.takeOver(TAB, MACRO.id);
    const seen = await look(MACRO);
    expect(outcomes(await host.act(MACRO, TAB, seen.stateId, [ENTER]))).toEqual(["done"]);
    host.handBack(TAB);
    const ben = await look(BEN);
    expect(outcomes(await host.act(BEN, TAB, ben.stateId, [ENTER]))).toEqual(["done"]);
  });

  it("aborts observe and act when the caller's signal is aborted", async () => {
    const { host, look, device } = setup();
    const aborted = new AbortController();
    aborted.abort();
    expect(await host.observe(ANNA, TAB, {}, aborted.signal)).toMatchObject({ ok: false, outcome: "held" });
    const { stateId } = await look();
    const before = device.received.length;
    const result = await host.act(ANNA, TAB, stateId, [ENTER], aborted.signal);
    expect(result.steps[0]?.outcome).toBe("held");
    expect(device.received.length).toBe(before);
  });

  describe("the pool", () => {
    it("never gives one target to two agents, and says how many are ahead", async () => {
      const { host } = setup({}, { maxTargets: { fake: 2 } });
      const [first, second] = await Promise.all([host.pool(ANNA, "fake"), host.pool(BEN, "fake")]);
      expect(first).toMatchObject({ ok: true });
      expect(second).toMatchObject({ ok: true });
      expect(first.ok && second.ok && first.target.id !== second.target.id).toBe(true);
      expect(await host.pool(CLEO, "fake")).toMatchObject({ ok: false, ahead: 0 });
      expect(await host.pool({ id: "4", name: "dan" }, "fake")).toMatchObject({ ok: false, ahead: 1 });
      await host.agentLeft(ANNA.id);
      expect(await host.pool({ id: "4", name: "dan" }, "fake")).toMatchObject({ ok: false, ahead: 1 });
      expect(await host.pool(CLEO, "fake")).toMatchObject({ ok: true });
      expect(await host.pool({ id: "4", name: "dan" }, "fake")).toMatchObject({ ok: false, ahead: 0 });
    });

    it("counts a target that is still being opened", async () => {
      const { host } = setup({}, {}, 1);
      const both = await Promise.all([host.pool(ANNA, "fake"), host.pool(BEN, "fake")]);
      expect(both).toMatchObject([{ ok: true }, { ok: false, outcome: "held", ahead: 0 }]);
    });

    it("can't be raised above the driver's own limit", async () => {
      const { host } = setup({}, { maxTargets: { fake: 9 } }, 1);
      expect(await host.pool(ANNA, "fake")).toMatchObject({ ok: true });
      expect(await host.pool(BEN, "fake")).toMatchObject({ ok: false, ahead: 0 });
      expect(await host.observe(BEN, { kind: "fake", id: "tab-2" })).toMatchObject({ ok: false, outcome: "failed" });
    });

    it("gives nothing to an agent that was paused while the user was asked", async () => {
      const { host }: ReturnType<typeof setup> = setup({
        permission: async ({ agent }) => {
          if (agent.id === ANNA.id) await host.pause(ANNA.id);
          return true;
        },
      });
      expect(await host.pool(ANNA, "fake")).toMatchObject({ ok: false, outcome: "held" });
      const [one, two, three] = [await host.pool(BEN, "fake"), await host.pool(BEN, "fake"), await host.pool(BEN, "fake")];
      expect([one.ok, two.ok, three.ok]).toEqual([true, true, true]);
    });
  });
});
