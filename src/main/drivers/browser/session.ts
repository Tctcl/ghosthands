import { randomUUID } from "node:crypto";
import type { BrowserInput, PageDialog } from "../../../shared/browsers.js";
import type { ExtractOptions, ReadBatch, ReadPage, ReadResult, ReadWhat } from "../../../shared/extract/types.js";
import type { Point, Size } from "../../../shared/geometry.js";
import { riskyButton, sendButton } from "../../agents/risky.js";
import {
  ReadStepStopped,
  type Action,
  type ActionBatch,
  type ActResult,
  type DialogEnd,
  type DialogEvent,
  type Element,
  type FormFact,
  type FormFieldFact,
  type FormSentEvidence,
  type FrameSink,
  type Observation,
  type ObserveRequest,
  type Session,
  type Step,
  type StepResult,
  type StopStream,
  type StreamKind,
} from "../contract.js";
import { refusedAddress, shortAddress, siteOf } from "./address.js";
import { KEY_NAMES, parseKey, userKey } from "./keys.js";
import { VIEW, type RunningBrowser } from "./launch.js";
import {
  MAX_LOG_LINES,
  consoleCallLine,
  exceptionLine,
  logEntryLine,
  loggedAddress,
  requestLine,
  type RequestRecord,
} from "./logs.js";
import { ADDRESS_MS, Early, missingText, NAMED_MS, pickNamed, severalText, STAYED } from "./named.js";
import { ConnectionLost, type CdpEvent } from "./pipe.js";
import {
  extractionExpression,
  failedPage,
  pageFromExtraction,
  parseExtracted,
  readNeedsRetry,
  readyExpression,
  readyStateSchema,
  type ReadyState,
} from "./read.js";
import {
  changesText,
  type Whole,
  describeAx,
  elementOf,
  FIELDS,
  flatten,
  fullText,
  isSecretField,
  lineOf,
  type AxNode,
  type Item, namesAround } from "./snapshot.js";

/** A page or a frame in it. Frames from other sites run in a process, and so a protocol session, of their own. */
interface FrameInfo {
  readonly id: string;
  readonly parentId: string | undefined;
  readonly sessionId: string;
  readonly loaderId: string;
  readonly url: string;
}

interface CdpFrame {
  readonly id: string;
  readonly parentId?: string;
  readonly loaderId: string;
  readonly url: string;
}
interface CdpFrameTree {
  readonly frame: CdpFrame;
  readonly childFrames?: readonly CdpFrameTree[];
}

/** One thing under a point or with the focus, for recording what the user did. */
export interface BrowserElementInfo {
  readonly role: string;
  readonly name: string;
  readonly secret?: true;
}

interface State {
  readonly id: string;
  readonly loaderId: string;
  /** What the agent has seen, by number. */
  readonly seen: ReadonlyMap<number, Item>;
  /** Every line of the page, to tell what changed. */
  readonly lines: ReadonlyMap<number, string>;
  /** Everything on the page in its order, because the words around a button say what it does. */
  readonly all: readonly Item[];
  readonly events: number;
  /** The dialog the agent saw with it. */
  readonly dialog?: string;
}

interface OpenDialog extends PageDialog {
  readonly sessionId: string;
  timer: NodeJS.Timeout;
}

/** What is about to be sent, checked and ready. */
interface Prepared {
  /** What had the focus, for a key. */
  readonly focus?: string;
  readonly step: Omit<Step, "index">;
  /** Runs `sent` right before the first input. */
  readonly send: (sent: () => void, signal: AbortSignal) => Promise<void>;
}

/** The page opened a file chooser. */
interface FileAsked {
  readonly sessionId: string;
  readonly node: number | undefined;
  readonly several: boolean;
}

/** One action with whether it could have sent a form. */
interface Acted {
  readonly result: StepResult;
  readonly form: boolean;
}

/** How many navigations and requests had happened before an action. */
interface SendMark {
  readonly navigations: number;
  readonly requests: number;
  readonly loaderId: string;
}

interface RawField {
  readonly label: string;
  readonly name: string;
  readonly kind: string;
  readonly value: string;
  readonly length: number;
  readonly search: boolean;
  readonly hidden: boolean;
  readonly type: string;
  readonly autocomplete: string;
  readonly id: string;
  readonly placeholder: string;
}

interface RawForm {
  readonly button: string;
  readonly form: { readonly method: string; readonly button: string; readonly fields: readonly RawField[] } | null;
  readonly fields: readonly RawField[];
  readonly ignore?: boolean;
}

interface Focused {
  /** The same as long as the focus stays where it is. */
  readonly id: string;
  readonly frame: FrameInfo;
  readonly on?: { readonly element: Element; readonly objectId: string; readonly node: number };
}

/** An end that is certain: nothing was sent, or it surely didn't work. */
class Failed extends Error {
  constructor(
    readonly outcome: "stale" | "failed" | "refused",
    message: string,
  ) {
    super(message);
  }
}

/** The page asks something. Until that is answered it does nothing, and commands to it hang. */
class DialogOpen extends Error {}
const ANSWER_FIRST = "The page asks something and waits. Nothing was sent. Answer the dialog first.";

const QUIET_MS = 120;
/** How long the focus may take to follow a click into a frame. */
const FOCUS_MS = 500;
/** Some pages never rest, because of their ads, so it isn't waited for longer than this once they are there. */
const SETTLE_MS = 800;
/** How long a new page may take to be drawn before it is clicked anyway. */
const PAINT_MS = 600;
const PAINTED = `performance.getEntriesByType("paint").some(({ name }) => name === "first-contentful-paint")`;
/** A name is waited for by itself, so the page only needs a moment to react. */
const BY_NAME_MS = 80;
/** How long a click may take to start leading to another page. */
const LEAVE_MS = 2_000;
const LOAD_MS = 10_000;
const CHOOSER_MS = 3_000;
const MAX_WAIT_MS = 30_000;
const KEPT_STATES = 64;
const KEPT_EVENTS = 20;
/** Long enough for the user to be asked, short enough that a forgotten page goes on. */
const DIALOG_MS = 120_000;
const MAX_MESSAGE = 500;
const MAX_FORM_FIELDS = 300;
const MAX_FORM_VALUE = 5_000;
const NETWORK_LIMITS = { maxTotalBufferSize: 64 * 1024, maxResourceBufferSize: 16 * 1024, maxPostDataSize: 1024 } as const;
const WHY_CANCELLED = { timeout: "nobody answered it in time", paused: "the user paused agents", left: "you went on without an answer" } as const;
const WORLD = "ghosthands";

/**
 * Counts changes that matter, in a world of its own that the page can't see or touch. Styles and classes are
 * left out, because an animation would never come to rest.
 */
const WATCH = `(() => {
  if (globalThis.count === undefined) {
    globalThis.count = 0;
    globalThis.ghosthandsChangedAt = performance.now();
    const changed = (list) => {
      globalThis.count += list.length;
      const main = document.querySelector("main, article, [role=main]");
      if (main === null) return;
      for (const record of list) {
        const target = record.target;
        const el = target && target.nodeType === 1 ? target : target && target.parentElement;
        if (el && (main === el || main.contains(el) || el.contains(main))) {
          globalThis.ghosthandsChangedAt = performance.now();
          return;
        }
      }
    };
    new MutationObserver(changed).observe(document, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ["disabled", "hidden", "open", "href", "src", "value", "aria-hidden", "aria-disabled", "aria-expanded", "aria-label", "aria-busy"],
    });
  }
  return globalThis.count + (document.readyState === "loading" ? " loading" : "");
})()`;

/** Whether pressing at the hit node reaches this element: it is inside it, or its label. */
const REACHES = `function (hit) {
  const wanted = this.nodeType === Node.TEXT_NODE ? this.parentElement : this;
  const labels = wanted?.labels ? [...wanted.labels] : [];
  for (let node = hit; node; node = node.assignedSlot ?? node.parentNode ?? node.host) {
    if (node === wanted || labels.includes(node)) return true;
  }
  return false;
}`;

/** The nearest thing under a click that can be pressed or filled, from an icon or text inside it up to its control. */
const PRESSABLE_ANCESTOR = `function () {
  const SELECTOR = 'button,a[href],input:not([type="hidden"]),select,textarea,summary,[role="button"],[role="link"],[role="textbox"],[role="searchbox"],[role="combobox"],[role="checkbox"],[role="radio"],[role="switch"],[role="slider"],[role="spinbutton"],[role="tab"],[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"],[role="option"],[role="treeitem"],[contenteditable=""],[contenteditable="true"]';
  let node = this.nodeType === 1 ? this : this.parentElement;
  while (node) {
    if (node.matches && node.matches(SELECTOR)) return node;
    if (node.tagName === 'LABEL' && node.control) return node.control;
    if (node.isContentEditable) return node;
    const parent = node.parentElement ?? (node.parentNode && node.parentNode.host ? node.parentNode.host : null);
    node = parent;
  }
  return null;
}`;

/** The one action that isn't an input event: input can't reach the list that a <select> opens outside the page. */
const CHOOSE = `function (wanted) {
  if (!(this instanceof HTMLSelectElement)) return { error: "This isn't a simple list. Click it and then the entry." };
  const names = [...this.options].map((option) => option.label.trim());
  const at = [...this.options].findIndex((option, index) => !option.disabled && (names[index] === wanted || option.value === wanted));
  if (at < 0) return { error: "There is no such entry. It has: " + names.slice(0, 30).join(", ") };
  this.options[at].selected = true;
  this.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  this.dispatchEvent(new Event("change", { bubbles: true }));
  return {};
}`;

