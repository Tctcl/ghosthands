import type { BrowserKind } from "../../shared/extension-protocol.js";
import type { RunningBrowser } from "../drivers/browser/launch.js";
import type { ConnectedBrowser } from "./link.js";
import { openOwnTab } from "./own-tab.js";

const NAMES: Readonly<Record<BrowserKind, string>> = { chrome: "Chrome", edge: "Edge", firefox: "Firefox" };

/** The tabs agents use in the user's own browsers. Each belongs to one agent at a time. */
export class OwnBrowsers {
  private readonly used = new Map<ConnectedBrowser, Set<number>>();

  constructor(private readonly connected: () => readonly ConnectedBrowser[]) {}

  /** Which of them are connected right now. */
  kinds(): BrowserKind[] {
    return [...new Set(this.connected().map(({ kind }) => kind))].toSorted();
  }

  /** How many tabs the user handed over that nobody uses. */
  waiting(kind: BrowserKind): number {
    return this.connected().filter((browser) => browser.kind === kind).reduce((sum, browser) => sum + this.free(browser).length, 0);
  }

  async open(kind: BrowserKind, handed: boolean): Promise<RunningBrowser> {
    const browsers = this.connected().filter((browser) => browser.kind === kind);
    const [first] = browsers;
    if (first === undefined) throw new Error(`The user's ${NAMES[kind]} isn't connected. They connect it in Ghosthands under Settings, Agents and permissions, with the browser extension.`);
    // The one the user looks at is most likely the one they mean.
    const offered = handed ? browsers.flatMap((browser) => this.free(browser).map((tab) => ({ browser, tab }))).toSorted((a, b) => Number(b.tab.visible) - Number(a.tab.visible))[0] : undefined;
    const from = offered?.browser ?? first;
    const taken = this.used.get(from) ?? new Set<number>();
    this.used.set(from, taken);
    if (offered !== undefined) taken.add(offered.tab.tab);
    try {
      const running = await openOwnTab(from, offered?.tab.tab);
      taken.add(running.tab);
      running.cdp.onClose(() => taken.delete(running.tab));
      return running;
    } catch (error) {
      if (offered !== undefined) taken.delete(offered.tab.tab);
      throw error;
    }
  }

  private free(browser: ConnectedBrowser) {
    return browser.tabs.filter(({ tab }) => this.used.get(browser)?.has(tab) !== true);
  }
}
