import { randomUUID } from "node:crypto";
import { z } from "zod";
import { pageNodeSchema, pageViewSchema, type HandedTab, type PageAsk, type PageNode, type PageView } from "../../../shared/extension-protocol.js";
import type { ReadBatch, ReadPage, ReadResult, ReadWhat } from "../../../shared/extract/types.js";
import type { Point, Size } from "../../../shared/geometry.js";
import { ReadStepStopped, type Action, type ActionBatch, type ActResult, type Observation, type ObserveRequest, type Session, type Step, type StepResult } from "../contract.js";
import { refusedAddress, shortAddress, siteOf } from "./address.js";
import { KEY_NAMES, parseKey } from "./keys.js";
import { ADDRESS_MS, Early, missingText, NAMED_MS, pickNamed, severalText, STAYED } from "./named.js";
import { ConnectionLost } from "./pipe.js";
import { failedPage, pageFromExtraction, parseExtracted, readNeedsRetry } from "./read.js";
import { changesText, elementOf, FIELDS, fullText, isSecretField, lineOf, valueOf, type Item, namesAround } from "./snapshot.js";

/** How long a page may take to come. */
const LOAD_MS = 10_000;
/** How long a click may take to lead to another page. */
const LEAVE_MS = 5_000;
/** At rest when nothing changes for this long. Some pages never rest, so it isn't waited for longer than the second. */
const REST = { quiet: 250, most: 800 };
const BETWEEN = { quiet: 120, most: 500 };
/** A name is waited for by itself, so the page only needs a moment to react. */
const BY_NAME = { quiet: 40, most: 80 };
const POLL_MS = 25;
const KEPT_STATES = 32;

const checkedSchema = z.object({ node: pageNodeSchema, x: z.number(), y: z.number(), reachable: z.boolean(), around: z.array(z.string()) });
const stateSchema = pageViewSchema.pick({ document: true, address: true, changes: true, loading: true, leaving: true });

const sleep = (ms: number): Promise<void> => new Promise((resolve) => void setTimeout(resolve, ms));

/** The page itself said no, and did nothing. */
export class PageRefused extends Error {
  constructor(
    readonly stale: boolean,
    message: string,
  ) {
    super(message);
  }
}

class Failed extends Error {
  constructor(
    readonly outcome: "stale" | "failed" | "refused",
    message: string,
  ) {
    super(message);
  }
}

export interface FirefoxTab {
  readonly open: () => boolean;
  readonly now: () => HandedTab | undefined;
  /** Rejects with PageRefused, or with ConnectionLost when nobody knows whether it ran. */
  readonly page: (ask: PageAsk) => Promise<unknown>;
  /** Opens an address, or goes back without one. */
  readonly go: (address?: string) => Promise<unknown>;
  readonly picture: () => Promise<Uint8Array>;
}

interface Seen extends Item {
  readonly key: number;
}
interface State {
  readonly document: string;
  readonly seen: ReadonlyMap<number, Seen>;
  readonly lines: ReadonlyMap<number, string>;
  /** Everything there is in its order, because the words around a button say what it does. */
  readonly all: readonly Seen[];
}

/**
 * One tab of the user's own Firefox. There is no DevTools protocol for extensions there, so a script of the extension
 * in the page reads it and acts. Its clicks are the page's own events, not real input: some websites ignore them.
 */
export class FirefoxSession implements Session {
  private readonly name = randomUUID();
  private readonly states = new Map<string, State>();
  private readonly refs = new Map<string, number>();
  private lastRef = 0;
  private lastState = 0;

  constructor(
    private readonly tab: FirefoxTab,
    private readonly end: () => Promise<void>,
  ) {}

  connected(): boolean {
    return this.tab.open();
  }

  scope(): string | undefined {
    const tab = this.tab.now();
    return tab === undefined ? undefined : siteOf(tab.address);
  }

