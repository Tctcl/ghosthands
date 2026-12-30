import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { EXTENSION_VERSION, type ToExtension } from "../shared/protocol.js";
import { Link } from "./link.js";
import { FakeApp, FakeStorage, FakeTimers, settle, socketPair, waitFor, type FakeAppOptions, type SocketPair } from "../testing/fakes.js";
import { ID_KEY, PORT_KEY, SECRET_KEY } from "./storage-keys.js";
import type { SocketFactory } from "./socket.js";

interface HarnessOptions {
  readonly app?: FakeAppOptions;
  readonly storedSecret?: boolean;
  readonly storedPort?: number;
}

function makeHarness(options: HarnessOptions = {}) {
  const timers = new FakeTimers();
  const storage = new FakeStorage();
  const app = new FakeApp(options.app);
  if (options.storedSecret === true) {
    storage.data.set(SECRET_KEY, app.secret);
    storage.data.set(ID_KEY, app.id);
  }
  if (options.storedPort !== undefined) storage.data.set(PORT_KEY, options.storedPort);
  const pairs: SocketPair[] = [];
  const urls: string[] = [];
  const socketFactory: SocketFactory = (url) => {
    urls.push(url);
    const pair = socketPair();
    pairs.push(pair);
    app.attach(pair.app);
    pair.markOpen();
    return pair.link;
  };
  let connected = 0;
  let disconnected = 0;
  const requests: ToExtension[] = [];
  const link = new Link({
    storage,
    socketFactory,
    timers,
    browser: "chrome",
    onConnected: () => {
      connected++;
    },
    onDisconnected: () => {
      disconnected++;
    },
    onRequest: (message) => {
      requests.push(message);
    },
  });
  return {
    link,
    timers,
    storage,
    app,
    pairs,
    urls,
    requests,
    connectedCount: () => connected,
    disconnectedCount: () => disconnected,
  };
}

