import { expect } from "vitest";
import type { Action, Driver, Element, Observation, Session } from "./contract.js";
import { DriverHost, type ActionLogEntry, type HostActResult, type HostRules } from "./host.js";

/** A driver with a device the suite can interfere with. The target runs already, so the driver attaches to it. */
export interface Rig {
  readonly driver: Driver;
  readonly target: string;
  /** The names of a button, a text field and a password field that is filled with `secret`. */
  readonly button: string;
  readonly field: string;
  readonly secretField: string;
  readonly secret: string;
  /** The name of a link or button that leads to another page. */
  readonly link: string;
  /** Puts another button with the same name in the button's place. */
  replaceButton(): void | Promise<void>;
  /** Changes something that has nothing to do with the button. */
  changeElsewhere(): void | Promise<void>;
  /** The next input still arrives, then the connection breaks. */
  loseConnectionAfterInput(): void;
  /** Calls back once while the next click holds the button down. */
  whilePressed(callback: () => void): void;
  /** Everything that reached the device so far, one entry for each input. */
  received(): readonly string[];
  /** How many fingers, keys and buttons are down. */
  pressed(): number;
  /** Whether the user's app or tab is still open. */
  running(): boolean;
}

export interface ConformanceCase {
  readonly name: string;
  run(rig: Rig): Promise<void>;
}

const ANNA = { id: "session-anna", name: "anna" };
const BEN = { id: "session-ben", name: "ben" };

function hostFor(rig: Rig, rules: Partial<HostRules> = {}) {
  const log: ActionLogEntry[] = [];
  const host = new DriverHost({
    drivers: [rig.driver],
    rules: {
      permission: async () => true,
      risk: () => undefined,
      confirm: async () => false,
      watched: () => true,
      draw: async () => undefined,
      log: (entry) => void log.push(entry),
      ...rules,
    },
  });
  return { host, log, target: { kind: rig.driver.kind, id: rig.target } };
}

type Setup = ReturnType<typeof hostFor>;

async function look({ host, target }: Setup, agent = ANNA): Promise<Observation> {
  const seen = await host.observe(agent, target);
  if (!seen.ok) throw new Error(`Observing failed: ${seen.message}`);
  return seen.observation;
}

function named(seen: Observation, name: string): Element {
  const element = seen.elements.find((other) => other.name === name);
  if (element === undefined) throw new Error(`"${name}" is not in the observation.`);
  return element;
}

const click = (seen: Observation, name: string): Action => ({ do: "click", element: named(seen, name).ref });
const outcomes = (result: { readonly steps: HostActResult["steps"] }): string[] => result.steps.map((step) => step.outcome);
const never = (): AbortSignal => new AbortController().signal;

async function direct(rig: Rig): Promise<{ session: Session; seen: Observation }> {
  const session = await rig.driver.open(rig.target, "attach", never());
  return { session, seen: await session.observe({}, never()) };
}