  async read(batch: ReadBatch, signal: AbortSignal): Promise<ReadResult> {
    const what: ReadWhat = batch.what ?? "text";
    const find = batch.find;
    const targets: (string | undefined)[] = batch.addresses !== undefined && batch.addresses.length > 0 ? [...batch.addresses] : [undefined];
    const pages: ReadPage[] = [];
    let stopped: string | undefined;
    let stopAfterRecord = false;
    const record = async (page: ReadPage): Promise<void> => {
      const index = pages.length;
      pages.push(page);
      const decision = await batch.onResult?.(index, page);
      if (decision !== undefined) {
        if (decision.page !== undefined) pages[index] = decision.page;
        if (decision.stop !== undefined) {
          stopped = decision.stop;
          stopAfterRecord = true;
        }
      }
    };
    for (let index = 0; index < targets.length; index += 1) {
      if (signal.aborted || stopAfterRecord) break;
      const target = targets[index];
      let readAt = new Date().toISOString();
      if (!this.connected()) {
        await record(failedPage(target, readAt, "The connection to Firefox is gone.", what));
        continue;
      }
      try {
        if (target === undefined) {
          const now = await this.state();
          if (now.address === "" || now.address === "about:blank") {
            await record(failedPage(undefined, readAt, "There is no page to read. Give an address.", what));
            continue;
          }
          const scope = siteOf(now.address);
          await batch.onStep({ index, address: now.address, ...(scope === undefined ? {} : { scope }) });
          if (signal.aborted) break;
          const finished = await this.readUntilReadable(what, find, Date.now(), signal);
          readAt = finished.readAt;
          await record(pageFromExtraction(finished.extracted, what, readAt));
          continue;
        }
        const refused = refusedAddress(target, true);
        if (refused !== undefined) {
          await record(failedPage(target, readAt, refused, what));
          continue;
        }
        const scope = siteOf(target);
        if (scope === undefined) {
          await record(failedPage(target, readAt, "Only http and https pages can be read.", what));
          continue;
        }
        await batch.onStep({ index, address: target, scope });
        if (signal.aborted) break;
        if (!this.connected()) {
          await record(failedPage(target, readAt, "The connection to Firefox is gone.", what));
          continue;
        }
        const before = await this.state().catch(() => undefined);
        if (before === undefined) {
          await record(failedPage(target, readAt, "The page isn't there any more. Look again.", what));
          continue;
        }
        await this.tab.go(target);
        const left = await this.leaves({ document: before.document, address: before.address }, LOAD_MS, signal);
        if (signal.aborted) break;
        if (left === "no") {
          const now = await this.state().catch(() => undefined);
          if (now === undefined || now.document === before.document) {
            await record(failedPage(target, readAt, "The page didn't load in time.", what));
            continue;
          }
        }
        const finished = await this.readUntilReadable(what, find, Date.now(), signal);
        readAt = finished.readAt;
        await record(pageFromExtraction(finished.extracted, what, readAt, target));
      } catch (error) {
        if (signal.aborted) break;
        if (error instanceof ReadStepStopped) {
          if (error.page !== undefined) await record(error.page);
          else await record(failedPage(target, readAt, error.message, what));
          stopped = error.message;
          break;
        }
        const message = error instanceof Error ? error.message : String(error);
        if (/isn't valid|not valid|page request|isn't connected any more/iu.test(message)) {
          throw new Error("This Firefox extension is older than Ghosthands, or the connection dropped. Reload the extension in Firefox and try again.", { cause: error });
        }
        await record(failedPage(target, readAt, message, what));
        if (error instanceof ConnectionLost) {
          for (let rest = index + 1; rest < targets.length; rest += 1) {
            const next = targets[rest];
            if (next !== undefined) await record(failedPage(next, new Date().toISOString(), "The connection to Firefox is gone.", what));
          }
          break;
        }
      }
    }
    return { pages, ...(stopped === undefined ? {} : { stopped }) };
  }