/** Finds the form of a clicked button or a pressed field, or the visible fields around a button outside a form. */
const FORM_INFO = `function (mode) {
  const clean = (value) => String(value ?? "").replace(/\\s+/g, " ").trim().slice(0, 200);
  const textOf = (node) => {
    if (!node) return "";
    const copy = node.cloneNode(true);
    if (copy.querySelectorAll) for (const control of copy.querySelectorAll("input, select, textarea, button")) control.remove();
    return clean(copy.textContent);
  };
  const nameOf = (el) => {
    const labelledby = clean(el.getAttribute("aria-labelledby"));
    if (labelledby !== "") {
      const text = clean(labelledby.split(/\\s+/).map((id) => textOf(document.getElementById(id))).filter(Boolean).join(" "));
      if (text !== "") return text;
    }
    const aria = clean(el.getAttribute("aria-label"));
    if (aria !== "") return aria;
    if (el instanceof HTMLInputElement && ["submit", "button", "reset"].includes((el.type || "").toLowerCase())) {
      const value = clean(el.value);
      if (value !== "") return value;
    }
    if (el.labels && el.labels.length > 0) {
      const text = clean([...el.labels].map((label) => textOf(label)).filter(Boolean).join(" "));
      if (text !== "") return text;
    }
    const title = clean(el.getAttribute("title"));
    if (title !== "") return title;
    if (el instanceof HTMLButtonElement) {
      const text = clean(el.textContent);
      if (text !== "") return text;
    }
    const placeholder = clean(el.getAttribute("placeholder"));
    if (placeholder !== "") return placeholder;
    const name = clean(el.getAttribute("name"));
    if (name !== "") return name;
    return clean(el.id);
  };
  const valueOf = (el) => {
    if (el instanceof HTMLSelectElement) {
      return [...el.selectedOptions].map((option) => (option.value !== "" ? option.value : clean(option.textContent))).join(",");
    }
    if (el instanceof HTMLInputElement) {
      const type = (el.type || "").toLowerCase();
      if (type === "checkbox" || type === "radio") return el.checked ? (el.value || "on") : "";
      if (type === "file") return el.files ? [...el.files].map((file) => file.name).join(",") : "";
    }
    return typeof el.value === "string" ? el.value : clean(el.textContent);
  };
  const skip = new Set(["submit", "button", "reset", "image"]);
  const isControl = (el) => {
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
    if (!(el instanceof HTMLInputElement)) return false;
    return !skip.has((el.type || "").toLowerCase());
  };
  const fieldOf = (el) => {
    const type = el instanceof HTMLInputElement ? (el.getAttribute("type") ?? el.type ?? "").toLowerCase() : "";
    const name = clean(el.getAttribute("name"));
    const id = clean(el.id);
    const placeholder = clean(el.getAttribute("placeholder"));
    const label = nameOf(el);
    const role = (el.getAttribute("role") ?? "").toLowerCase();
    const hint = (label + " " + name + " " + id + " " + placeholder).toLowerCase();
    const search = type === "search" || role === "searchbox" || /search|filter|suche|filtern|recherche|buscar|filtrar/.test(hint) || ["q", "s", "query", "search"].includes(name.toLowerCase());
    const full = valueOf(el);
    return {
      label, name, kind: el.tagName.toLowerCase() + (type === "" ? "" : ":" + type), value: full.length > ${MAX_FORM_VALUE} ? full.slice(0, ${MAX_FORM_VALUE}) : full,
      length: full.length, search, hidden: el instanceof HTMLInputElement && type === "hidden", type,
      autocomplete: clean(el.getAttribute("autocomplete")), id, placeholder,
    };
  };
  const allFields = (root, visibleOnly) => {
    const found = [];
    for (const el of root.querySelectorAll("input, select, textarea")) {
      if (found.length >= ${MAX_FORM_FIELDS}) break;
      if (!isControl(el)) continue;
      if (visibleOnly) {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        const style = getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) continue;
      }
      found.push(fieldOf(el));
    }
    return found;
  };
  const el = this;
  const isButton = el instanceof HTMLButtonElement || (el instanceof HTMLInputElement && ["submit", "button"].includes((el.type || "").toLowerCase()));
  const isReset = el instanceof HTMLButtonElement ? (el.type || "").toLowerCase() === "reset" : el instanceof HTMLInputElement && (el.type || "").toLowerCase() === "reset";
  if (mode === "press" && (el instanceof HTMLTextAreaElement || el.isContentEditable === true)) {
    return { button: "", form: null, fields: [], ignore: true };
  }
  const form = el.form instanceof HTMLFormElement ? el.form : el.closest ? el.closest("form") : null;
  if (form !== null && !isReset) {
    const submitter = isButton ? el : form.querySelector('button:not([type]), button[type="submit"], input[type="submit"], input[type="image"]');
    const button = isButton ? nameOf(el) : submitter ? nameOf(submitter) : "";
    const withMethod = isButton ? el : submitter;
    const override = withMethod && withMethod.hasAttribute("formmethod") ? withMethod.getAttribute("formmethod") : null;
    const attr = override !== null && override.trim() !== "" ? override : form.getAttribute("method");
    const method = attr === null || attr.trim() === "" ? "get" : attr.trim().toLowerCase();
    return { button, form: { method, button, fields: allFields(form, false) }, fields: [] };
  }
  let fields = [];
  for (let parent = el.parentElement; parent && parent !== document.documentElement; parent = parent.parentElement) {
    const near = allFields(parent, true);
    if (near.length > 0) {
      fields = near;
      break;
    }
  }
  if (fields.length === 0) fields = allFields(document.body ?? document.documentElement, true);
  return { button: nameOf(el), form: null, fields };
}`;

/** The text the user selected. A password never leaves its field. */
const SELECTED = `(() => {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  if (!document.hasFocus() || at?.tagName === "IFRAME" || at?.type === "password") return "";
  if (typeof at?.value === "string" && typeof at.selectionStart === "number") return at.value.slice(at.selectionStart, at.selectionEnd);
  return String(getSelection());
})()`;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => void setTimeout(resolve, ms));
/** The page can't be shown to agents. What was done before still counts. */
class NotShown extends Error {}

const quote = (text: unknown): string => JSON.stringify(typeof text === "string" ? text.slice(0, 200) : "");

export interface TabHooks {
  readonly atClose: () => Promise<void>;
  /** The page asked for a new tab or window. */
  readonly onWindow?: () => void;
}

/** One tab of a browser that Ghosthands started. */
export class BrowserSession implements Session {
  private readonly frames = new Map<string, FrameInfo>();
  private readonly worlds = new Map<string, { readonly loaderId: string; readonly contextId: number }>();
  private readonly states = new Map<string, State>();
  private readonly refs = new Map<string, number>();
  /** Fields that were secret once. "Show password" turns one into a normal text field. */
  private readonly secrets = new Set<string>();
  private readonly events: string[] = [];
  private eventCount = 0;
  /** Two sessions can look at the same page, so its own ids don't tell them apart. */
  private readonly name = randomUUID();
  private lastState = 0;
  private lastRef = 0;
  private loading = false;
  /** HTTP status of the current main document, when a response told us. */
  private documentStatus: number | undefined;
  /** Frames that got a process of their own and aren't connected yet. */
  private preparing = 0;
  private dialog: OpenDialog | undefined;
  private lastDialog = 0;
  /** Ends every command the page can't answer while a dialog is open. */
  private readonly interrupts = new Set<() => void>();
  private readonly dialogListeners = new Set<(event: DialogEvent) => void>();
  /** A message to the user stays open for them, one to an agent is closed at once. */
  private lastBy: "agent" | "user" = "agent";
  /** Failed connections before the last action, to tell what was wrong with it. */
  private failures = 0;
  private navigations = 0;
  private downloads = 0;
  private paintedLoader = "";
  private requests = 0;
  private scrolled = false;
  /** Set while an upload waits for the page to ask for a file. */
  private chooser: ((asked: FileAsked) => void) | undefined;
  private alive = true;
  /** The user sees this tab. Another one can come to the front in the middle of a batch. */
  /** Where the last click went, until a key follows it. */
  private clickedFrame: string | undefined;
  private inFront = true;
  private button: Point | undefined;
  private readonly keys = new Map<string, Readonly<Record<string, unknown>>>();
  private readonly stops: (() => void)[] = [];
  private streaming: FrameSink | undefined;
  /** The newest lines for the current document. Forgotten on a new document and when the tab closes. */
  private readonly consoleLog: string[] = [];
  private readonly requestLog: RequestRecord[] = [];
  private readonly currentRequests = new Map<string, RequestRecord>();
  private consoleEnabled: Promise<void> | undefined;

  private constructor(
    private readonly browser: RunningBrowser,
    private readonly targetId: string,
    private readonly sessionId: string,
    private readonly hooks: TabHooks,
  ) {}

  static async attach(browser: RunningBrowser, targetId: string, hooks: TabHooks): Promise<BrowserSession> {
    const { sessionId } = await browser.cdp.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
    const session = new BrowserSession(browser, targetId, sessionId, hooks);
    session.stops.push(
      browser.cdp.onEvent((event) => session.handle(event)),
      browser.cdp.onClose(() => {
        session.alive = false;
      }),
    );
    await session.prepareTarget(sessionId);
    if (browser.own === undefined) {
      await session.page("Emulation.setDeviceMetricsOverride", { ...VIEW, deviceScaleFactor: 1, mobile: false });
      // Nothing may wait for a window that nobody sees.
      await session.page("Page.setInterceptFileChooserDialog", { enabled: true, cancel: true });
    }
    return session;
  }

  private get view(): Size {
    return this.browser.own?.size() ?? VIEW;
  }

  holds(frameId: string): boolean {
    return this.frames.has(frameId);
  }

  /** Whether this state is one of this tab's. */
  knows(stateId: string): boolean {
    return this.states.has(stateId);
  }

  address(): string {
    return this.frames.get(this.targetId)?.url ?? "";
  }

  /** The protocol session of this tab, for recording its picture in a test take. */
  takeSession(): string {
    return this.sessionId;
  }

  setFront(front: boolean): void {
    this.inFront = front;
  }

  async toFront(): Promise<void> {
    await this.page("Page.bringToFront");
  }

  /** Waits until the page has come to rest. */
  rest(signal: AbortSignal): Promise<boolean> {
    return this.settle(signal);
  }

  connected(): boolean {
    return this.alive && this.browser.cdp.open && this.frames.has(this.targetId);
  }