/** The table in docs/adr/0002-device-driver-contract.md, in its order. */
export const CONFORMANCE: readonly ConformanceCase[] = [
  {
    name: "1. an element replaced between observe and act is stale, and nothing is sent",
    async run(rig) {
      const setup = hostFor(rig);
      const seen = await look(setup);
      await rig.replaceButton();
      const result = await setup.host.act(ANNA, setup.target, seen.stateId, [click(seen, rig.button), click(seen, rig.button)]);
      expect(outcomes(result)).toEqual(["stale"]);
      expect(result).toMatchObject({ notRun: 1, stopped: { reason: "stale" } });
      expect(rig.received()).toEqual([]);
      expect(result.observation?.stateId).not.toBe(seen.stateId);
      expect(result.observation).toBeDefined();
    },
  },
  {
    name: "1. an element replaced while the user is asked is stale too",
    async run(rig) {
      const setup = hostFor(rig, {
        risk: () => "spends money",
        confirm: async () => {
          await rig.replaceButton();
          return true;
        },
      });
      const seen = await look(setup);
      const result = await setup.host.act(ANNA, setup.target, seen.stateId, [click(seen, rig.button)]);
      expect(outcomes(result)).toEqual(["stale"]);
      expect(rig.received()).toEqual([]);
    },
  },
  {
    name: "2. an unrelated change elsewhere doesn't stop the action",
    async run(rig) {
      const setup = hostFor(rig, { draw: async () => rig.changeElsewhere() });
      const seen = await look(setup);
      await rig.changeElsewhere();
      const result = await setup.host.act(ANNA, setup.target, seen.stateId, [click(seen, rig.button)]);
      expect(outcomes(result)).toEqual(["done"]);
      expect(rig.received()).toHaveLength(1);
    },
  },
  {
    name: "3. a state id of another agent, session or run is refused",
    async run(rig) {
      const first = hostFor(rig);
      const seen = await look(first);
      await look(first, BEN);
      const action = [click(seen, rig.button)];
      expect(outcomes(await first.host.act(BEN, first.target, seen.stateId, action))).toEqual(["refused"]);

      await first.host.close(first.target);
      await look(first);
      expect(outcomes(await first.host.act(ANNA, first.target, seen.stateId, action))).toEqual(["refused"]);

      const restarted = hostFor(rig);
      await look(restarted);
      expect(outcomes(await restarted.host.act(ANNA, restarted.target, seen.stateId, action))).toEqual(["refused"]);

      // The driver itself refuses it as well.
      const old = await direct(rig);
      const other = await direct(rig);
      const batch = { stateId: old.seen.stateId, actions: [click(old.seen, rig.button)], onStep: async () => undefined };
      expect(outcomes(await other.session.act(batch, never()))).toEqual(["refused"]);
      expect(rig.received()).toEqual([]);
    },
  },
  {
    name: "4. a pause in the middle of a batch stops the rest and releases everything",
    async run(rig) {
      const setup = hostFor(rig);
      const seen = await look(setup);
      let paused: Promise<void> | undefined;
      let pressedBefore = 0;
      rig.whilePressed(() => {
        pressedBefore = rig.pressed();
        paused = setup.host.pause();
      });
      const button = click(seen, rig.button);
      const result = await setup.host.act(ANNA, setup.target, seen.stateId, [button, button, button]);
      await paused;
      expect(paused).toBeDefined();
      expect(pressedBefore).toBeGreaterThan(0);
      expect(rig.received()).toHaveLength(1);
      expect(rig.pressed()).toBe(0);
      expect(["held", "unknown"]).toContain(outcomes(result).at(-1));
      expect(result.stopped?.reason).toBe("paused");
      expect(await setup.host.observe(ANNA, setup.target)).toMatchObject({ ok: false, outcome: "held" });
    },
  },
  {
    name: "4. a pause while an action is checked keeps that action from running",
    async run(rig) {
      let paused: Promise<void> | undefined;
      const setup: Setup = hostFor(rig, {
        draw: async ({ step }) => {
          if (step.index === 1) paused = setup.host.pause();
        },
      });
      const seen = await look(setup);
      const button = click(seen, rig.button);
      const result = await setup.host.act(ANNA, setup.target, seen.stateId, [button, button, button]);
      await paused;
      expect(outcomes(result)).toEqual(["done", "held"]);
      expect(result.notRun).toBe(1);
      expect(rig.received()).toHaveLength(1);
      expect(rig.pressed()).toBe(0);
    },
  },
  {
    name: "5. a connection lost after sending is unknown, and nothing is sent again",
    async run(rig) {
      const setup = hostFor(rig);
      const seen = await look(setup);
      const button = click(seen, rig.button);
      rig.loseConnectionAfterInput();
      const result = await setup.host.act(ANNA, setup.target, seen.stateId, [button, button]);
      expect(outcomes(result)).toEqual(["unknown"]);
      expect(result.notRun).toBe(1);
      expect(setup.log.map((entry) => (entry.phase === "ended" ? entry.outcome : entry.phase))).toEqual(["sending", "unknown", "stopped"]);
      expect(result.stopped?.reason).toBe("driver");

      // Only looking again gives a state that works.
      expect(outcomes(await setup.host.act(ANNA, setup.target, seen.stateId, [button]))).toEqual(["refused"]);
      const fresh = await look(setup);
      expect(rig.received()).toHaveLength(1);
      expect(outcomes(await setup.host.act(ANNA, setup.target, fresh.stateId, [click(fresh, rig.button)]))).toEqual(["done"]);
    },
  },
  {
    name: "6. onStep has finished before anything of an action reaches the device",
    async run(rig) {
      let before = 0;
      const atLog: number[] = [];
      const setup: Setup = hostFor(rig, {
        draw: async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
        },
        log: (entry) => {
          if (entry.phase === "sending") atLog.push(rig.received().length - before);
        },
      });
      const first = await look(setup);
      const actions: Action[] = [
        click(first, rig.button),
        { do: "fill", element: named(first, rig.field).ref, text: "WINTER" },
        { do: "press", key: "Enter" },
      ];
      for (const action of actions) {
        before = rig.received().length;
        const seen = await look(setup);
        expect(outcomes(await setup.host.act(ANNA, setup.target, seen.stateId, [action]))).toEqual(["done"]);
        expect(rig.received().length).toBeGreaterThan(before);
      }
      expect(atLog).toEqual([0, 0, 0]);
    },
  },
  {
    name: "6. nothing is sent when onStep says no",
    async run(rig) {
      const { session, seen } = await direct(rig);
      const button = click(seen, rig.button);
      const asked: number[] = [];
      const onStep = async ({ index }: { readonly index: number }): Promise<void> => {
        asked.push(index);
        throw new Error("No.");
      };
      await session.act({ stateId: seen.stateId, actions: [button, button], onStep }, never()).catch(() => undefined);
      expect(asked).toEqual([0]);
      expect(rig.received()).toEqual([]);
    },
  },
  {
    name: "7. a second writer is refused, and gets its turn when the first is gone",
    async run(rig) {
      let go = (): void => undefined;
      const drawn = new Promise<void>((resolve) => {
        go = resolve;
      });
      const setup = hostFor(rig, { draw: () => drawn });
      const [anna, ben] = [await look(setup), await look(setup, BEN)];
      const running = setup.host.act(ANNA, setup.target, anna.stateId, [click(anna, rig.button), click(anna, rig.button)]);
      const second = await setup.host.act(BEN, setup.target, ben.stateId, [click(ben, rig.button)]);
      expect(outcomes(second)).toEqual(["refused"]);
      expect(rig.received()).toEqual([]);
      go();
      expect(outcomes(await running)).toEqual(["done", "done"]);
      expect(rig.received()).toHaveLength(2);

      await setup.host.agentLeft(ANNA.id);
      const again = await look(setup, BEN);
      expect(outcomes(await setup.host.act(BEN, setup.target, again.stateId, [click(again, rig.button)]))).toEqual(["done"]);
    },
  },
  {
    name: "8. closing after attaching leaves the user's app open",
    async run(rig) {
      const setup = hostFor(rig);
      expect(rig.running()).toBe(true);
      await look(setup);
      await setup.host.close(setup.target);
      expect(rig.running()).toBe(true);
    },
  },
  {
    name: "9. the value of a secret field is in no observation and no log",
    async run(rig) {
      const typed = "typed-hunter2";
      const told: unknown[] = [];
      const setup = hostFor(rig, {
        risk: (context) => {
          told.push(context.step);
          return undefined;
        },
      });
      const seen = await look(setup);
      const field = named(seen, rig.secretField);
      expect(field.secret).toBe(true);
      told.push(seen, await setup.host.act(ANNA, setup.target, seen.stateId, [click(seen, rig.secretField)]));
      const after = await look(setup);
      const fill: Action = { do: "fill", element: field.ref, text: typed };
      const filled = await setup.host.act(ANNA, setup.target, after.stateId, [fill]);
      expect(outcomes(filled)).toEqual(["done"]);
      told.push(after, filled, await look(setup), setup.log);

      // Also what the driver itself hands to the core.
      const { session, seen: raw } = await direct(rig);
      const steps: unknown[] = [];
      const onStep = async (step: unknown): Promise<void> => void steps.push(step);
      told.push(raw, await session.act({ stateId: raw.stateId, actions: [{ do: "click", element: named(raw, rig.secretField).ref }], onStep }, never()), steps);
      const everything = JSON.stringify(told);
      expect(everything).not.toContain(rig.secret);
      expect(everything).not.toContain(typed);
    },
  },
  {
    name: "a page change ends the batch, unless the action expects it",
    async run(rig) {
      const setup = hostFor(rig);
      const seen = await look(setup);
      const press: Action = { do: "press", key: "Enter" };
      const surprised = await setup.host.act(ANNA, setup.target, seen.stateId, [click(seen, rig.link), press]);
      expect(outcomes(surprised)).toEqual(["done"]);
      expect(surprised).toMatchObject({ notRun: 1, stopped: { reason: "driver" } });
      const next = await look(setup);
      const expected = await setup.host.act(ANNA, setup.target, next.stateId, [{ ...click(next, rig.link), expect: "navigation" }, press]);
      expect(outcomes(expected)).toEqual(["done", "done"]);
    },
  },
];