  /** Extracts the page, but stops waiting when the front tab moves to another document. */
  private async extractOrChange(
    what: ReadWhat,
    find: string | undefined,
    quick: boolean,
    signal: AbortSignal,
  ): Promise<{ readonly kind: "page"; readonly extracted: ReturnType<typeof parseExtracted> } | { readonly kind: "changed" }> {
    const before = await this.state().catch(() => undefined);
    const request = this.tab
      .page({
        do: "extract",
        what,
        ...(find === undefined ? {} : { find }),
        ...(quick ? { quick: true } : {}),
      })
      .then(
        (raw) => ({ ok: true as const, extracted: parseExtracted(raw) }),
        (error: unknown) => ({ ok: false as const, error }),
      );
    for (;;) {
      if (!this.connected()) throw new ConnectionLost("The connection to Firefox is gone.");
      if (signal.aborted) return { kind: "changed" };
      const outcome = await Promise.race([request, sleep(100).then(() => undefined)]);
      if (outcome !== undefined) {
        if (outcome.ok) return { kind: "page", extracted: outcome.extracted };
        const now = await this.state().catch(() => undefined);
        if (before === undefined || now === undefined || now.document !== before.document) return { kind: "changed" };
        throw outcome.error;
      }
      const now = await this.state().catch(() => undefined);
      if (before !== undefined && (now === undefined || now.document !== before.document)) return { kind: "changed" };
    }
  }

