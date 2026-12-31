import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CONFORMANCE, type Rig } from "../conformance.js";
import { BrowserDriver } from "./driver.js";
import { launchBrowser, type RunningBrowser } from "./launch.js";
import { ConnectionLost, type Cdp } from "./pipe.js";
import { page, path, profiles, SECRET, startPages, stopPages } from "./test-pages.js";

beforeAll(startPages);
afterAll(stopPages);

/** Watches and disturbs what goes to the browser, right where it leaves Ghosthands. */
class Tap implements Cdp {
  readonly received: string[] = [];
  pressed = 0;
  whilePressed: (() => void) | undefined;
  loseConnection = false;

  constructor(readonly inner: Cdp) {}

  get open(): boolean {
    return this.inner.open;
  }
  onEvent(listener: Parameters<Cdp["onEvent"]>[0]): () => void {
    return this.inner.onEvent(listener);
  }
  onClose(listener: () => void): () => void {
    return this.inner.onClose(listener);
  }

  async send<T>(method: string, params: Readonly<Record<string, unknown>> = {}, sessionId?: string): Promise<T> {
    const type = params["type"];
    // A click starts with moving there, so that counts as the click.
    if (type === "mouseMoved" || type === "keyDown" || type === "rawKeyDown" || type === "mouseWheel" || method === "Input.insertText" || method === "Page.navigate") {
      this.received.push(`${method} ${String(type)}`);
    }
    if (type === "mouseReleased") this.pressed = 0;
    if (type === "mouseReleased" && this.loseConnection) {
      this.loseConnection = false;
      await this.inner.send(method, params, sessionId);
      await this.inner.send("Target.detachFromTarget", { sessionId });
      throw new ConnectionLost("Gone.");
    }
    const answer = await this.inner.send<T>(method, params, sessionId);
    if (type === "mousePressed") {
      this.pressed = 1;
      this.whilePressed?.();
      this.whilePressed = undefined;
    }
    return answer;
  }
}

describe("the driver contract, managed browser", () => {
  let browser: RunningBrowser;
  let tap: Tap;
  let rig: Rig;

  beforeEach(async () => {
    browser = await launchBrowser(path, profiles, { thisComputer: true }, undefined, undefined, false, 60_000);
    tap = new Tap(browser.cdp);
    const driver = new BrowserDriver(async () => ({ ...browser, cdp: tap }));
    // The user's own page: it runs before any agent comes.
    await driver.open("browser-1", "start");
    const { targetInfos } = await browser.cdp.send<{ targetInfos: { targetId: string; type: string }[] }>("Target.getTargets");
    const targetId = targetInfos.find((info) => info.type === "page")?.targetId;
    const { sessionId } = await browser.cdp.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
    const run = async (expression: string): Promise<void> => void (await browser.cdp.send("Runtime.evaluate", { expression }, sessionId));
    const loaded = new Promise<void>((resolve) => {
      browser.cdp.onEvent((event) => event.method === "Page.loadEventFired" && resolve());
    });
    await browser.cdp.send("Page.enable", {}, sessionId);
    await browser.cdp.send("Page.navigate", { url: page("/shop/1") }, sessionId);
    await loaded;
    rig = {
      driver,
      target: "browser-1",
      button: "Check out",
      field: "Voucher",
      secretField: "Password",
      secret: SECRET,
      link: "Next page",
      replaceButton: () => run("list.innerHTML = list.innerHTML"),
      changeElsewhere: () => run("clock.textContent = String(Math.random())"),
      loseConnectionAfterInput: () => {
        tap.loseConnection = true;
      },
      whilePressed: (callback) => {
        tap.whilePressed = callback;
      },
      received: () => tap.received,
      pressed: () => tap.pressed,
      running: () => browser.cdp.open,
    };
  });

  afterEach(() => browser.close());

  it.each(CONFORMANCE)("$name", async ({ run }) => {
    await expect(run(rig)).resolves.toBeUndefined();
  });
});