  async observe(request: ObserveRequest): Promise<Observation> {
    if (request.log !== undefined) {
      if (request.log === "console") await this.enableConsole();
      const before = this.navigations;
      const seen = await this.look(undefined, undefined, false);
      // The lines must belong to the website that the permission is asked for.
      if (this.navigations !== before) throw new Error("The page changed meanwhile. Try again.");
      return { ...seen.observation, log: this.logLines(request.log, request.find) };
    }
    const seen = await this.look(request.since, request.find, request.all);
    if (request.picture !== true) return seen.observation;
    if (seen.observation.dialog !== undefined) return { ...seen.observation, events: [...(seen.observation.events ?? []), "No picture while a dialog is open."] };
    if (seen.items.some((item) => item.exposed === true)) {
      return { ...seen.observation, events: [...(seen.observation.events ?? []), "No picture, because a secret field on this page shows its value."] };
    }
    const { data } = await this.ask<{ data: string }>("Page.captureScreenshot", { format: "jpeg", quality: 60 });
    return { ...seen.observation, picture: { data: Buffer.from(data, "base64"), type: "image/jpeg" } };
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
        await record(failedPage(target, readAt, "The connection to the browser is gone.", what));
        continue;
      }
      try {
        if (target === undefined) {
          const main = this.main();
          if (main.url === "" || main.url === "about:blank") {
            await record(failedPage(undefined, readAt, "There is no page to read. Give an address.", what));
            continue;
          }
          if (refusedAddress(main.url, this.browser.thisComputer) !== undefined) {
            await record(failedPage(undefined, readAt, "This page can't be shown to agents. Give an http or https address.", what));
            continue;
          }
          if (this.dialog !== undefined) {
            await record(failedPage(undefined, readAt, "The page asks something and waits. Answer the dialog first.", what));
            continue;
          }
          const scope = siteOf(main.url);
          await batch.onStep({ index, address: main.url, ...(scope === undefined ? {} : { scope }) });
          if (signal.aborted) break;
          const waited = await this.waitForRead(main, signal, what);
          if (signal.aborted) break;
          const frame = this.main();
          const address = waited.ready?.address ?? frame.url;
          readAt = new Date().toISOString();
          const first = await this.extractFromFrame(frame, {
            what,
            ...(find === undefined ? {} : { find }),
            address,
            ...(this.documentStatus === undefined ? {} : { status: this.documentStatus }),
          });
          const finished = await this.readEmptyUntil(frame, first, what, find, waited.usableAt, signal);
          if (finished.failed !== undefined) {
            await record(failedPage(undefined, finished.readAt, finished.failed, what));
            continue;
          }
          await record(pageFromExtraction(finished.extracted, what, finished.readAt));
          continue;
        }
        const refused = refusedAddress(target, this.browser.thisComputer);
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
          await record(failedPage(target, readAt, "The connection to the browser is gone.", what));
          continue;
        }
        if (!this.inFront) {
          await record(failedPage(target, readAt, "Another tab is in front now. Look at the new state.", what));
          continue;
        }
        await this.endDialog(false, "left");
        const before = this.main();
        const failures = this.browser.gate.failures;
        if (scope !== undefined) this.browser.gate.allow(target);
        this.loading = true;
        this.documentStatus = undefined;
        let errorText: string | undefined;
        try {
          ({ errorText } = await this.ask<{ errorText?: string }>("Page.navigate", { url: target }));
        } catch (error) {
          if (error instanceof DialogOpen) {
            await record(failedPage(target, readAt, ANSWER_FIRST, what));
            continue;
          }
          throw error;
        }
        if (errorText !== undefined && errorText !== "" && errorText !== "net::ERR_ABORTED") {
          this.loading = false;
          const lost = this.browser.gate.problemSince(failures);
          await record(failedPage(target, readAt, `The page couldn't be loaded. ${lost ?? errorText}`, what));
          continue;
        }
        const waited = await this.waitForNavigation(before, signal, what);
        if (signal.aborted) break;
        if (!this.connected()) {
          await record(failedPage(target, readAt, "The connection to the browser is gone.", what));
          continue;
        }
        const frame = this.main();
        if (frame.url.startsWith("chrome-error:")) {
          const lost = this.browser.gate.problemSince(failures);
          await record(failedPage(target, readAt, `The page couldn't be loaded.${lost === undefined ? "" : ` ${lost}`}`, what));
          continue;
        }
        if (waited === undefined && frame.loaderId === before.loaderId && frame.url === before.url) {
          await record(failedPage(target, readAt, "The page didn't load in time.", what));
          continue;
        }
        const address = waited?.ready?.address ?? frame.url;
        readAt = new Date().toISOString();
        const first = await this.extractFromFrame(frame, {
          what,
          ...(find === undefined ? {} : { find }),
          address,
          ...(this.documentStatus === undefined ? {} : { status: this.documentStatus }),
        });
        const finished = await this.readEmptyUntil(frame, first, what, find, waited?.usableAt, signal);
        if (finished.failed !== undefined) {
          await record(failedPage(target, finished.readAt, finished.failed, what));
          continue;
        }
        await record(pageFromExtraction(finished.extracted, what, finished.readAt, target));
      } catch (error) {
        if (signal.aborted) break;
        if (error instanceof ReadStepStopped) {
          if (error.page !== undefined) await record(error.page);
          else await record(failedPage(target, readAt, error.message, what));
          stopped = error.message;
          break;
        }
        const message = error instanceof Error ? error.message : String(error);
        await record(failedPage(target, readAt, error instanceof ConnectionLost ? "The connection to the browser is gone." : message, what));
        if (error instanceof ConnectionLost) {
          for (let rest = index + 1; rest < targets.length; rest += 1) {
            const next = targets[rest];
            if (next !== undefined) await record(failedPage(next, new Date().toISOString(), "The connection to the browser is gone.", what));
          }
          break;
        }
      }
    }
    return { pages, ...(stopped === undefined ? {} : { stopped }) };
  }

  private async readyInFrame(frame: FrameInfo, what: ReadWhat): Promise<ReadyState | undefined> {
    try {
      const contextId = await this.world(frame);
      const { result, exceptionDetails } = await this.send<{ result: { value?: unknown }; exceptionDetails?: unknown }>(
        "Runtime.evaluate",
        { expression: readyExpression(what), contextId, returnByValue: true },
        frame.sessionId,
      );
      if (exceptionDetails !== undefined) return undefined;
      const parsed = readyStateSchema.safeParse(result.value);
      return parsed.success ? parsed.data : undefined;
    } catch (error) {
      if (error instanceof DialogOpen) return undefined;
      this.worlds.delete(frame.id);
      return undefined;
    }
  }

  private async waitContentReady(
    frame: FrameInfo,
    signal: AbortSignal,
    what: ReadWhat,
  ): Promise<{ readonly ready: ReadyState | undefined; readonly usableAt: number | undefined }> {
    const start = Date.now();
    const slow = what === "list" || what === "links" || what === "product";
    let last: ReadyState | undefined;
    let interactiveAt: number | undefined;
    let usableAt: number | undefined;
    let lastAmount: number | undefined;
    let stableSince = 0;
    let lastCount: number | undefined;
    let countSince = 0;
    let watching = false;
    while (this.connected() && !signal.aborted && Date.now() - start < LOAD_MS) {
      if (this.dialog !== undefined) return { ready: last, usableAt };
      const main = this.frames.get(this.targetId);
      if (main === undefined) return { ready: undefined, usableAt: undefined };
      if (main.loaderId !== frame.loaderId || main.url !== frame.url) frame = main;
      if (!watching) {
        watching = true;
        try {
          const contextId = await this.world(frame);
          await this.send("Runtime.evaluate", { expression: WATCH, contextId, returnByValue: true }, frame.sessionId);
        } catch {
          // The observer is a speed shortcut only.
        }
      }
      const ready = await this.readyInFrame(frame, what);
      if (ready !== undefined) {
        last = ready;
        if (ready.product) return { ready, usableAt: usableAt ?? Date.now() };
        const now = Date.now();
        if (ready.state === "interactive" || ready.state === "complete") {
          interactiveAt ??= now;
          usableAt ??= now;
          if (ready.amount > 0 && !ready.loadingLike) {
            if (slow) {
              if (lastCount === undefined || ready.count !== lastCount) {
                lastCount = ready.count;
                countSince = now;
              } else if (now - countSince >= 500) {
                return { ready, usableAt };
              }
            } else if (ready.quiet >= 150) {
              return { ready, usableAt };
            } else if (lastAmount === undefined || ready.amount !== lastAmount) {
              lastAmount = ready.amount;
              stableSince = now;
            } else if (now - stableSince >= 150) {
              return { ready, usableAt };
            }
          } else {
            lastAmount = undefined;
            stableSince = 0;
            lastCount = undefined;
          }
          if (now - interactiveAt >= 3_000) return { ready, usableAt };
        }
      }
      await sleep(25);
    }
    return { ready: last, usableAt };
  }

  private async waitForRead(
    frame: FrameInfo,
    signal: AbortSignal,
    what: ReadWhat,
  ): Promise<{ readonly ready: ReadyState | undefined; readonly usableAt: number | undefined }> {
    return this.waitContentReady(frame, signal, what);
  }

  private async waitForNavigation(
    before: FrameInfo,
    signal: AbortSignal,
    what: ReadWhat,
  ): Promise<{ readonly ready: ReadyState | undefined; readonly usableAt: number | undefined } | undefined> {
    const deadline = Date.now() + LOAD_MS;
    while (this.connected() && !signal.aborted && Date.now() < deadline) {
      if (this.dialog !== undefined) return undefined;
      const main = this.frames.get(this.targetId);
      if (main === undefined) return undefined;
      if (main.loaderId !== before.loaderId || main.url !== before.url) {
        if (main.url.startsWith("chrome-error:")) return undefined;
        return this.waitContentReady(main, signal, what);
      }
      await sleep(25);
    }
    return undefined;
  }

  /** Looks again at a ready page with no readable text or list, every 250 ms, for up to 4 s since it was usable. */
  private async readEmptyUntil(
    initialFrame: FrameInfo,
    initial: ReturnType<typeof parseExtracted>,
    what: ReadWhat,
    find: string | undefined,
    usableAt: number | undefined,
    signal: AbortSignal,
  ): Promise<{ readonly extracted: ReturnType<typeof parseExtracted>; readonly readAt: string; readonly failed?: string }> {
    let frame = initialFrame;
    let extracted = initial;
    let readAt = new Date().toISOString();
    const deadline = (usableAt ?? Date.now()) + 4_000;
    while (readNeedsRetry(extracted, what) && Date.now() < deadline && this.connected() && !signal.aborted) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await sleep(Math.min(250, remaining));
      if (!this.connected() || signal.aborted) break;
      const main = this.main();
      if (main.url.startsWith("chrome-error:")) {
        return { extracted, readAt, failed: "The page couldn't be loaded." };
      }
      if (main.loaderId !== frame.loaderId || main.url !== frame.url) frame = main;
      if (!this.inFront) break;
      try {
        const ready = await this.readyInFrame(frame, what);
        if (ready === undefined) continue;
        const address = ready.address !== "" ? ready.address : frame.url;
        const next = await this.extractFromFrame(frame, {
          what,
          ...(find === undefined ? {} : { find }),
          address,
          ...(this.documentStatus === undefined ? {} : { status: this.documentStatus }),
        });
        const after = this.main();
        if (after.loaderId !== frame.loaderId || after.url !== frame.url) {
          frame = after;
          continue;
        }
        extracted = next;
        readAt = new Date().toISOString();
      } catch (error) {
        if (error instanceof ConnectionLost) throw error;
        if (error instanceof DialogOpen) return { extracted, readAt, failed: ANSWER_FIRST };
        const after = this.main();
        if (after.loaderId !== frame.loaderId || after.url !== frame.url) frame = after;
      }
    }
    return { extracted, readAt };
  }

  private async extractFromFrame(frame: FrameInfo, options: ExtractOptions): Promise<ReturnType<typeof parseExtracted>> {
    let contextId: number;
    try {
      contextId = await this.world(frame);
    } catch (error) {
      if (error instanceof DialogOpen) throw new Error(ANSWER_FIRST);
      throw error;
    }
    const { result, exceptionDetails } = await this.send<{ result: { value?: unknown }; exceptionDetails?: unknown }>(
      "Runtime.evaluate",
      { expression: extractionExpression(options), contextId, returnByValue: true },
      frame.sessionId,
    );
    if (exceptionDetails !== undefined) throw new Error("The page couldn't be read.");
    try {
      return parseExtracted(result.value);
    } catch {
      throw new Error("The page couldn't be read.");
    }
  }

  async act(batch: ActionBatch, signal: AbortSignal): Promise<ActResult> {
    let state = this.states.get(batch.stateId);
    if (state === undefined) return { steps: [{ outcome: "refused", message: "This browser doesn't know that state." }] };
    const steps: StepResult[] = [];
    let stopped: string | undefined;
    let lastSend: { readonly index: number; readonly mark: SendMark } | undefined;
    const sent = (index: number, mark: SendMark): void => {
      const result = steps[index];
      if (result === undefined || result.outcome !== "done") return;
      const main = this.frames.get(this.targetId);
      const navigated = this.navigations > mark.navigations || (main !== undefined && main.loaderId !== mark.loaderId);
      const requested = this.requests > mark.requests;
      if (!navigated && !requested) return;
      const evidence: FormSentEvidence = navigated && requested ? "both" : navigated ? "navigation" : "request";
      const marked: StepResult = { ...result, formSent: evidence };
      steps[index] = marked;
      batch.onResult?.(index, marked);
    };
    for (const [index, action] of batch.actions.entries()) {
      const before = this.main();
      this.scrolled = false;
      const found = await this.named(state, action, signal);
      if ("outcome" in found) {
        steps.push(found);
        break;
      }
      state = found.state;
      // Right before the step: pages also change their address while an element is waited for.
      const from = this.main();
      const { downloads } = this;
      const mark: SendMark = { navigations: this.navigations, requests: this.requests, loaderId: from.loaderId };
      const { result, form } = await this.one(state, found.action, index, batch.onStep, signal);
      steps.push(this.scrolled ? { ...result, scrolled: true } : result);
      if (result.outcome !== "done") break;
      const left = action.expect === "navigation" ? await this.leaves(from, mark.navigations, downloads, signal) : "same";
      const next = batch.actions[index + 1];
      if (next === undefined || signal.aborted) {
        if (form) lastSend = { index, mark };
        break;
      }
      const byName = "element" in next && typeof next.element === "string";
      // On the next page the element itself is waited for.
      if (!byName || left !== "document") await this.settle(signal, byName ? BY_NAME_MS : SETTLE_MS);
      // The tab closed itself, as a sign-in window does.
      if (!this.connected()) return { steps };
      if (form) sent(index, mark);
      stopped = this.dialog === undefined ? (this.moved(before, action, byName) ?? (byName && left === "no" ? STAYED : undefined)) : "The page asks something and waits, so the rest was not done. Answer the dialog first.";
      if (stopped === undefined && !this.inFront) stopped = "Another tab came to the front, so the rest was not done.";
      if (stopped !== undefined) break;
    }
    if (!this.connected() || signal.aborted || steps.at(-1)?.outcome === "unknown") return { steps };
    const settled = await this.settle(signal);
    if (lastSend !== undefined) sent(lastSend.index, lastSend.mark);
    const looked = await this.look(batch.stateId).catch((error: unknown) => {
      if (error instanceof NotShown) return error;
      if (!this.connected()) return undefined;
      throw error;
    });
    if (looked === undefined) return { steps };
    if (looked instanceof NotShown) return { steps, stopped: looked.message };
    const { observation } = looked;
    return { steps, observation: observation.dialog === undefined ? { ...observation, settled } : observation, ...(stopped === undefined ? {} : { stopped }) };
  }

  stream(kind: StreamKind, sink: FrameSink): StopStream {
    if (kind !== "picture") return () => undefined;
    this.streaming = sink;
    void this.page("Page.startScreencast", { format: "jpeg", quality: 70, maxWidth: VIEW.width, maxHeight: VIEW.height }).catch(() => undefined);
    return () => {
      if (this.streaming !== sink) return;
      this.streaming = undefined;
      if (this.connected()) void this.page("Page.stopScreencast").catch(() => undefined);
    };
  }

  async releaseAll(): Promise<void> {
    const { button } = this;
    this.button = undefined;
    const keys = [...this.keys.values()];
    this.keys.clear();
    // Outside the page, so letting go doesn't finish the click.
    if (button !== undefined) await this.mouse("mouseReleased", { x: -1, y: -1 }, { button: "left", clickCount: 1 });
    for (const key of keys) await this.ask("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
  }

  onDialog(listener: (event: DialogEvent) => void): void {
    this.dialogListeners.add(listener);
  }

  cancelDialog(by: "paused" | "left"): Promise<void> {
    return this.endDialog(false, by);
  }

  /** The user's own mouse and keyboard. No agent acts meanwhile, the core sees to that. */
  async input(input: BrowserInput): Promise<void> {
    this.lastBy = "user";
    try {
      await this.use(input);
    } catch (error) {
      if (!(error instanceof DialogOpen)) throw error;
    }
  }

  /** The frame and point inside its viewport where a page point lands, also inside a frame of another site. */
  private async frameAt(point: Point): Promise<{ readonly frame: FrameInfo; readonly point: Point }> {
    let frame = this.main();
    let local = point;
    for (let depth = 0; depth < 10; depth += 1) {
      let next: FrameInfo | undefined;
      for (const child of this.frames.values()) {
        if (child.parentId !== frame.id) continue;
        try {
          const { backendNodeId } = await this.send<{ backendNodeId: number }>("DOM.getFrameOwner", { frameId: child.id }, frame.sessionId);
          const { model } = await this.send<{ model: { content: readonly number[] } }>("DOM.getBoxModel", { backendNodeId }, frame.sessionId);
          const xs: number[] = [];
          const ys: number[] = [];
          for (let index = 0; index + 1 < model.content.length; index += 2) {
            const x = model.content[index];
            const y = model.content[index + 1];
            if (x !== undefined && y !== undefined) {
              xs.push(x);
              ys.push(y);
            }
          }
          if (xs.length === 0 || ys.length === 0) continue;
          const left = Math.min(...xs);
          const top = Math.min(...ys);
          const right = Math.max(...xs);
          const bottom = Math.max(...ys);
          if (local.x < left || local.x >= right || local.y < top || local.y >= bottom) continue;
          if ((await this.hit(frame, local)) !== backendNodeId) continue;
          next = child;
          local = { x: local.x - left, y: local.y - top };
          break;
        } catch {
          continue;
        }
      }
      if (next === undefined) break;
      frame = next;
    }
    return { frame, point: local };
  }

  /** What is under a point of the page right now, for the macro recorder. Goes up to the control that can be pressed. */
  async describeAt(at: Point): Promise<BrowserElementInfo | undefined> {
    try {
      if (this.dialog !== undefined || this.preparing > 0) return undefined;
      const { frame, point } = await this.frameAt(at);
      const hit = await this.hit(frame, point);
      const { object } = await this.send<{ object: { objectId: string } }>("DOM.resolveNode", { backendNodeId: hit }, frame.sessionId);
      const { result } = await this.send<{ result: { objectId?: string; subtype?: string } }>(
        "Runtime.callFunctionOn",
        { functionDeclaration: PRESSABLE_ANCESTOR, objectId: object.objectId, returnByValue: false },
        frame.sessionId,
      );
      if (result.objectId === undefined || result.subtype === "null") return undefined;
      const { node: described } = await this.send<{ node: { backendNodeId?: number } }>("DOM.describeNode", { objectId: result.objectId }, frame.sessionId);
      const backendNodeId = described.backendNodeId;
      if (backendNodeId === undefined) return undefined;
      const { nodes } = await this.send<{ nodes: readonly AxNode[] }>(
        "Accessibility.getPartialAXTree",
        { backendNodeId, fetchRelatives: false },
        frame.sessionId,
      );
      const node = nodes.find((other) => other.backendDOMNodeId === backendNodeId) ?? nodes[0];
      if (node === undefined) return undefined;
      const { role, name } = describeAx(node);
      if (role === "" && name === "") return undefined;
      const key = `${frame.id} ${frame.loaderId} ${backendNodeId}`;
      const secret = FIELDS.has(role) && (await this.secret(frame, key, backendNodeId, name)) !== undefined;
      return { role, name, ...(secret ? { secret: true as const } : {}) };
    } catch {
      return undefined;
    }
  }

  /** The field or control with the focus right now, for the macro recorder. */
  async describeFocused(): Promise<BrowserElementInfo | undefined> {
    try {
      const { frame, on } = await this.focused();
      if (on === undefined) return undefined;
      const { role, name } = on.element;
      if (role === "" && name === "") return undefined;
      const key = `${frame.id} ${frame.loaderId} ${on.node}`;
      const secret = FIELDS.has(role) && (await this.secret(frame, key, on.node, name)) !== undefined;
      return { role, name, ...(secret ? { secret: true as const } : {}) };
    } catch {
      return undefined;
    }
  }

  /** What the user selected, for their own Ctrl+C. */
  async selected(): Promise<string> {
    const texts = await Promise.all(
      [...this.frames.values()].map(async (frame) => {
        const { result } = await this.send<{ result: { value?: unknown } }>(
          "Runtime.evaluate",
          { expression: SELECTED, contextId: await this.world(frame), returnByValue: true },
          frame.sessionId,
        );
        return typeof result.value === "string" ? result.value : "";
      }).map((text) => text.catch(() => "")),
    );
    return texts.find((text) => text !== "") ?? "";
  }

  async close(): Promise<void> {
    this.streaming = undefined;
    clearTimeout(this.dialog?.timer);
    for (const stop of this.stops) stop();
    if (this.connected()) {
      this.alive = false;
      await this.browser.cdp.send("Target.detachFromTarget", { sessionId: this.sessionId }).catch(() => undefined);
    }
    this.alive = false;
    this.states.clear();
    this.consoleLog.length = 0;
    this.requestLog.length = 0;
    this.currentRequests.clear();
    await this.hooks.atClose();
  }

  /** Something the agent should hear about with the next look. */
  note(event: string): void {
    this.eventCount += 1;
    this.events.push(event);
    if (this.events.length > KEPT_EVENTS) this.events.shift();
  }

  /** What happened since this state was made. The agent hears it now, so the state counts it as told. */
  newsAfter(stateId: string): readonly string[] {
    const state = this.states.get(stateId);
    const news = state === undefined ? 0 : Math.min(this.eventCount - state.events, this.events.length);
    if (state === undefined || news <= 0) return [];
    this.states.set(stateId, { ...state, events: this.eventCount });
    return this.events.slice(-news);
  }

  // ---- Console and network log ----

  private enableConsole(): Promise<void> {
    if (this.consoleEnabled === undefined) {
      this.consoleEnabled = (async () => {
        await this.page("Runtime.enable");
        await this.page("Log.enable");
      })().catch((error: unknown) => {
        this.consoleEnabled = undefined;
        throw error;
      });
    }
    return this.consoleEnabled;
  }

  private logLines(what: "console" | "requests", find: string | undefined): readonly string[] {
    const lines = what === "console" ? this.consoleLog : this.requestLog.map((entry) => requestLine(entry));
    if (find === undefined) return [...lines];
    const wanted = find.toLowerCase();
    return lines.filter((line) => line.toLowerCase().includes(wanted));
  }

  private recordConsole(line: string): void {
    this.consoleLog.push(line);
    if (this.consoleLog.length > MAX_LOG_LINES) this.consoleLog.shift();
  }

  private appendRequest(entry: RequestRecord): void {
    this.requestLog.push(entry);
    if (this.requestLog.length <= MAX_LOG_LINES) return;
    const dropped = this.requestLog.shift();
    if (dropped !== undefined && this.currentRequests.get(dropped.requestId) === dropped) this.currentRequests.delete(dropped.requestId);
  }

  /** A new main-frame document: only its own request may stay, everything said before is gone. */
  private forgetBeforeDocument(loaderId: string): void {
    this.consoleLog.length = 0;
    const kept = this.requestLog.filter((entry) => loaderId !== "" && entry.loaderId === loaderId);
    this.requestLog.length = 0;
    this.requestLog.push(...kept);
    this.currentRequests.clear();
    for (const entry of kept) if (!entry.finished) this.currentRequests.set(entry.requestId, entry);
  }

  private requestStarted(params: Readonly<Record<string, unknown>>, type: string): void {
    const requestId = typeof params["requestId"] === "string" ? params["requestId"] : undefined;
    if (requestId === undefined) return;
    const request =
      typeof params["request"] === "object" && params["request"] !== null ? (params["request"] as Record<string, unknown>) : undefined;
    const rawUrl = typeof request?.["url"] === "string" ? request["url"] : "";
    const rawMethod = typeof request?.["method"] === "string" ? request["method"] : "GET";
    const loaderId = typeof params["loaderId"] === "string" ? params["loaderId"] : "";
    const start = typeof params["timestamp"] === "number" ? params["timestamp"] : 0;
    const redirect =
      typeof params["redirectResponse"] === "object" && params["redirectResponse"] !== null
        ? (params["redirectResponse"] as Record<string, unknown>)
        : undefined;
    const existing = this.currentRequests.get(requestId);
    if (existing !== undefined) {
      if (redirect !== undefined && typeof redirect["status"] === "number") existing.status = redirect["status"];
      if (existing.start > 0 && start >= existing.start) existing.durationMs = (start - existing.start) * 1000;
      existing.finished = true;
    }
    const entry: RequestRecord = {
      requestId,
      method: rawMethod.toUpperCase(),
      address: loggedAddress(rawUrl),
      type,
      loaderId,
      start,
      status: undefined,
      failure: undefined,
      durationMs: undefined,
      finished: false,
    };
    this.currentRequests.set(requestId, entry);
    this.appendRequest(entry);
  }

  private requestAnswered(params: Readonly<Record<string, unknown>>): void {
    const requestId = typeof params["requestId"] === "string" ? params["requestId"] : undefined;
    const entry = requestId === undefined ? undefined : this.currentRequests.get(requestId);
    if (entry === undefined) return;
    if (typeof params["type"] === "string" && params["type"] !== "") entry.type = params["type"];
    const response =
      typeof params["response"] === "object" && params["response"] !== null
        ? (params["response"] as Record<string, unknown>)
        : undefined;
    if (response === undefined) return;
    if (typeof response["status"] === "number") entry.status = response["status"];
    if (typeof response["url"] === "string" && response["url"] !== "") entry.address = loggedAddress(response["url"]);
  }

  private requestEnded(params: Readonly<Record<string, unknown>>, failed: boolean): void {
    const requestId = typeof params["requestId"] === "string" ? params["requestId"] : undefined;
    const entry = requestId === undefined ? undefined : this.currentRequests.get(requestId);
    if (entry === undefined || requestId === undefined) return;
    const end = typeof params["timestamp"] === "number" ? params["timestamp"] : entry.start;
    if (entry.start > 0 && end >= entry.start) entry.durationMs = (end - entry.start) * 1000;
    entry.finished = true;
    if (failed) {
      const errorText = typeof params["errorText"] === "string" && params["errorText"] !== "" ? params["errorText"] : "failed";
      entry.failure = errorText;
      entry.status = undefined;
    }
    this.currentRequests.delete(requestId);
  }

  // ---- The page and its frames ----

  private page<T = unknown>(method: string, params: Readonly<Record<string, unknown>> = {}): Promise<T> {
    return this.browser.cdp.send<T>(method, params, this.sessionId);
  }

  /** For what the page itself has to answer. Rejects with DialogOpen as soon as it can't. */
  private send<T = unknown>(method: string, params: Readonly<Record<string, unknown>>, sessionId: string): Promise<T> {
    if (this.dialog !== undefined) return Promise.reject(new DialogOpen());
    return new Promise<T>((resolve, reject) => {
      const interrupt = (): void => reject(new DialogOpen());
      this.interrupts.add(interrupt);
      this.browser.cdp
        .send<T>(method, params, sessionId)
        .then(resolve, reject)
        .finally(() => this.interrupts.delete(interrupt));
    });
  }

  private ask<T = unknown>(method: string, params: Readonly<Record<string, unknown>> = {}): Promise<T> {
    return this.send<T>(method, params, this.sessionId);
  }

  private main(): FrameInfo {
    const main = this.frames.get(this.targetId);
    if (main === undefined) throw new ConnectionLost("The page is gone.");
    return main;
  }

  private async prepareTarget(sessionId: string): Promise<void> {
    const { cdp } = this.browser;
    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Network.enable", NETWORK_LIMITS, sessionId);
    await cdp.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId);
    const { frameTree } = await cdp.send<{ frameTree: CdpFrameTree }>("Page.getFrameTree", {}, sessionId);
    const add = ({ frame, childFrames }: CdpFrameTree): void => {
      this.addFrame(frame, sessionId);
      for (const child of childFrames ?? []) add(child);
    };
    add(frameTree);
  }

  private dropInside(id: string): void {
    for (const frame of this.frames.values()) {
      if (frame.parentId !== id) continue;
      this.frames.delete(frame.id);
      this.dropInside(frame.id);
    }
  }

  private addFrame(frame: CdpFrame, sessionId: string): void {
    // A frame from another site doesn't know its parent. The page around it does.
    const parentId = frame.parentId ?? this.frames.get(frame.id)?.parentId;
    this.frames.set(frame.id, { id: frame.id, parentId, sessionId, loaderId: frame.loaderId, url: frame.url });
  }

  private handle({ method, params, sessionId }: CdpEvent): void {
    if (method === "Target.detachedFromTarget") {
      if (params["sessionId"] === this.sessionId) this.alive = false;
      for (const [id, frame] of this.frames) if (frame.sessionId === params["sessionId"]) this.frames.delete(id);
      return;
    }
    if (method === "Browser.downloadWillBegin") {
      // The page stays as it is.
      if (this.holds(params["frameId"] as string)) {
        this.loading = false;
        this.downloads += 1;
      }
      return;
    }
    if (sessionId === undefined || !this.ownSession(sessionId)) return;
    const main = params["frameId"] === this.targetId;
    switch (method) {
      case "Target.attachedToTarget": {
        const info = params["targetInfo"] as { readonly type: string };
        if (info.type !== "iframe") return;
        this.preparing += 1;
        void this.prepareTarget(params["sessionId"] as string)
          .catch(() => undefined)
          .finally(() => {
            this.preparing -= 1;
          });
        return;
      }
      case "Page.frameAttached": {
        const id = params["frameId"] as string;
        this.frames.set(id, { id, parentId: params["parentFrameId"] as string, sessionId, loaderId: "", url: "" });
        return;
      }
      case "Page.frameNavigated": {
        const frame = params["frame"] as CdpFrame;
        if (frame.id === this.targetId) {
          this.navigations += 1;
          // The end of the page before may have been reported meanwhile. A page from the back button is complete already.
          if (params["type"] !== "BackForwardCacheRestore") this.loading = true;
          this.forgetBeforeDocument(frame.loaderId);
        }
        // The frames of the document before are gone, and Chrome doesn't say so for each.
        this.dropInside(frame.id);
        this.addFrame(frame, sessionId);
        return;
      }
      case "Page.navigatedWithinDocument": {
        const frame = this.frames.get(params["frameId"] as string);
        if (frame !== undefined) this.frames.set(frame.id, { ...frame, url: params["url"] as string });
        return;
      }
      case "Page.frameDetached":
        // "swap" means it moved to a process of its own and comes back from there.
        if (params["reason"] !== "swap") this.frames.delete(params["frameId"] as string);
        return;
      case "Network.requestWillBeSent": {
        const type = typeof params["type"] === "string" ? params["type"] : "";
        if (type === "Ping" || type === "CSPViolationReport") return;
        const request = params["request"] as { readonly method?: unknown } | undefined;
        const requestMethod = typeof request?.method === "string" ? request.method.toUpperCase() : "";
        if (requestMethod !== "" && requestMethod !== "GET" && requestMethod !== "HEAD" && requestMethod !== "OPTIONS") this.requests += 1;
        if (sessionId === this.sessionId) this.requestStarted(params, type);
        return;
      }
      case "Network.responseReceived":
        if (sessionId === this.sessionId) {
          this.requestAnswered(params);
          if (params["type"] === "Document" && params["frameId"] === this.targetId) {
            const response = typeof params["response"] === "object" && params["response"] !== null ? params["response"] as Record<string, unknown> : undefined;
            if (typeof response?.["status"] === "number") this.documentStatus = response["status"];
          }
        }
        return;
      case "Network.loadingFinished":
        if (sessionId === this.sessionId) this.requestEnded(params, false);
        return;
      case "Network.loadingFailed":
        if (sessionId === this.sessionId) this.requestEnded(params, true);
        return;
      case "Runtime.consoleAPICalled":
        if (sessionId === this.sessionId) this.recordConsole(consoleCallLine(params));
        return;
      case "Runtime.exceptionThrown":
        if (sessionId === this.sessionId) this.recordConsole(exceptionLine(params["exceptionDetails"]));
        return;
      case "Log.entryAdded":
        if (sessionId === this.sessionId) this.recordConsole(logEntryLine(params["entry"]));
        return;
      case "Page.frameStartedLoading":
        if (main) {
          this.loading = true;
          this.documentStatus = undefined;
        }
        return;
      case "Page.frameRequestedNavigation":
        if (main) {
          this.loading = true;
          this.navigations += 1;
          this.documentStatus = undefined;
        }
        return;
      case "Page.frameStoppedLoading":
        if (main) this.loading = false;
        return;
      case "Page.domContentEventFired":
        if (sessionId === this.sessionId) this.loading = false;
        return;
      case "Page.javascriptDialogOpening":
        this.dialogOpened(params, sessionId);
        return;
      case "Page.javascriptDialogClosed":
        this.dialogOver(params["result"] === true, "itself");
        return;
      case "Page.windowOpen":
        this.hooks.onWindow?.();
        return;
      case "Page.fileChooserOpened":
        if (this.chooser === undefined) this.note("The page asked for a file. Use upload on the element that asks, with the files.");
        else this.chooser({ sessionId, node: params["backendNodeId"] as number | undefined, several: params["mode"] === "selectMultiple" });
        return;
      case "Inspector.targetCrashed":
        this.alive = false;
        this.browser.kill();
        return;
      case "Page.screencastFrame": {
        void this.page("Page.screencastFrameAck", { sessionId: params["sessionId"] }).catch(() => undefined);
        this.streaming?.({ data: Buffer.from(params["data"] as string, "base64"), type: "image/jpeg" });
      }
    }
  }

  private dialogOpened(params: CdpEvent["params"], sessionId: string): void {
    const kind = params["type"] as PageDialog["kind"];
    const suggested = params["defaultPrompt"];
    this.lastDialog += 1;
    const dialog: PageDialog = {
      id: `d${this.lastDialog}`,
      kind,
      message: String(params["message"] ?? "").slice(0, MAX_MESSAGE),
      ...(kind === "prompt" && typeof suggested === "string" && suggested !== "" ? { suggested: suggested.slice(0, MAX_MESSAGE) } : {}),
    };
    this.dialog = { ...dialog, sessionId, timer: setTimeout(() => {
      // In their own browser the user sees the question of a page they use, and it waits for them.
      if (this.browser.own === undefined || this.lastBy === "agent") void this.endDialog(false, "timeout").catch(() => undefined);
    }, DIALOG_MS) };
    this.tell({ phase: "opened", dialog });
    if (siteOf(params["url"] as string) !== siteOf(this.main().url)) {
      this.note(`A frame from another site asked something: ${quote(dialog.message)}. It was answered with Cancel.`);
      void this.endDialog(false, "itself").catch(() => undefined);
      return;
    }
    if (!this.inFront) {
      this.note(`This tab asked something in the background: ${quote(dialog.message)}. It was answered with Cancel.`);
      void this.endDialog(false, "itself").catch(() => undefined);
      return;
    }
    if (kind === "alert" && this.lastBy === "agent") {
      this.note(`The page showed a message: ${quote(dialog.message)}. It was closed.`);
      void this.endDialog(true, "itself").catch(() => undefined);
      return;
    }
    for (const interrupt of this.interrupts) interrupt();
  }

  private tell(event: DialogEvent): void {
    for (const listener of this.dialogListeners) listener(event);
  }

  /** Forgets the open dialog and tells how it ended. */
  private dialogOver(accepted: boolean, by: DialogEnd): OpenDialog | undefined {
    const { dialog } = this;
    if (dialog === undefined) return undefined;
    this.dialog = undefined;
    clearTimeout(dialog.timer);
    // The page stays, so nothing loads any more.
    if (dialog.kind === "beforeunload" && !accepted) this.loading = false;
    if (by === "timeout" || by === "paused" || by === "left") this.note(`The dialog ${quote(dialog.message)} was answered with Cancel, because ${WHY_CANCELLED[by]}.`);
    this.tell({ phase: "closed", dialog: publicPart(dialog), accepted, by });
    return dialog;
  }

  private async endDialog(accept: boolean, by: DialogEnd, text?: string): Promise<void> {
    const dialog = this.dialogOver(accept, by);
    if (dialog === undefined) return;
    await this.browser.cdp.send("Page.handleJavaScriptDialog", { accept, ...(text === undefined ? {} : { promptText: text }) }, dialog.sessionId);
    // The key or button that opened it is still down, because the page couldn't take the rest.
    void this.releaseAll().catch(() => undefined);
  }

  private ownSession(sessionId: string): boolean {
    return sessionId === this.sessionId || [...this.frames.values()].some((frame) => frame.sessionId === sessionId);
  }

  /** The world where Ghosthands runs its few own lines in a frame. */
  private async world(frame: FrameInfo): Promise<number> {
    const known = this.worlds.get(frame.id);
    if (known?.loaderId === frame.loaderId) return known.contextId;
    const { executionContextId } = await this.send<{ executionContextId: number }>(
      "Page.createIsolatedWorld",
      { frameId: frame.id, worldName: WORLD },
      frame.sessionId,
    );
    this.worlds.set(frame.id, { loaderId: frame.loaderId, contextId: executionContextId });
    return executionContextId;
  }

  /** How many changes there were in all frames, and whether a frame is still on its way. Changes with every navigation too. */
  private async changes(): Promise<{ readonly count: string; readonly busy: boolean }> {
    let busy = this.preparing > 0;
    const counts = [...this.frames.values()].map(async (frame) => {
      try {
        const contextId = await this.world(frame);
        const { result } = await this.send<{ result: { value?: unknown } }>(
          "Runtime.evaluate",
          { expression: WATCH, contextId, returnByValue: true },
          frame.sessionId,
        );
        if (String(result.value).endsWith("loading")) busy = true;
        return `${frame.loaderId}:${String(result.value)}`;
      } catch {
        this.worlds.delete(frame.id);
        busy = true;
        return `${frame.id}?`;
      }
    });
    const count = (await Promise.all(counts)).join(",");
    return { count, busy };
  }

  /** Waits until nothing loads and nothing relevant changes. False when the time ran out first. */
  private async settle(signal: AbortSignal, most = SETTLE_MS): Promise<boolean> {
    const start = Date.now();
    let ready: number | undefined;
    let last = "";
    let quietSince = start;
    while (this.connected() && !signal.aborted) {
      if (this.dialog !== undefined) return true;
      const { count, busy } = await this.changes();
      const time = Date.now();
      if (this.loading || busy || count !== last) {
        last = count;
        quietSince = time;
      } else if (time - quietSince >= QUIET_MS) return true;
      if (this.loading) ready = undefined;
      else ready ??= time;
      if (time - (ready ?? start) > (ready === undefined ? LOAD_MS : most)) return false;
      await sleep(30);
    }
    return false;
  }

  /**
   * Waits until another page is really there. "no" when it doesn't come, and "same" for a new address in the same
   * document or a download. The end of loading says nothing: a click ends the loading of the page it was on.
   */
  private async leaves(before: FrameInfo, navigations: number, downloads: number, signal: AbortSignal): Promise<"document" | "same" | "no"> {
    const end = Date.now() + LEAVE_MS;
    let moved: number | undefined;
    while (this.connected() && !signal.aborted && this.dialog === undefined && this.inFront) {
      const now = this.frames.get(this.targetId);
      if (now === undefined || now.loaderId !== before.loaderId) return "document";
      if (this.downloads > downloads) return "same";
      const asked = this.navigations > navigations;
      if (now.url !== before.url && !(asked && this.loading)) {
        moved ??= Date.now();
        if (Date.now() - moved >= ADDRESS_MS) return "same";
      }
      if (Date.now() > end + (asked ? LOAD_MS : 0)) return moved === undefined ? "no" : "same";
      await sleep(20);
    }
    return "same";
  }

  /** Turns a name into the element that has it right now. Everything after this checks it like any other. */
  private async named(state: State, action: Action, signal: AbortSignal): Promise<{ readonly state: State; readonly action: Action } | StepResult> {
    if ((action.do !== "click" && action.do !== "fill" && action.do !== "select") || typeof action.element !== "string") return { state, action };
    const name = action.element;
    const early = new Early(action.expect === "navigation");
    let end = Date.now() + NAMED_MS;
    const last = Date.now() + LOAD_MS;
    while (!signal.aborted && this.connected()) {
      if (this.loading) end = Math.min(Date.now() + NAMED_MS, last);
      if (this.dialog !== undefined) return { outcome: "stale", message: ANSWER_FIRST };
      const main = this.main();
      const items = refusedAddress(main.url, this.browser.thisComputer) === undefined ? await this.items().catch(() => undefined) : undefined;
      const picked = items === undefined || this.main().loaderId !== main.loaderId ? undefined : pickNamed(items, action.do, name);
      // A page that is still coming may bring another one with that name, and its own scripts aren't there yet.
      const onNewPage = main.loaderId !== state.loaderId;
      if (items !== undefined && picked !== undefined && (!this.loading || (onNewPage && "item" in picked && early.ready(picked)))) {
        if ("item" in picked) {
          await this.painted(main, signal);
          const { item } = picked;
          const seen = new Map([...(state.loaderId === main.loaderId ? state.seen : []), [item.ref, item] as const]);
          return { state: this.remember({ loaderId: main.loaderId, seen, lines: new Map(items.map((one) => [one.ref, lineOf(one)])), all: items }), action: { ...action, element: item.ref } };
        }
        return { outcome: "failed", message: severalText(name, picked.several) };
      }
      if (Date.now() > end) return { outcome: "failed", message: missingText(name) };
      await sleep(40);
    }
    return signal.aborted ? { outcome: "held" } : { outcome: "failed", message: "The connection to the browser is gone. Nothing was sent. Look again." };
  }

  /**
   * Waits until a new page is on the screen. Before that Chrome drops every click without a word, and nothing on the
   * page can be hit. A page that draws nothing takes clicks after half a second.
   */
  private async painted(frame: FrameInfo, signal: AbortSignal): Promise<void> {
    if (this.paintedLoader === frame.loaderId) return;
    const end = Date.now() + PAINT_MS;
    while (Date.now() < end && !signal.aborted && this.connected() && this.dialog === undefined) {
      const { result } = await this.page<{ result: { value?: unknown } }>("Runtime.evaluate", { expression: PAINTED, contextId: await this.world(frame), returnByValue: true }).catch(() => ({ result: { value: undefined } }));
      if (result.value === true) break;
      if (this.main().loaderId !== frame.loaderId) return;
      await sleep(20);
    }
    this.paintedLoader = frame.loaderId;
  }

  /** Why the rest of a batch must not run after the page moved, or undefined. A name can be looked up on any page of the same site. */
  private moved(before: FrameInfo, action: Action, byName: boolean): string | undefined {
    const now = this.main();
    const site = siteOf(now.url);
    const asked = action.do === "goto" ? siteOf(action.address) : siteOf(before.url);
    if (site !== siteOf(before.url) && site !== asked) return `The page moved to another site, ${site ?? "an empty page"}, so the rest was not done.`;
    const expected = byName || action.expect === "navigation" || action.do === "goto" || action.do === "back";
    if (now.loaderId !== before.loaderId && !expected) return "The page changed, so the rest was not done.";
    return undefined;
  }

  // ---- Looking ----

  private async items(): Promise<Item[]> {
    const read = async (frame: FrameInfo): Promise<Item[]> => {
      const { nodes } = await this.send<{ nodes: readonly AxNode[] }>("Accessibility.getFullAXTree", { frameId: frame.id }, frame.sessionId);
      const parts = flatten(nodes).map(async (found): Promise<readonly Item[]> => {
        if (found.frame === true) {
          const child = await this.frameIn(frame, found.node);
          return child === undefined ? [] : read(child).catch(() => []);
        }
        const key = `${frame.id} ${frame.loaderId} ${found.node}`;
        let ref = this.refs.get(key);
        if (ref === undefined) {
          this.lastRef += 1;
          ref = this.lastRef;
          this.refs.set(key, ref);
        }
        const secret = FIELDS.has(found.role) ? await this.secret(frame, key, found.node, found.name) : undefined;
        const { value, length, address: foundAddress, ...rest } = found;
        const address = foundAddress !== undefined
          ? resolveAddress(foundAddress, frame.url)
          : found.role === "link" ? await this.linkAddress(frame, found.node) : undefined;
        return [
          {
            ...rest,
            ...(address === undefined ? {} : { address }),
            ref,
            frameId: frame.id,
            loaderId: frame.loaderId,
            ...(secret === undefined
              ? value === undefined ? {} : { value, ...(length === undefined ? {} : { length }) }
              : { secret: true, ...(value !== undefined && secret === "readable" ? { exposed: true } : {}) }),
          },
        ];
      });
      return (await Promise.all(parts)).flat();
    };
    return read(this.main());
  }

  /** Links whose address the accessibility tree didn't carry: read the href and make it absolute. */
  private async linkAddress(frame: FrameInfo, node: number): Promise<string | undefined> {
    const { node: described } = await this.send<{ node: { attributes?: readonly string[] } }>(
      "DOM.describeNode",
      { backendNodeId: node },
      frame.sessionId,
    );
    const attributes = described.attributes ?? [];
    const at = attributes.findIndex((name, index) => index % 2 === 0 && name === "href");
    const href = at < 0 ? "" : (attributes[at + 1] ?? "");
    return href === "" ? undefined : resolveAddress(href, frame.url);
  }

  private async secret(frame: FrameInfo, key: string, node: number, name: string): Promise<"hidden" | "readable" | undefined> {
    const { node: described } = await this.send<{ node: { attributes?: readonly string[] } }>(
      "DOM.describeNode",
      { backendNodeId: node },
      frame.sessionId,
    );
    const attributes = attributesOf(described.attributes ?? []);
    if (isSecretField(attributes, name)) this.secrets.add(key);
    if (!this.secrets.has(key)) return undefined;
    return attributes["type"]?.toLowerCase() === "password" ? "hidden" : "readable";
  }

  private async frameIn(parent: FrameInfo, node: number): Promise<FrameInfo | undefined> {
    const { node: described } = await this.send<{ node: { frameId?: string } }>("DOM.describeNode", { backendNodeId: node }, parent.sessionId);
    return described.frameId === undefined ? undefined : this.frames.get(described.frameId);
  }

  private async look(since?: string, find?: string, whole?: Whole): Promise<{ readonly observation: Observation; readonly items: readonly Item[] }> {
    for (;;) {
      if (this.dialog !== undefined) return { observation: await this.waiting(this.dialog, since), items: [] };
      try {
        return await this.readPageState(since, find, whole);
      } catch (error) {
        if (!(error instanceof DialogOpen)) throw error;
      }
    }
  }

  /** While a dialog is open the page can't be read. What the agent knew of it still counts. */
  private async waiting(dialog: OpenDialog, since: string | undefined): Promise<Observation> {
    const main = this.main();
    this.checkShown(main);
    const known = since === undefined ? undefined : this.states.get(since);
    const state = this.remember({
      loaderId: known?.loaderId ?? main.loaderId,
      seen: known?.seen ?? new Map(),
      lines: known?.lines ?? new Map(),
      all: known?.all ?? [],
      dialog: dialog.id,
    });
    return this.observation(state, main, known, await this.title(), "The page waits for the answer.", { elements: [], dialog: publicPart(dialog) });
  }

  private checkShown({ url }: FrameInfo): void {
    if (refusedAddress(url, this.browser.thisComputer) === undefined || url.startsWith("chrome-error:")) return;
    throw new NotShown("This page can't be shown to agents. Use goto to open a website.");
  }

  private remember(state: Omit<State, "id" | "events">): State {
    this.lastState += 1;
    const kept: State = { ...state, id: `${this.name}.${state.loaderId}.${this.lastState}`, events: this.eventCount };
    this.states.set(kept.id, kept);
    for (const id of [...this.states.keys()].slice(0, -KEPT_STATES)) this.states.delete(id);
    return kept;
  }

  private observation(state: State, main: FrameInfo, known: State | undefined, title: string, text: string, more: Pick<Observation, "elements" | "since" | "dialog">): Observation {
    const news = Math.min(this.eventCount - (known?.events ?? 0), this.events.length);
    const site = siteOf(main.url);
    return {
      stateId: state.id,
      ...more,
      text: `${shortAddress(main.url)}${title === "" ? "" : ` ${quote(title)}`}\n${text}`,
      ...(site === undefined ? {} : { scope: site }),
      ...(main.url === "" ? {} : { address: main.url }),
      ...(news === 0 ? {} : { events: this.events.slice(-news) }),
    };
  }

  private async readPageState(since?: string, find?: string, whole?: Whole): Promise<{ readonly observation: Observation; readonly items: readonly Item[] }> {
    const main = this.main();
    this.checkShown(main);
    const items = await this.items();
    const now = this.main();
    if (now.loaderId !== main.loaderId) return this.readPageState(since, find, whole);
    const known = since === undefined ? undefined : this.states.get(since);
    // On another page everything is new.
    const before = known?.loaderId === main.loaderId ? known : undefined;
    const opening = fullText(items, whole);
    let { text, shown } = opening;
    let onlyChanges = false;
    if (find !== undefined) {
      const matches = items.filter((item) => lineOf(item).toLowerCase().includes(find.toLowerCase()));
      const found = fullText(matches, whole);
      ({ shown } = found);
      text = matches.length === 0 ? "Nothing on this page matches." : found.text;
    } else if (before !== undefined) {
      const changes = changesText(before.lines, items, whole);
      if (changes.length < opening.length) {
        ({ text, shown } = changes);
        onlyChanges = true;
      }
    }
    const live = new Map(items.map((item) => [item.ref, item]));
    const seen = new Map(shown.map((item) => [item.ref, item]));
    // What the agent saw earlier still counts, as long as it is there and unchanged.
    const earlier = before ?? [...this.states.values()].findLast((state) => state.loaderId === main.loaderId);
    for (const [ref, item] of earlier?.seen ?? []) if (live.has(ref) && !seen.has(ref)) seen.set(ref, item);
    const state = this.remember({ loaderId: main.loaderId, seen, lines: new Map(items.map((item) => [item.ref, lineOf(item)])), all: items });
    const lost = this.browser.gate.problemSince(this.failures);
    const title = main.url.startsWith("chrome-error:") ? `This page couldn't be loaded.${lost === undefined ? "" : ` ${lost}`}` : await this.title();
    const more = { elements: shown.map(elementOf), ...(onlyChanges && since !== undefined ? { since } : {}) };
    return { items, observation: this.observation(state, main, known, title, text, more) };
  }

  private async title(): Promise<string> {
    const { targetInfo } = await this.browser.cdp.send<{ targetInfo: { title: string } }>("Target.getTargetInfo", { targetId: this.targetId });
    return targetInfo.title;
  }

  // ---- Acting ----

  private async one(state: State, action: Action, index: number, onStep: ActionBatch["onStep"], signal: AbortSignal): Promise<Acted> {
    let sent = false;
    let form = false;
    try {
      if (signal.aborted) return { result: { outcome: "held" }, form: false };
      if (action.do === "wait_for") {
        await this.allow(onStep, { index, ...this.stepScope() });
        return { result: await this.waitFor(action.text, action.timeoutMs, signal), form: false };
      }
      const first = await this.prepare(state, action);
      form = first.step.form !== undefined;
      await this.allow(onStep, { ...first.step, index });
      if (signal.aborted) return { result: { outcome: "held" }, form: false };
      if (!this.inFront) throw new Failed("stale", "Another tab is in front now. Look at the new state.");
      // The user may have taken a minute to answer, and the page didn't wait.
      const again = await this.prepare(state, action);
      if (signal.aborted) return { result: { outcome: "held" }, form: false };
      if (again.step.scope !== first.step.scope) return { result: { outcome: "stale", message: "The page moved to another site. Look again." }, form: false };
      // The question was about the place that had the focus then. The key must not land anywhere else.
      if (again.focus !== first.focus) return { result: { outcome: "stale", message: "The focus moved to something else before the key was pressed, so nothing was sent. Look again." }, form: false };
      await again.send(() => {
        sent = true;
        this.lastBy = "agent";
        this.failures = this.browser.gate.failures;
      }, signal);
      return { result: signal.aborted ? { outcome: "unknown" } : { outcome: "done" }, form };
    } catch (error) {
      if (error instanceof Failed) return { result: { outcome: error.outcome, message: error.message }, form: false };
      // The page took the input: that is what made it ask.
      if (error instanceof DialogOpen) {
        return { result: sent ? { outcome: "done" } : { outcome: "stale", message: ANSWER_FIRST }, form: sent && form };
      }
      if (sent) return { result: { outcome: "unknown" }, form: false };
      if (error instanceof ConnectionLost) return { result: { outcome: "failed", message: "The connection to the browser is gone. Nothing was sent. Look again." }, form: false };
      return { result: { outcome: "stale", message: "The page changed while this was checked. Nothing was sent. Look at the new state." }, form: false };
    }
  }

  private async allow(onStep: ActionBatch["onStep"], step: Step): Promise<void> {
    try {
      await onStep(step);
    } catch (error) {
      throw new Failed("refused", error instanceof Error ? error.message : "Not allowed.");
    }
  }

  /** The website an action reaches. A frame of another website is that website, so it is asked about by itself. */
  private stepScope(frame: FrameInfo = this.main()): { readonly scope?: string } {
    // An empty frame belongs to the page around it.
    let from: FrameInfo | undefined = frame;
    while (from !== undefined && siteOf(from.url) === undefined) from = this.frames.get(from.parentId ?? "");
    const site = siteOf((from ?? this.main()).url);
    return site === undefined ? {} : { scope: site };
  }

  private async prepare(state: State, action: Action): Promise<Prepared> {
    switch (action.do) {
      case "goto": {
        const refused = refusedAddress(action.address, this.browser.thisComputer);
        if (refused !== undefined) throw new Failed("refused", refused);
        const site = siteOf(action.address);
        return {
          step: site === undefined ? {} : { scope: site },
          send: async (sent) => {
            sent();
            await this.endDialog(false, "left");
            this.loading = true;
            // The user allowed this website, because the step before said so.
            if (site !== undefined) this.browser.gate.allow(action.address);
            const { errorText } = await this.ask<{ errorText?: string }>("Page.navigate", { url: action.address });
            if (errorText === undefined || errorText === "net::ERR_ABORTED") return;
            this.loading = false;
            throw new Failed("failed", `The page couldn't be loaded. ${this.browser.gate.problemSince(this.failures) ?? errorText}`);
          },
        };
      }
      case "back": {
        const { currentIndex, entries } = await this.page<{ currentIndex: number; entries: readonly { id: number; url: string }[] }>("Page.getNavigationHistory");
        const entry = entries[currentIndex - 1];
        if (entry === undefined || refusedAddress(entry.url, this.browser.thisComputer) !== undefined) throw new Failed("failed", "There is no page to go back to.");
        const site = siteOf(entry.url);
        return {
          step: site === undefined ? {} : { scope: site },
          send: async (sent) => {
            sent();
            await this.endDialog(false, "left");
            await this.ask("Page.navigateToHistoryEntry", { entryId: entry.id });
          },
        };
      }
      case "answer": {
        const { dialog } = this;
        if (dialog === undefined || dialog.id !== action.dialog || state.dialog !== dialog.id) {
          throw new Failed("stale", "That dialog isn't open any more. Look at the new state.");
        }
        if (dialog.kind === "prompt" && action.accept) {
          if (action.text === undefined) throw new Failed("refused", "This dialog asks for a text. Send it as text. The user is asked before it is entered.");
          if (isSecretField({}, dialog.message)) throw new Failed("refused", "This dialog asks for something secret. Ask the user to answer it in the browser's panel.");
        } else if (action.text !== undefined) throw new Failed("refused", "This dialog takes no text.");
        // The user may be asked now, so the time starts again.
        dialog.timer.refresh();
        return {
          step: { ...this.stepScope(), dialog: publicPart(dialog) },
          send: async (sent) => {
            sent();
            await this.endDialog(action.accept, "agent", action.text);
          },
        };
      }
      case "press": {
        const key = parseKey(action.key);
        if (key === undefined) throw new Failed("failed", `That key can't be pressed. Use one character, ${KEY_NAMES.join(", ")}, or Shift+ with one of them.`);
        const focused = await this.focusedAfterClick();
        const element = focused.on?.element;
        const around = namesAround(state.all, element?.ref);
        const form = key.key === "Enter" && focused.on !== undefined ? await this.pressForm({ ...focused.on, frame: focused.frame }, around) : undefined;
        return {
          focus: focused.id,
          step: { ...this.stepScope(focused.frame), ...(element === undefined ? {} : { element }), around, ...(form === undefined ? {} : { form }) },
          send: async (sent, signal) => {
            sent();
            await this.press(key, signal);
          },
        };
      }
      case "scroll": {
        const over = action.element === undefined ? undefined : await this.reach(state, action.element);
        const at = over?.at ?? { x: this.view.width / 2, y: this.view.height / 2 };
        return {
          step: { ...this.stepScope(over?.frame), at, size: this.view, ...(action.element === undefined ? {} : { element: elementOf(this.seen(state, action.element)) }) },
          send: async (sent) => {
            sent();
            await this.mouse("mouseWheel", at, { deltaX: action.by.x, deltaY: action.by.y });
          },
        };
      }
      case "click":
      case "fill":
      case "upload":
      case "select": {
        const { item, at, objectId, frame } = await this.reach(state, action.element);
        if (item.states.includes("disabled")) throw new Failed("failed", "This is disabled right now.");
        if (action.do === "fill" && (!FIELDS.has(item.role) || item.states.includes("readonly"))) {
          throw new Failed("failed", "Nothing can be typed here.");
        }
        const around = namesAround(state.all, item.ref);
        const form = action.do === "click" ? await this.clickForm(item, objectId, frame, around) : undefined;
        return {
          step: { ...this.stepScope(frame), at, size: this.view, element: elementOf(item), around, ...(form === undefined ? {} : { form }) },
          send: async (sent, signal) => {
            sent();
            if (action.do === "select") {
              const { result } = await this.send<{ result: { value?: { error?: string } } }>(
                "Runtime.callFunctionOn",
                { functionDeclaration: CHOOSE, objectId, arguments: [{ value: action.option }], returnByValue: true },
                frame.sessionId,
              );
              if (result.value?.error !== undefined) throw new Failed("failed", result.value.error);
              return;
            }
            if (action.do === "upload") return this.upload(at, action.files, signal);
            this.clickedFrame = frame.id;
            await this.click(at, signal).catch((error: unknown) => {
              if (action.do !== "fill" || !(error instanceof DialogOpen)) throw error;
              throw new Failed("stale", "A dialog opened when the field was clicked, so nothing was typed. Answer it first.");
            });
            if (action.do === "fill" && !signal.aborted) await this.type(action.text);
          },
        };
      }
      default:
        throw new Failed("refused", "The browser can't do that.");
    }
  }

  private seen(state: State, ref: number | string): Item {
    const item = typeof ref === "number" ? state.seen.get(ref) : undefined;
    if (item === undefined) throw new Failed("stale", `Number ${ref} isn't in the state you named. Look again.`);
    return item;
  }

  /** The element the agent saw, if it is certain that it is still the same one and a click would reach it. */
  private async reach(state: State, ref: number | string): Promise<{ readonly item: Item; readonly at: Point; readonly objectId: string; readonly frame: FrameInfo }> {
    const item = this.seen(state, ref);
    const frame = this.frames.get(item.frameId);
    if (frame === undefined || frame.loaderId !== item.loaderId) throw new Failed("stale", "The page changed. Look at the new state.");
    const send = <T>(method: string, params: Readonly<Record<string, unknown>>): Promise<T> => this.send<T>(method, params, frame.sessionId);
    const gone = new Failed("stale", `Number ${ref} changed or is gone. Look at the new state.`);
    const { nodes } = await send<{ nodes: readonly AxNode[] }>("Accessibility.getPartialAXTree", { backendNodeId: item.node, fetchRelatives: false });
    const node = nodes.find((other) => other.backendDOMNodeId === item.node);
    if (node === undefined || node.ignored === true) throw gone;
    const now = describeAx(node);
    if (now.role.toLowerCase() !== item.role.toLowerCase() || now.name !== item.name) throw gone;

    const place = () => send<{ quads: readonly (readonly number[])[] }>("DOM.getContentQuads", { backendNodeId: item.node });
    const before = await place().catch(() => undefined);
    await send("DOM.scrollIntoViewIfNeeded", { backendNodeId: item.node });
    const { quads } = await place();
    if (JSON.stringify(before?.quads) !== JSON.stringify(quads)) this.scrolled = true;
    const local = quads.map((quad) => middleOf(quad, this.view)).find((point) => point !== undefined);
    if (local === undefined) throw new Failed("stale", `Number ${ref} isn't visible. Look at the new state.`);

    const contextId = await this.world(frame);
    const { object } = await send<{ object: { objectId: string } }>("DOM.resolveNode", { backendNodeId: item.node, executionContextId: contextId });
    const hit = await this.hit(frame, local);
    const covered = new Failed("stale", `Something covers number ${ref}, so it wasn't used. Look at the new state.`);
    const over = await send<{ object: { objectId: string } }>("DOM.resolveNode", { backendNodeId: hit, executionContextId: contextId }).catch(() => undefined);
    if (over === undefined) throw covered;
    const { result } = await send<{ result: { value?: unknown } }>("Runtime.callFunctionOn", {
      functionDeclaration: REACHES,
      objectId: object.objectId,
      arguments: [{ objectId: over.object.objectId }],
      returnByValue: true,
    });
    if (result.value !== true) throw covered;
    const at = await this.onPage(frame, local, covered);
    if (at.x < 0 || at.y < 0 || at.x >= this.view.width || at.y >= this.view.height) throw new Failed("stale", `Number ${ref} can't be scrolled into view.`);
    return { item: { ...item, ...now, role: item.role, ref: item.ref }, at, objectId: object.objectId, frame };
  }

  private async hit(frame: FrameInfo, at: Point): Promise<number> {
    const { cssVisualViewport: view } = await this.send<{ cssVisualViewport: { pageX: number; pageY: number } }>(
      "Page.getLayoutMetrics",
      {},
      frame.sessionId,
    );
    const { backendNodeId } = await this.send<{ backendNodeId: number }>(
      "DOM.getNodeForLocation",
      { x: Math.floor(at.x + view.pageX), y: Math.floor(at.y + view.pageY) },
      frame.sessionId,
    );
    return backendNodeId;
  }

  /** From a frame with a process of its own to the page around it, checking that nothing covers the frame there. */
  private async onPage(frame: FrameInfo, at: Point, covered: Failed): Promise<Point> {
    let point = at;
    let sessionId = frame.sessionId;
    while (sessionId !== this.sessionId) {
      const root = [...this.frames.values()].find(
        (other) => other.sessionId === sessionId && this.frames.get(other.parentId ?? "")?.sessionId !== sessionId,
      );
      const parent = this.frames.get(root?.parentId ?? "");
      if (root === undefined || parent === undefined) throw covered;
      const { backendNodeId: owner } = await this.send<{ backendNodeId: number }>("DOM.getFrameOwner", { frameId: root.id }, parent.sessionId);
      const { model } = await this.send<{ model: { content: readonly number[] } }>("DOM.getBoxModel", { backendNodeId: owner }, parent.sessionId);
      point = { x: point.x + (model.content[0] ?? 0), y: point.y + (model.content[1] ?? 0) };
      if ((await this.hit(parent, point)) !== owner) throw covered;
      ({ sessionId } = parent);
    }
    return point;
  }

  /**
   * After a click into a frame the browser moves the focus a moment later. Without waiting for it, a key would be
   * asked about for the page around the frame and then land in the frame, which can be another website.
   */
  private async focusedAfterClick(): Promise<Focused> {
    let focused = await this.focused();
    const clicked = this.clickedFrame;
    this.clickedFrame = undefined;
    if (clicked === undefined || clicked === this.main().id) return focused;
    for (let waited = 0; waited < FOCUS_MS && focused.frame.id !== clicked; waited += 25) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      focused = await this.focused();
    }
    return focused;
  }

  /** The frame that has the focus and the element in it, if any, because a key goes there. */
  private async focused(): Promise<Focused> {
    let frame = this.main();
    // The focus can be in a frame, and in a frame of that one.
    for (let depth = 0; depth < 10; depth += 1) {
      const { result } = await this.send<{ result: { objectId?: string; subtype?: string } }>(
        "Runtime.evaluate",
        { expression: "document.activeElement === document.body ? null : document.activeElement", contextId: await this.world(frame) },
        frame.sessionId,
      );
      if (result.objectId === undefined || result.subtype === "null") return { id: `${frame.id} ${frame.loaderId}`, frame };
      const { node: described } = await this.send<{ node: { frameId?: string; nodeName?: string } }>("DOM.describeNode", { objectId: result.objectId }, frame.sessionId);
      const inner = /^i?frame$/i.test(described.nodeName ?? "") ? this.frames.get(described.frameId ?? "") : undefined;
      if (inner !== undefined) {
        frame = inner;
        continue;
      }
      const { nodes } = await this.send<{ nodes: readonly AxNode[] }>("Accessibility.getPartialAXTree", { objectId: result.objectId, fetchRelatives: false }, frame.sessionId);
      const node = nodes[0];
      if (node?.backendDOMNodeId === undefined) return { id: `${frame.id} ${frame.loaderId}`, frame };
      const { role, name } = describeAx(node);
      const element: Element = { ref: this.refs.get(`${frame.id} ${frame.loaderId} ${node.backendDOMNodeId}`) ?? 0, role, name };
      return { id: `${frame.id} ${frame.loaderId} ${node.backendDOMNodeId}`, on: { element, objectId: result.objectId, node: node.backendDOMNodeId }, frame };
    }
    return { id: `${frame.id} ${frame.loaderId}`, frame };
  }

  private async rawForm(objectId: string, frame: FrameInfo, mode: "click" | "press"): Promise<RawForm | undefined> {
    try {
      const { result } = await this.send<{ result: { value?: unknown } }>(
        "Runtime.callFunctionOn",
        { functionDeclaration: FORM_INFO, objectId, arguments: [{ value: mode }], returnByValue: true },
        frame.sessionId,
      );
      return result.value === undefined || result.value === null ? undefined : (result.value as RawForm);
    } catch (error) {
      if (error instanceof DialogOpen || error instanceof ConnectionLost) throw error;
      return undefined;
    }
  }

  private factOf(raw: RawForm, outside: boolean, button: string): FormFact | undefined {
    if (raw.ignore === true) return undefined;
    const url = URL.canParse(this.main().url) ? new URL(this.main().url) : undefined;
    if (url === undefined) return undefined;
    const source = outside ? { method: "post", button, fields: raw.fields } : raw.form;
    if (source === null) return undefined;
    const fields: FormFieldFact[] = source.fields.map((field) => {
      const attrs: Record<string, string> = {
        type: field.type,
        autocomplete: field.autocomplete,
        name: field.name,
        id: field.id,
        placeholder: field.placeholder,
      };
      const secret = field.type.toLowerCase() === "password" || isSecretField(attrs, field.label);
      return {
        label: field.label,
        name: field.name,
        kind: field.kind,
        value: secret ? (field.value === "" ? "" : "filled") : field.value,
        ...(field.length > MAX_FORM_VALUE ? { length: field.length } : {}),
        ...(secret ? { secret: true as const } : {}),
        ...(field.search ? { search: true as const } : {}),
        ...(field.hidden ? { hidden: true as const } : {}),
      };
    });
    return {
      origin: url.origin,
      path: url.pathname,
      method: source.method,
      button: source.button,
      fields,
      ...(outside ? { outsideForm: true as const } : {}),
    };
  }

  private async clickForm(item: Item, objectId: string, frame: FrameInfo, around: readonly string[]): Promise<FormFact | undefined> {
    if (item.role.toLowerCase() !== "button") return undefined;
    const raw = await this.rawForm(objectId, frame, "click");
    if (raw === undefined) return undefined;
    if (raw.form !== null) return this.factOf(raw, false, raw.form.button);
    const risk = riskyButton(item.name, around);
    if (risk === undefined || (risk.kind !== "buy" && risk.kind !== "post" && risk.kind !== "message")) return undefined;
    return this.factOf(raw, true, raw.button || item.name);
  }

  private async pressForm(focused: { readonly element: Element; readonly objectId: string; readonly frame: FrameInfo }, around: readonly string[]): Promise<FormFact | undefined> {
    const raw = await this.rawForm(focused.objectId, focused.frame, "press");
    if (raw === undefined || raw.ignore === true) return undefined;
    if (raw.form !== null) return this.factOf(raw, false, raw.form.button);
    const { role, name } = focused.element;
    if (FIELDS.has(role)) {
      const risk = sendButton(around);
      if (risk?.kind === "message" || risk?.kind === "post") return this.factOf(raw, true, risk.label);
      return undefined;
    }
    const risk = riskyButton(name, around);
    if (risk === undefined || (risk.kind !== "buy" && risk.kind !== "post" && risk.kind !== "message")) return undefined;
    return this.factOf(raw, true, risk.label);
  }

  private mouse(type: string, at: Point, more: Readonly<Record<string, unknown>> = {}): Promise<unknown> {
    return this.ask("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, ...more });
  }

  private async click(at: Point, signal: AbortSignal): Promise<void> {
    await this.mouse("mouseMoved", at);
    if (signal.aborted) return;
    this.button = at;
    await this.mouse("mousePressed", at, { button: "left", clickCount: 1 });
    // A pause has already let go, away from the button.
    if (this.button === undefined) return;
    this.button = undefined;
    await this.mouse("mouseReleased", at, { button: "left", clickCount: 1 });
  }

  /** Presses what asks for a file, and answers that question. The computer's own file window never opens. */
  private async upload(at: Point, files: readonly string[], signal: AbortSignal): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const asked = new Promise<FileAsked | undefined>((resolve) => {
      this.chooser = resolve;
      timer = setTimeout(() => resolve(undefined), CHOOSER_MS);
    });
    // In their own browser the user chooses files as always, except for this moment.
    const { own } = this.browser;
    if (own !== undefined) await this.page("Page.setInterceptFileChooserDialog", { enabled: true, cancel: true });
    try {
      await this.click(at, signal);
      const answer = await asked;
      if (signal.aborted) return;
      if (answer?.node === undefined) throw new Failed("failed", "This didn't ask for a file. No file was sent.");
      if (files.length > 1 && !answer.several) throw new Failed("failed", "This takes only one file. No file was sent.");
      await this.send("DOM.setFileInputFiles", { files, backendNodeId: answer.node }, answer.sessionId);
    } finally {
      clearTimeout(timer);
      this.chooser = undefined;
      if (own !== undefined) await this.page("Page.setInterceptFileChooserDialog", { enabled: false }).catch(() => undefined);
    }
  }

  /** Replaces what is in the field that was just clicked. */
  private async type(text: string): Promise<void> {
    const all = { key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 };
    await this.ask("Input.dispatchKeyEvent", { ...all, type: "rawKeyDown", commands: ["selectAll"] });
    await this.ask("Input.dispatchKeyEvent", { ...all, type: "keyUp" });
    if (text !== "") {
      await this.ask("Input.insertText", { text });
      return;
    }
    const erase = { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 };
    await this.ask("Input.dispatchKeyEvent", { ...erase, type: "rawKeyDown" });
    await this.ask("Input.dispatchKeyEvent", { ...erase, type: "keyUp" });
  }

  private async press(key: NonNullable<ReturnType<typeof parseKey>>, signal: AbortSignal): Promise<void> {
    const event = { key: key.key, code: key.code, windowsVirtualKeyCode: key.keyCode, modifiers: key.shift ? 8 : 0 };
    if (signal.aborted) return;
    this.keys.set(key.key, event);
    await this.ask("Input.dispatchKeyEvent", { ...event, type: key.text === undefined ? "rawKeyDown" : "keyDown", ...(key.text === undefined ? {} : { text: key.text }) });
    if (!this.keys.delete(key.key)) return;
    await this.ask("Input.dispatchKeyEvent", { ...event, type: "keyUp" });
  }

  private async use(input: BrowserInput): Promise<void> {
    switch (input.kind) {
      case "mouse": {
        const { action, x, y, clicks, modifiers } = input;
        const at = { x, y };
        if (action === "down") this.button = at;
        else if (action === "up") {
          if (this.button === undefined) return;
          this.button = undefined;
        }
        const pressed = this.button !== undefined;
        const type = action === "down" ? "mousePressed" : action === "up" ? "mouseReleased" : "mouseMoved";
        await this.mouse(type, at, { modifiers, buttons: pressed ? 1 : 0, ...(action === "move" && !pressed ? {} : { button: "left" }), ...(action === "move" ? {} : { clickCount: clicks }) });
        return;
      }
      case "wheel":
        await this.mouse("mouseWheel", { x: input.x, y: input.y }, { deltaX: input.dx, deltaY: input.dy });
        return;
      case "key": {
        const event = userKey(input);
        if (event === undefined) return;
        const id = input.code === "" ? input.key : input.code;
        if (input.action === "up") {
          if (!this.keys.delete(id)) return;
          await this.ask("Input.dispatchKeyEvent", { ...event.key, type: "keyUp" });
          return;
        }
        this.keys.set(id, event.key);
        await this.ask("Input.dispatchKeyEvent", {
          ...event.key,
          type: event.text === undefined ? "rawKeyDown" : "keyDown",
          autoRepeat: input.repeat,
          ...(event.text === undefined ? {} : { text: event.text }),
          ...(event.command === undefined ? {} : { commands: [event.command] }),
        });
        return;
      }
      case "text":
        await this.ask("Input.insertText", { text: input.text });
        return;
      case "answer":
        if (this.dialog?.id === input.dialog) await this.endDialog(input.accept, "user", input.text);
        return;
      case "release":
        await this.releaseAll();
        return;
      case "tab":
        // Done by the tabs around this one.
        return;
      case "clipboard":
        // Done by the core, which has the computer's clipboard.
        return;
    }
  }

  private async waitFor(text: string, timeoutMs: number, signal: AbortSignal): Promise<StepResult> {
    const end = Date.now() + Math.min(Math.max(timeoutMs, 0), MAX_WAIT_MS);
    const wanted = text.toLowerCase();
    for (;;) {
      if (signal.aborted) return { outcome: "held" };
      const items = await this.items().catch((error: unknown) => {
        if (!this.connected()) throw error;
        if (error instanceof DialogOpen) throw new Failed("stale", "A dialog opened while waiting. Answer it first.");
        return [];
      });
      if (items.some((item) => item.name.toLowerCase().includes(wanted) || item.value?.toLowerCase().includes(wanted) === true)) return { outcome: "done" };
      if (Date.now() > end) return { outcome: "failed", message: "The text didn't show up in time." };
      await sleep(200);
    }
  }
}