  /** Looks again at a ready page with no readable text or list, every 250 ms, for up to 4 s since it was usable. */
  private async readUntilReadable(
    what: ReadWhat,
    find: string | undefined,
    usableAt: number,
    signal: AbortSignal,
  ): Promise<{ readonly extracted: ReturnType<typeof parseExtracted>; readonly readAt: string }> {
    const deadline = usableAt + 4_000;
    let extracted: ReturnType<typeof parseExtracted> | undefined;
    let readAt = new Date().toISOString();
    let first = true;
    while (this.connected() && !signal.aborted) {
      if (!first) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) break;
        await sleep(Math.min(250, remaining));
        if (!this.connected() || signal.aborted) break;
      }
      const quick = !first;
      first = false;
      const outcome = await this.extractOrChange(what, find, quick, signal);
      if (outcome.kind === "page") {
        extracted = outcome.extracted;
        readAt = new Date().toISOString();
        if (!readNeedsRetry(extracted, what)) break;
      }
      if (Date.now() >= deadline) break;
    }
    if (extracted === undefined) {
      if (!this.connected()) throw new ConnectionLost("The connection to Firefox is gone.");
      if (signal.aborted) throw new Error("The page read was stopped.");
      const last = await this.extractOrChange(what, find, true, signal);
      if (last.kind === "page") {
        extracted = last.extracted;
        readAt = new Date().toISOString();
      } else {
        throw new Error("The page changed before it could be read.");
      }
    }
    return { extracted, readAt };
  }

  async observe(request: ObserveRequest): Promise<Observation> {
    if (request.log !== undefined) throw new Error("The console and requests can't be read in the user's Firefox. Use Chrome, Edge or a browser of your own.");
    const { view, items } = await this.readView();
    const observation = this.remember(view, items, request);
    if (request.picture !== true) return observation;
    if (items.some((item) => item.exposed === true)) return { ...observation, events: ["No picture, because a secret field shows its value."] };
    const data = await this.tab.picture();
    // The page may have moved on meanwhile, to a website nobody asked about.
    if ((await this.state()).document !== view.document) throw new Error("The page changed while the picture was taken. Look again.");
    return { ...observation, picture: { data, type: "image/jpeg" } };
  }

  async act(batch: ActionBatch, signal: AbortSignal): Promise<ActResult> {
    const state = this.states.get(batch.stateId);
    if (state === undefined) return { steps: [{ outcome: "refused", message: "This browser doesn't know that state. Look again." }] };
    const steps: StepResult[] = [];
    let stopped: string | undefined;
    let current = state;
    for (const [index, action] of batch.actions.entries()) {
      const before = await this.state().catch(() => undefined);
      const found = await this.named(current, action, signal);
      if ("outcome" in found) {
        steps.push(found);
        break;
      }
      current = found.state;
      // Right before the step: pages also change their address while an element is waited for.
      const from = action.expect === "navigation" ? await this.state().catch(() => undefined) : undefined;
      steps.push(await this.one(current, found.action, index, batch.onStep, signal));
      if (steps.at(-1)?.outcome !== "done" || signal.aborted) break;
      const left = from === undefined ? "same" : await this.leaves(from, LEAVE_MS, signal);
      const next = batch.actions[index + 1];
      if (next === undefined) break;
      // Numbers belong to one page. A name or a text to wait for is looked up on whatever page is there.
      const anyPage = next.do === "wait_for" || ("element" in next && typeof next.element === "string");
      // On the next page the element itself is waited for.
      if (!anyPage || left !== "document") await this.settle(anyPage ? BY_NAME : BETWEEN, signal);
      const now = await this.state().catch(() => undefined);
      if (now === undefined || (now.document !== current.document && !anyPage)) stopped = "The page changed, so the rest was not done.";
      else if (left === "no") stopped = STAYED;
      else if (siteOf(now.address) !== siteOf(action.do === "goto" ? action.address : (before?.address ?? ""))) {
        stopped = `The page moved to another site, ${siteOf(now.address) ?? "an empty page"}, so the rest was not done.`;
      }
      if (stopped !== undefined || now === undefined) break;
      if (now.document !== current.document) current = { document: now.document, seen: new Map(), lines: new Map(), all: [] };
    }
    if (!this.connected() || signal.aborted || steps.at(-1)?.outcome === "unknown") return { steps };
    const settled = await this.settle(REST, signal);
    const observation = await this.readView()
      .then(({ view, items }) => ({ ...this.remember(view, items, { since: batch.stateId }), settled }))
      .catch(() => undefined);
    return { steps, ...(observation === undefined ? {} : { observation }), ...(stopped === undefined ? {} : { stopped }) };
  }

  /** The page's script presses and lets go in one step, so nothing is ever held. */
  async releaseAll(): Promise<void> {}

  async close(): Promise<void> {
    this.states.clear();
    await this.end();
  }

  private async readView(): Promise<{ readonly view: PageView; readonly items: readonly Seen[] }> {
    const view = pageViewSchema.parse(await this.tab.page({ do: "look" }));
    return { view, items: view.nodes.map((node) => this.item(view.document, node)) };
  }

  private async state(): Promise<z.infer<typeof stateSchema>> {
    return stateSchema.parse(await this.tab.page({ do: "state" }));
  }

  private item(document: string, node: PageNode): Seen {
    const id = `${document} ${node.key}`;
    let ref = this.refs.get(id);
    if (ref === undefined) {
      this.lastRef += 1;
      ref = this.lastRef;
      this.refs.set(id, ref);
    }
    const { key, role, name, value = "", states } = node;
    const secret = node.secret === true || (FIELDS.has(role) && isSecretField({}, name));
    return {
      ref,
      key,
      role,
      name,
      states,
      ...(secret ? { secret: true, ...(value === "" && node.exposed !== true ? {} : { exposed: true }) } : { ...valueOf(value), ...(node.length === undefined ? {} : { length: node.length }) }),
      ...(node.address === undefined ? {} : { address: node.address }),
      frameId: "",
      loaderId: document,
      node: key,
    };
  }

  private remember(view: PageView, items: readonly Seen[], { since, find, all }: ObserveRequest): Observation {
    const known = since === undefined ? undefined : this.states.get(since);
    const before = known?.document === view.document ? known : undefined;
    let listed = fullText(items, all);
    let changes = false;
    if (find !== undefined) {
      const matches = items.filter((item) => lineOf(item).toLowerCase().includes(find.toLowerCase()));
      listed = matches.length === 0 ? { text: "Nothing on this page matches.", shown: [], length: 0 } : fullText(matches, all);
    } else if (before !== undefined) {
      const changed = changesText(before.lines, items, all);
      if (changed.length < listed.length) {
        listed = changed;
        changes = true;
      }
    }
    const live = new Map(items.map((item) => [item.ref, item]));
    const seen = new Map<number, Seen>();
    // What the agent saw earlier still counts, as long as it is there and unchanged.
    const earlier = before ?? [...this.states.values()].findLast((state) => state.document === view.document);
    for (const [ref, item] of earlier?.seen ?? []) if (live.has(ref)) seen.set(ref, item);
    for (const { ref } of listed.shown) {
      const item = live.get(ref);
      if (item !== undefined) seen.set(ref, item);
    }
    this.lastState += 1;
    const stateId = `${this.name}.${this.lastState}`;
    this.states.set(stateId, { document: view.document, seen, lines: new Map(items.map((item) => [item.ref, lineOf(item)])), all: items });
    for (const id of [...this.states.keys()].slice(0, -KEPT_STATES)) this.states.delete(id);
    const site = siteOf(view.address);
    return {
      stateId,
      ...(changes && since !== undefined ? { since } : {}),
      elements: listed.shown.map(elementOf),
      text: `${shortAddress(view.address)} ${JSON.stringify(view.title.slice(0, 200))}\n${listed.text}`,
      ...(site === undefined ? {} : { scope: site }),
      ...(view.address === "" ? {} : { address: view.address }),
    };
  }

  /** Waits until the page is there and rests. False when it kept changing. */
  private async settle({ quiet, most }: typeof REST, signal: AbortSignal): Promise<boolean> {
    const start = Date.now();
    let last = "";
    let since = start;
    let ready: number | undefined;
    while (!signal.aborted && this.connected()) {
      // Between two pages there is no script to answer.
      const now = await this.state().catch(() => undefined);
      const time = Date.now();
      if (now === undefined || now.loading) {
        ready = undefined;
        last = "";
        if (time - start > LOAD_MS) return false;
      } else {
        const line = `${now.document} ${now.changes}`;
        ready ??= time;
        if (line !== last) since = time;
        else if (time - since >= quiet) return true;
        last = line;
        if (time - ready > most) return false;
      }
      await sleep(POLL_MS);
    }
    return false;
  }

  /** Turns a name into the element that has it right now. Everything after this checks it like any other. */
  private async named(state: State, action: Action, signal: AbortSignal): Promise<{ readonly state: State; readonly action: Action } | StepResult> {
    if ((action.do !== "click" && action.do !== "fill" && action.do !== "select") || typeof action.element !== "string") return { state, action };
    const name = action.element;
    const early = new Early(action.expect === "navigation");
    let end = Date.now() + NAMED_MS;
    const last = Date.now() + LOAD_MS;
    while (!signal.aborted && this.connected()) {
      const page = await this.readView().catch(() => undefined);
      const picked = page === undefined ? undefined : pickNamed(page.items, action.do, name);
      // A page that is still coming may bring another one with that name, and its own scripts aren't there yet.
      const loading = page?.view.loading !== false;
      if (loading) end = Math.min(Date.now() + NAMED_MS, last);
      if (page !== undefined && picked !== undefined && (!loading || ("item" in picked && early.ready(picked)))) {
        if ("item" in picked) {
          const { item } = picked;
          const seen = new Map([...(page.view.document === state.document ? state.seen : []), [item.ref, item] as const]);
          return { state: { document: page.view.document, seen, lines: new Map(), all: page.items }, action: { ...action, element: item.ref } };
        }
        return { outcome: "failed", message: severalText(name, picked.several) };
      }
      if (Date.now() > end) return { outcome: "failed", message: missingText(name) };
      await sleep(POLL_MS);
    }
    return signal.aborted ? { outcome: "held" } : { outcome: "failed", message: "The connection to Firefox is gone. Nothing was sent. Look again." };
  }

  // ---- Acting ----

  private async one(state: State, action: Action, index: number, onStep: ActionBatch["onStep"], signal: AbortSignal): Promise<StepResult> {
    let sent = false;
    const allow = async (step: Omit<Step, "index">): Promise<void> => {
      try {
        await onStep({ index, ...step });
      } catch (error) {
        throw new Failed("refused", error instanceof Error ? error.message : "Not allowed.");
      }
    };
    /** The website of the page the agent saw. Every ask names that page, so nothing reaches another one. */
    const scope = async (): Promise<{ readonly scope?: string }> => {
      const now = await this.state();
      if (now.document !== state.document) throw new Failed("stale", "The page changed. Look at the new state.");
      const site = siteOf(now.address);
      return site === undefined ? {} : { scope: site };
    };
    /** Right before it is sent: the user may have taken a minute to answer. */
    const still = async (before: { readonly scope?: string }): Promise<void> => {
      if ((await scope()).scope !== before.scope) throw new Failed("stale", "The page moved to another site. Look again.");
    };
    try {
      if (signal.aborted) return { outcome: "held" };
      switch (action.do) {
        case "wait_for":
          await allow(await scope());
          return await this.waitFor(state, action.text, action.timeoutMs, signal);
        case "goto": {
          const refused = refusedAddress(action.address, true);
          if (refused !== undefined) throw new Failed("refused", refused);
          const site = siteOf(action.address);
          if (site === undefined) throw new Failed("refused", "Only http and https pages can be opened.");
          await allow({ scope: site });
          if (signal.aborted) return { outcome: "held" };
          const from = await this.state();
          sent = true;
          await this.tab.go(action.address);
          await this.leaves(from, LOAD_MS, signal);
          return { outcome: "done" };
        }
        case "press": {
          const key = parseKey(action.key);
          if (key === undefined) throw new Failed("failed", `That key can't be pressed. Use one character, ${KEY_NAMES.join(", ")}, or Shift+ with one of them.`);
          const where = await scope();
          const focused = (await this.readView()).items.find(({ states }) => states.includes("focused"));
          await allow({ ...where, ...(focused === undefined ? {} : { element: elementOf(focused) }), around: namesAround(state.all, focused?.ref) });
          await still(where);
          if ((await this.readView()).items.find(({ states }) => states.includes("focused"))?.ref !== focused?.ref) throw new Failed("stale", "Something else has the focus now. Look again.");
          if (signal.aborted) return { outcome: "held" };
          sent = true;
          await this.tab.page({ do: "press", document: state.document, key: key.key, shift: key.shift });
          return { outcome: "done" };
        }
        case "scroll": {
          const where = await scope();
          const item = action.element === undefined ? undefined : this.seen(state, action.element);
          const at = item === undefined ? middle(this.size()) : await this.check(state, item).then(({ at: point }) => point);
          await allow({ ...where, at, size: this.size(), ...(item === undefined ? {} : { element: elementOf(item) }) });
          await still(where);
          if (signal.aborted) return { outcome: "held" };
          sent = true;
          await this.tab.page({ do: "scroll", document: state.document, ...(item === undefined ? {} : { key: item.key }), ...action.by });
          return { outcome: "done" };
        }
        case "click":
        case "fill":
        case "select": {
          const item = this.seen(state, action.element);
          const where = await scope();
          const { at, texts, node } = await this.check(state, item);
          if (node.states.includes("disabled")) throw new Failed("failed", "This is disabled right now.");
          if (action.do === "fill" && (!FIELDS.has(item.role) || node.states.includes("readonly"))) throw new Failed("failed", "Nothing can be typed here.");
          await allow({ ...where, at, size: this.size(), element: elementOf(item), around: texts });
          await still(where);
          if (signal.aborted) return { outcome: "held" };
          const same = { document: state.document, key: item.key, role: item.role, name: item.name };
          sent = true;
          // The page's script checks the element once more in the same moment.
          if (action.do === "click") await this.tab.page({ do: "click", ...same });
          else if (action.do === "fill") await this.tab.page({ do: "fill", ...same, text: action.text });
          else await this.tab.page({ do: "select", ...same, option: action.option });
          return { outcome: "done" };
        }
        default:
          throw new Failed("refused", "That doesn't work in the user's Firefox. Use Chrome, Edge or a browser of your own for it.");
      }
    } catch (error) {
      if (error instanceof Failed) return { outcome: error.outcome, message: error.message };
      if (error instanceof PageRefused) return { outcome: error.stale ? "stale" : "failed", message: error.message };
      if (sent) return { outcome: "unknown" };
      if (error instanceof ConnectionLost) return { outcome: "failed", message: "The connection to Firefox is gone. Nothing was sent. Look again." };
      return { outcome: "stale", message: "The page changed while this was checked. Nothing was sent. Look at the new state." };
    }
  }

  private seen(state: State, ref: number | string): Seen {
    const item = typeof ref === "number" ? state.seen.get(ref) : undefined;
    if (item === undefined) throw new Failed("stale", `Number ${ref} isn't in the state you named. Look again.`);
    return item;
  }

  private async check(state: State, item: Seen): Promise<{ readonly at: Point; readonly texts: readonly string[]; readonly node: PageNode }> {
    const { node, x, y, reachable, around: texts } = checkedSchema.parse(await this.tab.page({ do: "check", document: state.document, key: item.key }));
    if (node.role !== item.role || node.name !== item.name) throw new Failed("stale", `Number ${item.ref} changed. Look at the new state.`);
    if (!reachable) throw new Failed("stale", `Something covers number ${item.ref}, so it wasn't used. Look at the new state.`);
    return { at: { x, y }, texts, node };
  }

  /** Until the new page answers. False when the old one stays for a while, as for a download. */
  private async leaves(from: { readonly document: string; readonly address: string }, within: number, signal: AbortSignal): Promise<"document" | "same" | "no"> {
    let end = Date.now() + within;
    const last = Date.now() + LOAD_MS;
    let moved: number | undefined;
    while (Date.now() < end && !signal.aborted && this.connected()) {
      const now = await this.state().catch(() => undefined);
      if (now !== undefined && now.document !== from.document) return "document";
      if (now?.leaving === true) end = last;
      else if (now !== undefined && now.address !== from.address) {
        moved ??= Date.now();
        if (Date.now() - moved >= ADDRESS_MS) return "same";
      }
      await sleep(POLL_MS);
    }
    return "no";
  }

  private async waitFor(state: State, text: string, timeoutMs: number, signal: AbortSignal): Promise<StepResult> {
    const end = Date.now() + Math.min(timeoutMs, 30_000);
    const wanted = text.toLowerCase();
    for (;;) {
      if (signal.aborted) return { outcome: "held" };
      const { view, items } = await this.readView();
      if (view.document !== state.document) return { outcome: "stale", message: "The page changed. Look at the new state." };
      if (items.some((item) => lineOf(item).toLowerCase().includes(wanted))) return { outcome: "done" };
      if (Date.now() > end) return { outcome: "failed", message: "The text didn't show up in time." };
      await sleep(250);
    }
  }

  private size(): Size {
    const { width, height } = this.tab.now() ?? { width: 1280, height: 800 };
    return { width, height };
  }
}

const middle = ({ width, height }: Size): Point => ({ x: width / 2, y: height / 2 });