describe("extension link handshake", () => {
  it("pairs with the code, keeps the secret, and sends nothing before the extension proves itself", async () => {
    const harness = makeHarness({ app: { code: "K7-OPEN" } });
    await harness.link.start();
    await settle();
    expect(harness.link.status()).toEqual({ paired: false, connected: false, port: 47110 });
    expect(harness.app.received).toHaveLength(0);

    await harness.link.pair("K7-OPEN");
    await waitFor(() => harness.link.status().connected);
    expect(harness.link.status().paired).toBe(true);
    expect(harness.storage.data.get(SECRET_KEY)).toBe(harness.app.secret);
    expect(harness.storage.data.get(ID_KEY)).toBe(harness.app.id);
    expect(harness.connectedCount()).toBe(1);
    expect(harness.app.received.map((entry) => (entry as { kind: string }).kind)).toEqual(["pair"]);
    expect(harness.requests).toHaveLength(0);
  });

  it("refuses a wrong code and stores no secret", async () => {
    const harness = makeHarness({ app: { code: "RIGHT-CODE" } });
    await harness.link.start();
    await settle();
    await harness.link.pair("WRONG-CODE");
    await waitFor(() => harness.link.status().error !== undefined);
    expect(harness.link.status().connected).toBe(false);
    expect(harness.link.status().paired).toBe(false);
    expect(harness.storage.data.has(SECRET_KEY)).toBe(false);
    expect(harness.app.refused).toEqual(["pair"]);
    harness.link.stop();
  });

  it("closes when the app sends a bad welcome proof while pairing", async () => {
    const harness = makeHarness({ app: { code: "CODE", sendBadWelcomeProof: true } });
    await harness.link.start();
    await settle();
    await harness.link.pair("CODE");
    await waitFor(() => harness.link.status().error !== undefined);
    expect(harness.link.status().connected).toBe(false);
    expect(harness.storage.data.has(SECRET_KEY)).toBe(false);
    expect(harness.app.received.every((entry) => (entry as { kind: string }).kind === "pair")).toBe(true);
    harness.link.stop();
  });

  it("proves an existing pairing with HMAC-SHA-256 and checks the app's proof", async () => {
    const harness = makeHarness({ storedSecret: true });
    await harness.link.start();
    await waitFor(() => harness.link.status().connected);
    const sent = harness.app.received[0] as Record<string, unknown>;
    expect(sent.kind).toBe("prove");
    expect(sent.version).toBe(EXTENSION_VERSION);
    expect(sent.browser).toBe("chrome");
    expect(sent.id).toBe(harness.app.id);
    expect(typeof sent.nonce).toBe("string");
    expect(typeof sent.proof).toBe("string");
    expect(harness.app.refused).toHaveLength(0);
    expect(harness.requests).toHaveLength(0);

    harness.app.send({ kind: "open", id: 7 });
    await waitFor(() => harness.requests.length === 1);
    expect(harness.requests[0]).toEqual({ kind: "open", id: 7 });
    harness.link.stop();
  });

  it("closes when the app's welcome proof is wrong for a prove handshake", async () => {
    const harness = makeHarness({ storedSecret: true, app: { sendBadWelcomeProof: true } });
    await harness.link.start();
    await waitFor(() => harness.link.status().error !== undefined);
    expect(harness.link.status().connected).toBe(false);
    expect(harness.connectedCount()).toBe(0);
    expect(harness.app.received.map((entry) => (entry as { kind: string }).kind)).toEqual(["prove"]);
    harness.link.stop();
  });

  it("closes without doing anything when the app sends a request before welcome", async () => {
    const timers = new FakeTimers();
    const storage = new FakeStorage();
    const app = new FakeApp();
    storage.data.set(SECRET_KEY, app.secret);
    storage.data.set(ID_KEY, app.id);
    const pair = socketPair();
    const requests: ToExtension[] = [];
    let connected = 0;
    const link = new Link({
      storage,
      socketFactory: () => pair.link,
      timers,
      browser: "chrome",
      onConnected: () => {
        connected++;
      },
      onDisconnected: () => {},
      onRequest: (message) => {
        requests.push(message);
      },
    });
    const appNonce = randomBytes(32).toString("hex");
    pair.app.onOpen(() => {
      pair.app.send(JSON.stringify({ kind: "hello", version: EXTENSION_VERSION, nonce: appNonce }));
    });
    pair.app.onMessage((text) => {
      const message = JSON.parse(text) as { kind?: string };
      if (message.kind === "prove") {
        pair.app.send(JSON.stringify({ kind: "open", id: 3 }));
      }
    });
    await link.start();
    pair.markOpen();
    await waitFor(() => link.status().error !== undefined);
    expect(requests).toHaveLength(0);
    expect(connected).toBe(0);
    expect(link.status().connected).toBe(false);
    link.stop();
  });

  it("closes on malformed handshake messages", async () => {
    const timers = new FakeTimers();
    const storage = new FakeStorage();
    const pair = socketPair();
    const link = new Link({
      storage,
      socketFactory: () => pair.link,
      timers,
      browser: "firefox",
      onConnected: () => {},
      onDisconnected: () => {},
      onRequest: () => {},
    });
    pair.app.onOpen(() => {
      pair.app.send("not json");
    });
    await link.start();
    pair.markOpen();
    await waitFor(() => link.status().error !== undefined);
    expect(link.status().connected).toBe(false);
    expect(link.status().error).toContain("JSON");
    link.stop();
  });

  it("reconnects after 1, 2, 5, then every 15 seconds", async () => {
    const timers = new FakeTimers();
    const storage = new FakeStorage();
    const pairs: SocketPair[] = [];
    const link = new Link({
      storage,
      socketFactory: () => {
        const pair = socketPair();
        pairs.push(pair);
        return pair.link;
      },
      timers,
      browser: "chrome",
      onConnected: () => {},
      onDisconnected: () => {},
      onRequest: () => {},
    });
    await link.start();
    const delays = [1_000, 2_000, 5_000, 15_000, 15_000];
    for (const expectedDelay of delays) {
      const current = pairs[pairs.length - 1];
      if (current === undefined) throw new Error("No socket.");
      current.linkTest.close();
      await settle();
      expect(timers.pendingDelays()).toContain(expectedDelay);
      const before = pairs.length;
      timers.advance(expectedDelay);
      expect(pairs.length).toBe(before + 1);
    }
    link.stop();
  });

  it("resets the reconnect delay after a successful connection", async () => {
    const harness = makeHarness({ storedSecret: true });
    await harness.link.start();
    await waitFor(() => harness.link.status().connected);
    harness.pairs[0]?.linkTest.close();
    await settle();
    expect(harness.link.status().connected).toBe(false);
    expect(harness.disconnectedCount()).toBe(1);
    expect(harness.timers.pendingDelays()).toContain(1_000);
    harness.timers.advance(1_000);
    await waitFor(() => harness.link.status().connected);
    expect(harness.connectedCount()).toBe(2);
    harness.pairs[1]?.linkTest.close();
    await settle();
    expect(harness.timers.pendingDelays()).toContain(1_000);
    harness.link.stop();
  });

  it("sends alive every 20 seconds while connected and stops when closed", async () => {
    const harness = makeHarness({ storedSecret: true });
    await harness.link.start();
    await waitFor(() => harness.link.status().connected);
    const aliveCount = (): number => harness.app.received.filter((entry) => (entry as { kind: string }).kind === "alive").length;
    harness.timers.advance(19_999);
    await settle();
    expect(aliveCount()).toBe(0);
    harness.timers.advance(1);
    await settle();
    expect(aliveCount()).toBe(1);
    harness.timers.advance(20_000);
    await settle();
    expect(aliveCount()).toBe(2);
    harness.pairs[0]?.linkTest.close();
    await settle();
    harness.timers.advance(40_000);
    await settle();
    expect(aliveCount()).toBe(2);
    harness.link.stop();
  });

  it("keeps a request that comes while the welcome is still checked", async () => {
    const harness = makeHarness({ storedSecret: true, app: { afterWelcome: { kind: "open", id: 7 } } });
    await harness.link.start();
    await waitFor(() => harness.link.status().connected);
    await waitFor(() => harness.requests.length > 0);
    expect(harness.requests).toEqual([{ kind: "open", id: 7 }]);
    expect(harness.disconnectedCount()).toBe(0);
    harness.link.stop();
  });

  it("uses the saved port and reconnects on a new port", async () => {
    const harness = makeHarness({ storedSecret: true, storedPort: 47123 });
    await harness.link.start();
    await waitFor(() => harness.link.status().connected);
    expect(harness.urls[0]).toBe("ws://127.0.0.1:47123/extension");
    await harness.link.setPort(47124);
    await waitFor(() => harness.urls.length >= 2 && harness.link.status().connected);
    expect(harness.urls[1]).toBe("ws://127.0.0.1:47124/extension");
    expect(harness.storage.data.get(PORT_KEY)).toBe(47124);
    harness.link.stop();
  });

  it("forgets the pairing when asked", async () => {
    const harness = makeHarness({ storedSecret: true });
    await harness.link.start();
    await waitFor(() => harness.link.status().connected);
    await harness.link.unpair();
    await settle();
    expect(harness.link.status().paired).toBe(false);
    expect(harness.link.status().connected).toBe(false);
    expect(harness.storage.data.has(SECRET_KEY)).toBe(false);
    expect(harness.storage.data.has(ID_KEY)).toBe(false);
    harness.link.stop();
  });
});
