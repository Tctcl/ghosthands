import type { Action, ActionBatch, ActResult, Driver, Element, FormFact, FormSentEvidence, Observation, ObserveRequest, Session, StepResult, Target } from "./contract.js";

/** Ways to break the contract, to prove that the conformance suite notices each of them. */
export type Fault =
  | "acts-on-replaced"
  | "no-second-look"
  | "any-change-is-stale"
  | "accepts-any-state"
  | "ignores-refusal"
  | "goes-on-after-pause"
  | "keeps-pressed"
  | "sends-again"
  | "claims-done"
  | "sends-before-step"
  | "closes-the-users-app"
  | "tells-secrets"
  | "goes-on-after-page-change";

interface Item {
  readonly ref: number;
  readonly role: string;
  name: string;
  value?: string;
  readonly secret?: boolean;
  readonly address?: string;
}

/** One page of a pretend app: a button, a voucher field, a password field, a link and a clock. */
export class FakeDevice {
  /** Everything that reached the device, in order. */
  readonly received: string[] = [];
  readonly pressed = new Set<string>();
  running: boolean;
  online = true;
  page = 1;
  items: Item[] = [];
  /** Runs once while the next button is held down. */
  whilePressed: (() => void) | undefined;
  loseConnectionAfterInput = false;
  /** The form a click or Enter would send, for tests of the form ledger. */
  form: FormFact | undefined;
  /** Whether that click or Enter really sends the form. */
  sendsForm = false;
  /** The evidence a send leaves. Defaults to a navigation. */
  formEvidence: FormSentEvidence | undefined;
  /** For tests of logs: the lines `observe` returns and the site they belong to. */
  logs: readonly string[] = [];
  site: string | undefined;
  /** The page's own address, when a test wants one. */
  pageAddress: string | undefined;
  private lastRef = 0;

  constructor(
    readonly id: string,
    running: boolean,
    readonly secret: string,
  ) {
    this.running = running;
    this.load();
  }

  load(): void {
    this.items = [
      this.item("button", "Check out"),
      this.item("textbox", "Voucher", ""),
      { ...this.item("textbox", "Password", this.secret), secret: true },
      this.item("link", "Next page"),
      this.item("text", "Clock", "12:00"),
    ];
  }

  item(role: string, name: string, value?: string): Item {
    this.lastRef += 1;
    return { ref: this.lastRef, role, name, ...(value === undefined ? {} : { value }) };
  }

  /** The same words, but another element, as after a list has moved. */
  replace(name: string): void {
    this.items = this.items.map((item) => (item.name === name ? this.item(item.role, item.name, item.value) : item));
  }

  async input(action: Action, sticky: boolean): Promise<void> {
    if (!this.online) throw new Error("The connection is gone.");
    const target = "element" in action ? this.items.find((item) => item.ref === action.element) : undefined;
    this.received.push(target === undefined ? action.do : `${action.do} ${target.name}`);
    if (action.do === "click") {
      this.pressed.add("button");
      this.whilePressed?.();
      this.whilePressed = undefined;
      await new Promise((resolve) => setTimeout(resolve, 1));
      if (!sticky) this.pressed.clear();
      if (target?.role === "link") {
        this.page += 1;
        this.load();
      }
    }
    if (action.do === "fill" && target !== undefined) target.value = action.text;
    if (this.loseConnectionAfterInput) {
      this.loseConnectionAfterInput = false;
      this.online = false;
      throw new Error("The connection is gone.");
    }
  }
}

class FakeSession implements Session {
  private readonly states = new Map<string, { readonly text: string; readonly items: readonly Item[] }>();
  private static lastState = 0;
  private closed = false;

  constructor(
    private readonly device: FakeDevice,
    private readonly attached: boolean,
    private readonly faults: ReadonlySet<Fault>,
  ) {}

  connected(): boolean {
    return this.device.online && !this.closed;
  }

  scope(): string | undefined {
    return this.device.site;
  }

  async observe(request: ObserveRequest): Promise<Observation> {
    if (!this.connected()) throw new Error("The connection is gone. Observe the target again to reconnect.");
    const before = request.since === undefined ? undefined : this.states.get(request.since);
    const seen = this.look(before === undefined ? undefined : request.since);
    const wanted = request.find?.toLowerCase();
    const logs =
      request.log === undefined
        ? undefined
        : this.device.logs.filter((line) => wanted === undefined || line.toLowerCase().includes(wanted));
    if (this.device.site === undefined && this.device.pageAddress === undefined && logs === undefined) return seen;
    return {
      ...seen,
      ...(this.device.site === undefined ? {} : { scope: this.device.site }),
      ...(this.device.pageAddress === undefined ? {} : { address: this.device.pageAddress }),
      ...(logs === undefined ? {} : { log: logs }),
    };
  }

