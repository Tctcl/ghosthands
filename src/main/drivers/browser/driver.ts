import type { BrowserInput, BrowserTab } from "../../../shared/browsers.js";
import type { Point } from "../../../shared/geometry.js";
import type { Capabilities, Driver, Session, Target } from "../contract.js";
import type { BrowserStart, OwnView, RunningBrowser } from "./launch.js";
import type { Cdp } from "./pipe.js";
import type { BrowserElementInfo } from "./session.js";
import { BrowserTabs } from "./tabs.js";

export const MAX_BROWSERS = 4;

interface Running {
  readonly browser: RunningBrowser;
  readonly page: string;
  session: BrowserTabs | undefined;
}

/** Browsers that Ghosthands starts, each with a profile of its own: an empty one, or a saved session. */
export class BrowserDriver implements Driver {
  readonly kind = "browser";
  readonly capabilities: Capabilities = {
    actions: ["click", "fill", "select", "press", "scroll", "goto", "back", "upload", "wait_for", "answer", "tab", "close_tab"],
    streams: ["picture"],
    maxTargets: MAX_BROWSERS,
  };
  private tabsChanged: (target: string, tabs: readonly BrowserTab[]) => void = () => undefined;
  private readonly running = new Map<string, Running>();

  /** Stays after a crash, so the browser comes back with the same session. */
  private readonly chosen = new Map<string, BrowserStart>();

  /** Tabs of the user that were opened. One that is given back must not turn into another one. */
  private readonly used = new Set<string>();

  constructor(private readonly launch: (start?: BrowserStart) => Promise<RunningBrowser>) {}

  /** Told whenever a tab of a browser opens, closes, moves to another site or comes to the front. */
  onTabs(listener: (target: string, tabs: readonly BrowserTab[]) => void): void {
    this.tabsChanged = listener;
  }

  /** What this browser starts with next. Without anything it starts empty. */
  choose(target: string, start: BrowserStart | undefined): void {
    if (this.running.has(target)) throw new Error("This browser is still running. Try again.");
    this.used.delete(target);
    if (start === undefined) this.chosen.delete(target);
    else this.chosen.set(target, start);
  }

  async discover(): Promise<readonly Target[]> {
    return Array.from({ length: MAX_BROWSERS }, (_, index) => {
      const id = `browser-${index + 1}`;
      return { id, name: `Browser ${index + 1}`, running: this.running.has(id) };
    });
  }

  /** A session that started its browser closes it too. One that attached to a running browser leaves it open. */
  async open(target: string, how: "attach" | "start"): Promise<Session> {
    const running = this.running.get(target) ?? (await this.start(target));
    const end = (): Promise<void> => (how === "start" ? this.quit(target) : Promise.resolve());
    if (running.browser.session !== undefined) return running.browser.session(end);
    const session = await BrowserTabs.attach(running.browser, running.page, end);
    running.session = session;
    session.onTabs((tabs) => this.tabsChanged(target, tabs));
    this.tabsChanged(target, session.list());
    return session;
  }

  async quit(target: string): Promise<void> {
    const running = this.running.get(target);
    this.running.delete(target);
    await running?.browser.close();
  }

  /** Set when this is a tab in the user's own browser. */
  own(target: string): OwnView | undefined {
    return this.running.get(target)?.browser.own;
  }

  /** The full address of the page in front. */
  address(target: string): string | undefined {
    return this.running.get(target)?.session?.address();
  }

  /** Told once when the browser or tab is gone. */
  onGone(target: string, listener: () => void): void {
    this.running.get(target)?.browser.cdp.onClose(listener);
  }

  /** The connection and protocol session of the tab in front, for recording its picture in a test take. */
  takeTarget(target: string): { readonly cdp: Cdp; readonly sessionId: string } | undefined {
    const active = this.running.get(target);
    if (active?.session === undefined) return undefined;
    return { cdp: active.browser.cdp, sessionId: active.session.takeSession() };
  }

  /** The user's own input. The core makes sure that no agent acts meanwhile. */
  async input(target: string, input: BrowserInput): Promise<void> {
    await this.running.get(target)?.session?.input(input);
  }

  /** What the user selected on the page. */
  async selected(target: string): Promise<string> {
    return (await this.running.get(target)?.session?.selected()) ?? "";
  }

  /** What is under a point of the page, for the macro recorder. */
  async describeAt(target: string, at: Point): Promise<BrowserElementInfo | undefined> {
    return this.running.get(target)?.session?.describeAt(at);
  }

  /** What has the focus on the page, for the macro recorder. */
  async describeFocused(target: string): Promise<BrowserElementInfo | undefined> {
    return this.running.get(target)?.session?.describeFocused();
  }

  /** For the end of the app, which can't wait. */
  killAll(): void {
    for (const { browser } of this.running.values()) browser.kill();
    this.running.clear();
  }

  private async start(target: string): Promise<Running> {
    const chosen = this.chosen.get(target);
    if (chosen !== undefined && "own" in chosen) {
      if (this.used.has(target)) throw new Error("This tab was closed or given back to the user. Open another one with browser_open.");
      this.used.add(target);
    }
    const browser = await this.launch(chosen);
    const { cdp } = browser;
    const { targetInfos } = await cdp.send<{ targetInfos: readonly { targetId: string; type: string }[] }>("Target.getTargets");
    const page = targetInfos.find((info) => info.type === "page")?.targetId;
    if (page === undefined) {
      await browser.close();
      throw new Error("The browser started without a page. Try again.");
    }
    const running: Running = { browser, page, session: undefined };
    this.running.set(target, running);
    cdp.onClose(() => {
      if (this.running.get(target) === running) this.running.delete(target);
    });
    return running;
  }
}