const publicPart = ({ id, kind, message, suggested }: PageDialog): PageDialog => ({ id, kind, message, ...(suggested === undefined ? {} : { suggested }) });

const attributesOf = (list: readonly string[]): Readonly<Record<string, string>> =>
  Object.fromEntries(list.flatMap((text, index) => (index % 2 === 0 ? [[text, list[index + 1] ?? ""]] : [])));

const resolveAddress = (address: string, base: string): string => {
  if (URL.canParse(address)) return address.slice(0, 4_000);
  try {
    return new URL(address, base).href.slice(0, 4_000);
  } catch {
    return address.slice(0, 4_000);
  }
};

/** The middle of a shape's visible part, for the first line of a link that wraps. */
function middleOf(quad: readonly number[], view: Size): Point | undefined {
  const xs = quad.filter((_value, index) => index % 2 === 0);
  const ys = quad.filter((_value, index) => index % 2 === 1);
  const [left, right] = [Math.max(0, Math.min(...xs)), Math.min(view.width, Math.max(...xs))];
  const [top, bottom] = [Math.max(0, Math.min(...ys)), Math.min(view.height, Math.max(...ys))];
  return right - left < 1 || bottom - top < 1 ? undefined : { x: (left + right) / 2, y: (top + bottom) / 2 };
}
