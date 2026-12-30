import { z } from "zod";
import { FirefoxSession, type FirefoxTab } from "../drivers/browser/firefox.js";
import { ownPlace } from "./place.js";
import type { HandedTab } from "../../shared/extension-protocol.js";
import type { RunningBrowser } from "../drivers/browser/launch.js";
import { ConnectionLost, type Cdp, type CdpEvent } from "../drivers/browser/pipe.js";
import type { ConnectedBrowser } from "./link.js";

/** What a browser of its own needs and a tab of the user's doesn't: its window, downloads and other tabs are the user's. */
const NOT_HERE = /^(?:Browser|Emulation)\.|^Target\.(?:setDiscoverTargets|activateTarget|detachFromTarget)$|^Page\.(?:startScreencast|stopScreencast|screencastFrameAck|bringToFront)$/;

/**
 * One tab in the user's own Chrome or Edge, so the driver can use it like a browser that Ghosthands started: with the
 * same checks, questions and log. The extension lets only this tab and a fixed list of commands through.
 */
class TabCdp implements Cdp {
  readonly page = "own";
  target = "";
  private closed = false;
  private readonly stops: (() => void)[] = [];
  private readonly listeners = new Set<(event: CdpEvent) => void>();
  private readonly closers = new Set<() => void>();

  constructor(
    private readonly browser: ConnectedBrowser,
    private readonly tab: number,
    private readonly now: () => HandedTab | undefined,
  ) {
    this.stops.push(
      browser.onClose(() => this.end()),
      browser.onEvent((event) => {
        if (event.tab !== tab) return;
        if (event.kind === "detached") return this.end();
        if (event.kind !== "event") return;
        const { method, params, sessionId } = event;
        for (const listener of this.listeners) listener({ method, params, sessionId: sessionId ?? this.page });
      }),
    );
  }

  get open(): boolean {
    return !this.closed && this.browser.open && this.now() !== undefined;
  }

  async send<T = unknown>(method: string, params: Readonly<Record<string, unknown>> = {}, sessionId?: string): Promise<T> {
    if (!this.open) throw new ConnectionLost("This tab isn't handed over any more.");
    if (method === "Target.getTargets") return { targetInfos: [{ targetId: this.target, type: "page" }] } as T;
    if (method === "Target.attachToTarget") return { sessionId: this.page } as T;
    if (method === "Target.getTargetInfo") return { targetInfo: { title: this.now()?.title ?? "" } } as T;
    if (method === "Target.closeTarget" || NOT_HERE.test(method)) return {} as T;
    return this.browser.ask<T>({ kind: "cdp", tab: this.tab, method, params, ...(sessionId === undefined || sessionId === this.page ? {} : { sessionId }) });
  }

  onEvent(listener: (event: CdpEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onClose(listener: () => void): () => void {
    this.closers.add(listener);
    return () => this.closers.delete(listener);
  }

  end(): void {
    if (this.closed) return;
    this.closed = true;
    for (const stop of this.stops) stop();
    for (const close of this.closers) close();
  }
}

async function mainFrame(browser: ConnectedBrowser, tab: number): Promise<string> {
  const { frameTree } = await browser.ask<{ frameTree: { frame: { id: string } } }>({ kind: "cdp", tab, method: "Page.getFrameTree", params: {} });
  return frameTree.frame.id;
}

/** Connects to a tab the user handed over, or to a new one. Ending it closes only a new one and gives the other back. */
export async function openOwnTab(browser: ConnectedBrowser, handed: number | undefined): Promise<RunningBrowser & { readonly tab: number }> {
  let opened: HandedTab | undefined;
  if (handed === undefined) opened = await browser.ask<HandedTab>({ kind: "open" });
  const tab = handed ?? opened?.tab;
  if (tab === undefined) throw new Error("Your browser didn't open a tab. Try again.");
  let last = opened;
  // A new tab may be told a moment later than its own answer.
  const now = (): HandedTab | undefined => {
    const known = browser.tabs.find((other) => other.tab === tab);
    if (known !== undefined) last = undefined;
    return known ?? last;
  };
  const cdp = new TabCdp(browser, tab, now);
  const leave = async (): Promise<void> => {
    cdp.end();
    if (browser.open) await browser.ask({ kind: handed === undefined ? "close" : "release", tab }).catch(() => undefined);
  };
  try {
    if (browser.kind === "firefox") cdp.target = "firefox";
    else cdp.target = await mainFrame(browser, tab);
  } catch (error) {
    await leave();
    throw error;
  }
  const firefox: FirefoxTab = {
    open: () => cdp.open,
    now,
    page: (ask) => browser.ask({ kind: "page", tab, ask }),
    go: (address) => browser.ask({ kind: "go", tab, ...(address === undefined ? {} : { address }) }),
    picture: async () => Buffer.from(z.object({ jpeg: z.string() }).parse(await browser.ask({ kind: "picture", tab })).jpeg, "base64"),
  };
  return {
    tab,
    cdp,
    ...(browser.kind === "firefox" ? { session: (end: () => Promise<void>) => new FirefoxSession(firefox, end) } : {}),
    // The user's browser goes to the network by itself. The website is still asked about before anything opens it.
    gate: { allow: () => undefined, failures: 0, problemSince: () => undefined },
    thisComputer: true,
    own: ownPlace(browser, tab, now),
    close: leave,
    kill: () => void leave(),
  };
}
