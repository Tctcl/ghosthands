import type { BrowserInput } from "../../../shared/browsers.js";
import type { Capabilities, Driver, Target } from "../contract.js";
import type { RunningBrowser } from "./launch.js";
import type { CdpEvent } from "./pipe.js";
import { BrowserSession } from "./session.js";

export const MAX_BROWSERS = 4;

interface Running {
  readonly browser: RunningBrowser;
  readonly page: string;
  session: BrowserSession | undefined;
}

/** Browsers that Ghosthands starts, each with one tab and a profile of its own: an empty one, or a saved session. */
export class BrowserDriver implements Driver {
  readonly kind = "browser";
  readonly capabilities: Capabilities = {
    actions: ["click", "fill", "select", "press", "scroll", "goto", "back", "wait_for", "answer"],
    streams: ["picture"],
    maxTargets: MAX_BROWSERS,
  };
  private readonly running = new Map<string, Running>();

  /** Stays after a crash, so the browser comes back with the same session. */
  private readonly chosen = new Map<string, string>();

  constructor(private readonly launch: (session?: string) => Promise<RunningBrowser>) {}

  /** The saved session this browser starts with next. Without one it starts empty. */
  choose(target: string, session: string | undefined): void {
    if (this.running.has(target)) throw new Error("This browser is still running. Try again.");
    if (session === undefined) this.chosen.delete(target);
    else this.chosen.set(target, session);
  }

  async discover(): Promise<readonly Target[]> {
    return Array.from({ length: MAX_BROWSERS }, (_, index) => {
      const id = `browser-${index + 1}`;
      return { id, name: `Browser ${index + 1}`, running: this.running.has(id) };
    });
  }

  /** A session that started its browser closes it too. One that attached to a running browser leaves it open. */
  async open(target: string, how: "attach" | "start"): Promise<BrowserSession> {
    const running = this.running.get(target) ?? (await this.start(target));
    const session = await BrowserSession.attach(running.browser, running.page, () => (how === "start" ? this.quit(target) : Promise.resolve()));
    running.session = session;
    return session;
  }

  async quit(target: string): Promise<void> {
    const running = this.running.get(target);
    this.running.delete(target);
    await running?.browser.close();
  }

  /** The user's own input. The core makes sure that no agent acts meanwhile. */
  async input(target: string, input: BrowserInput): Promise<void> {
    await this.running.get(target)?.session?.input(input);
  }

  /** What the user selected on the page. */
  async selected(target: string): Promise<string> {
    return (await this.running.get(target)?.session?.selected()) ?? "";
  }

  /** For the end of the app, which can't wait. */
  killAll(): void {
    for (const { browser } of this.running.values()) browser.kill();
    this.running.clear();
  }

  private async start(target: string): Promise<Running> {
    const browser = await this.launch(this.chosen.get(target));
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
    // A tab nobody can see must not run, so a new one is closed. The session tells the agent its address.
    cdp.onEvent(({ method, params }: CdpEvent) => {
      if (method !== "Target.targetCreated") return;
      const info = params["targetInfo"] as { readonly targetId: string; readonly type: string };
      if (info.type === "page" && info.targetId !== page) void cdp.send("Target.closeTarget", { targetId: info.targetId }).catch(() => undefined);
    });
    await cdp.send("Target.setDiscoverTargets", { discover: true });
    return running;
  }
}