  async act(batch: ActionBatch, signal: AbortSignal): Promise<ActResult> {
    const seen = this.states.get(batch.stateId);
    if (seen === undefined && !this.faults.has("accepts-any-state")) {
      return { steps: [{ outcome: "refused", message: "This session doesn't know that state id." }] };
    }
    const steps: StepResult[] = [];
    let stopped: string | undefined;
    for (const [index, action] of batch.actions.entries()) {
      const page = this.device.page;
      if (signal.aborted && !this.faults.has("goes-on-after-pause")) {
        steps.push({ outcome: "held" });
        break;
      }
      if (this.faults.has("sends-before-step")) await this.device.input(action, false);
      const element = this.same(seen, action);
      if (element === "changed") {
        steps.push({ outcome: "stale", message: "This element changed. Look at the new state." });
        break;
      }
      const form = action.do === "click" || action.do === "press" ? this.device.form : undefined;
      try {
        const step = {
          index,
          ...(element === undefined ? {} : { element: this.shown(element) }),
          at: { x: 10, y: 10 },
          around: this.text().split("\n"),
          ...(form === undefined ? {} : { form }),
        };
        await batch.onStep(step);
      } catch {
        if (!this.faults.has("ignores-refusal") && !this.faults.has("goes-on-after-pause")) {
          steps.push({ outcome: "refused" });
          break;
        }
      }
      if (signal.aborted && !this.faults.has("goes-on-after-pause")) {
        steps.push({ outcome: "held" });
        break;
      }
      if (this.same(seen, action) === "changed" && !this.faults.has("no-second-look")) {
        steps.push({ outcome: "stale", message: "This element changed. Look at the new state." });
        break;
      }
      if (!this.faults.has("sends-before-step")) {
        try {
          await this.device.input(action, this.faults.has("keeps-pressed"));
        } catch {
          if (this.faults.has("sends-again")) this.device.received.push(`${action.do} again`);
          return { steps: [...steps, { outcome: this.faults.has("claims-done") ? "done" : "unknown" }] };
        }
      }
      const evidence = form !== undefined && this.device.sendsForm ? (this.device.formEvidence ?? "navigation") : undefined;
      const result: StepResult = { outcome: "done", ...(evidence === undefined ? {} : { formSent: evidence }) };
      steps.push(result);
      batch.onResult?.(index, result);
      const more = index < batch.actions.length - 1;
      if (more && this.device.page !== page && action.expect !== "navigation" && !this.faults.has("goes-on-after-page-change")) {
        stopped = "The page changed, so the rest was not done.";
        break;
      }
    }
    return { steps, observation: this.look(batch.stateId), ...(stopped === undefined ? {} : { stopped }) };
  }

  async releaseAll(): Promise<void> {
    if (!this.faults.has("keeps-pressed")) this.device.pressed.clear();
  }

  async close(): Promise<void> {
    this.closed = true;
    this.states.clear();
    if (!this.attached || this.faults.has("closes-the-users-app")) this.device.running = false;
  }

  /** The element an action means, if it is still the one from that state. */
  private same(seen: { readonly text: string; readonly items: readonly Item[] } | undefined, action: Action): Item | "changed" | undefined {
    if (this.faults.has("any-change-is-stale") && seen?.text !== this.text()) return "changed";
    if (!("element" in action) || action.element === undefined) return undefined;
    const then = seen?.items.find((item) => item.ref === action.element);
    const now = this.device.items.find((item) => item.ref === action.element);
    if (now !== undefined && (this.faults.has("accepts-any-state") || (then?.role === now.role && then.name === now.name))) return now;
    const lookalike = this.device.items.find((item) => item.role === then?.role && item.name === then.name);
    return (this.faults.has("acts-on-replaced") ? lookalike : undefined) ?? "changed";
  }

  private shown(item: Item): Element {
    const { value, ...element } = item;
    return value === undefined || item.secret === true ? element : { ...element, value };
  }

  private text(): string {
    return this.device.items
      .map((item) => {
        const secret = item.secret === true && !this.faults.has("tells-secrets");
        return `${item.ref} ${item.role} "${item.name}"${item.value === undefined ? "" : secret ? " (secret)" : ` = ${item.value}`}`;
      })
      .join("\n");
  }

  private look(since?: string): Observation {
    FakeSession.lastState += 1;
    const stateId = `s${FakeSession.lastState}`;
    const text = this.text();
    const before = since === undefined ? undefined : this.states.get(since);
    this.states.set(stateId, { text, items: this.device.items.map((item) => ({ ...item })) });
    if (since === undefined || before === undefined) return { stateId, elements: this.device.items.map((item) => this.shown(item)), text };
    const old = new Set(before.text.split("\n"));
    const lines = text.split("\n");
    return {
      stateId,
      since,
      elements: this.device.items.filter((_item, index) => !old.has(lines[index] ?? "")).map((item) => this.shown(item)),
      text: lines.filter((line) => !old.has(line)).join("\n"),
    };
  }
}

/** A driver for devices that exist only in memory. */
export class FakeDriver implements Driver {
  readonly kind = "fake";
  readonly capabilities: Driver["capabilities"];
  private readonly faults: ReadonlySet<Fault>;

  constructor(
    readonly devices: readonly FakeDevice[],
    options: { readonly maxTargets?: number; readonly faults?: readonly Fault[] } = {},
  ) {
    this.capabilities = { actions: ["click", "fill", "press", "goto", "upload", "click_at"], streams: [], maxTargets: options.maxTargets ?? 4 };
    this.faults = new Set(options.faults);
  }

  async discover(): Promise<readonly Target[]> {
    return this.devices.map(({ id, running }) => ({ id, name: `Fake ${id}`, running }));
  }

  async open(target: string, how: "attach" | "start"): Promise<Session> {
    const device = this.devices.find((other) => other.id === target);
    if (device === undefined) throw new Error("This target isn't there any more.");
    device.online = true;
    device.running = true;
    return new FakeSession(device, how === "attach", this.faults);
  }
}
