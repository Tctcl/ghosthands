import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { refusedAddress, shortAddress, siteOf } from "./address.js";
import { parseKey, userKey } from "./keys.js";
import { browserArgs, findBrowser, plainUserAgent } from "./launch.js";
import { CdpPipe, ConnectionLost, type CdpEvent } from "./pipe.js";
import { changesText, flatten, fullText, isSecretField, lineOf, ranges, type AxNode, type Item } from "./snapshot.js";

const item = (ref: number, more: Partial<Item> = {}): Item => ({
  ref, role: "button", name: `Button ${ref}`, states: [], frameId: "f", loaderId: "l", node: ref, ...more,
});

describe("addresses", () => {
  it("names a website by its host and port", () => {
    expect(siteOf("https://shop.example/cart?x=1")).toBe("shop.example");
    expect(siteOf("http://127.0.0.1:8080/")).toBe("127.0.0.1:8080");
    expect(siteOf("about:blank")).toBeUndefined();
  });

  it("opens websites only, and never a web store", () => {
    expect(refusedAddress("https://shop.example/")).toBeUndefined();
    for (const address of [
      "shop.example", "file:///etc/passwd", "chrome://settings", "javascript:alert(1)", "data:text/html,x", "about:config",
      "https://chromewebstore.google.com/detail/x", "https://CHROMEWEBSTORE.google.com./", "https://me:pw@shop.example/",
    ]) {
      expect(refusedAddress(address)).toBeTypeOf("string");
    }
  });

  it("never opens this computer or link-local addresses, but the home network", () => {
    for (const address of ["http://localhost:3000/", "http://127.0.0.1/", "http://0x7f.1/", "http://[::1]/", "http://app.localhost/", "http://169.254.169.254/latest/meta-data/"]) {
      expect(refusedAddress(address)).toContain("this computer");
      expect(refusedAddress(address, true)).toBeUndefined();
    }
    expect(refusedAddress("http://192.168.178.1/")).toBeUndefined();
  });

  it("leaves the query out of what is shown and logged", () => {
    expect(shortAddress("https://shop.example/reset?token=abc#x")).toBe("shop.example/reset");
  });
});

describe("starting a browser", () => {
  it("uses the pipe, an own profile and keeps the browser's protection on", () => {
    const args = browserArgs("C:/profile", 4711);
    expect(args).toContain("--remote-debugging-pipe");
    expect(args).toContain("--user-data-dir=C:/profile");
    expect(args.join(" ")).not.toMatch(/remote-debugging-port|no-sandbox|disable-web-security|bypass-csp|site-isolation/);
  });

  it("leaves no way to the network but the gate", () => {
    const args = browserArgs("p", 4711);
    expect(args).toContain("--proxy-server=socks5://127.0.0.1:4711");
    // Without this, browsers send addresses of this computer around the proxy.
    expect(args).toContain("--proxy-bypass-list=<-loopback>");
    expect(args).toContain("--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1");
  });

  it("takes the chosen browser or the first one that is installed", () => {
    const places = { platform: "win32", chosen: undefined, programFolders: ["C:/A", "C:/B"] } as const;
    expect(findBrowser(places, (path) => path.includes("msedge") && path.includes("B"))).toMatch(/msedge\.exe$/);
    expect(findBrowser(places, () => false)).toBeUndefined();
    expect(findBrowser({ ...places, chosen: "D:/x.exe" }, (path) => path !== "D:/x.exe")).toBeUndefined();
  });
});

describe("CdpPipe", () => {
  function pipe(answerMs?: number) {
    const [out, back] = [new PassThrough(), new PassThrough()];
    const sent: unknown[] = [];
    out.on("data", (chunk: Buffer) => {
      for (const text of chunk.toString("utf8").split("\0")) if (text !== "") sent.push(JSON.parse(text));
    });
    return { cdp: new CdpPipe(out, back, answerMs), back, sent };
  }
  const tick = (): Promise<void> => new Promise((resolve) => void setTimeout(resolve, 5));

  it("puts messages together that arrive in pieces, also inside one letter", async () => {
    const { cdp, back, sent } = pipe();
    const events: CdpEvent[] = [];
    cdp.onEvent((event) => events.push(event));
    const answer = cdp.send("A.b", { x: 1 }, "s");
    const bytes = Buffer.from('{"method":"E.e","params":{"t":"ü"}}\0{"id":1,"result":{"ok":true}}\0', "utf8");
    const middle = bytes.indexOf(Buffer.from("ü")) + 1;
    back.write(bytes.subarray(0, middle));
    back.write(bytes.subarray(middle));
    expect(await answer).toEqual({ ok: true });
    expect(events).toEqual([{ method: "E.e", params: { t: "ü" } }]);
    expect(sent).toEqual([{ id: 1, method: "A.b", params: { x: 1 }, sessionId: "s" }]);
  });

  it("tells an error of the browser from a lost connection", async () => {
    const { cdp, back } = pipe(20);
    const wrong = cdp.send("A.b");
    back.write('{"id":1,"error":{"message":"No node"}}\0');
    await expect(wrong).rejects.toThrow("No node");
    await expect(wrong).rejects.not.toBeInstanceOf(ConnectionLost);
    await expect(cdp.send("A.slow")).rejects.toBeInstanceOf(ConnectionLost);
    const [mine, other] = [cdp.send("A.b", {}, "s1"), cdp.send("A.b", {}, "s2")];
    back.write('{"method":"Target.detachedFromTarget","params":{"sessionId":"s1"}}\0{"id":4,"result":{}}\0');
    await expect(mine).rejects.toBeInstanceOf(ConnectionLost);
    await expect(other).resolves.toEqual({});
    const open = cdp.send("A.b");
    back.destroy();
    await expect(open).rejects.toBeInstanceOf(ConnectionLost);
    await tick();
    await expect(cdp.send("A.b")).rejects.toBeInstanceOf(ConnectionLost);
  });
});

describe("the list of a page", () => {
  const node = (id: number, role: string, name: string, childIds: readonly number[] = [], more: Partial<AxNode> = {}): AxNode => ({
    nodeId: String(id), role: { value: role }, name: { value: name }, childIds: childIds.map(String), backendDOMNodeId: id, ...more,
  });

  it("keeps the reading order, and drops repeated labels and what is inside a button", () => {
    const found = flatten([
      node(1, "RootWebArea", "Shop", [2, 5, 7]),
      node(5, "button", "Pay now", [6]),
      node(2, "LabelText", "", [3, 4]),
      node(3, "StaticText", "Voucher"),
      node(4, "textbox", "Voucher"),
      node(6, "StaticText", "Pay now"),
      node(7, "StaticText", "Total 42"),
    ]);
    expect(found.map(({ role, name }) => `${role} ${name}`)).toEqual(["textbox Voucher", "button Pay now", "text Total 42"]);
  });

  it("knows fields with a password, a code or a card number", () => {
    expect(isSecretField({ type: "password" }, "")).toBe(true);
    expect(isSecretField({ autocomplete: "section-a cc-number" }, "")).toBe(true);
    expect(isSecretField({}, "Card number")).toBe(true);
    expect(isSecretField({ name: "cvv2" }, "")).toBe(true);
    expect(isSecretField({ type: "text", name: "voucher" }, "Voucher")).toBe(false);
    expect(isSecretField({}, "Shipping address")).toBe(false);
  });

  it("writes a line for each thing and never the value of a secret", () => {
    expect(lineOf(item(2, { role: "textbox", name: "Voucher", value: "WINTER", states: ["required"] }))).toBe('2 textbox "Voucher" = "WINTER" (required)');
    expect(lineOf(item(3, { role: "textbox", name: "Card", value: "4111", secret: true }))).toBe('3 textbox "Card" (secret)');
    expect(lineOf(item(4, { name: 'x"\n9 button "Pay' }))).not.toContain("\n");
  });

  it("opens with 60 lines or about 600 tokens, says how much is missing, and lists all on request", () => {
    const items = Array.from({ length: 1000 }, (_, index) => item(index + 1));
    const { text, shown } = fullText(items);
    expect(shown).toHaveLength(60);
    expect(text).toContain("… 940 more. Look with find to search them, or with all to list them.");
    expect(fullText(items, true).shown).toHaveLength(1000);
    const wordy = items.map((one) => ({ ...one, name: "x".repeat(200) }));
    expect(fullText(wordy).text.length).toBeLessThan(2_400);
    expect(fullText(wordy, true).text.length).toBeLessThan(40_200);
  });

  it("tells only what is new, different or gone", () => {
    const before = new Map([1, 2, 3, 4, 5].map((ref) => [ref, lineOf(item(ref))]));
    const { text } = changesText(before, [item(1), item(2, { name: "New" }), item(6)]);
    expect(text.split("\n")).toEqual(['2 button "New"', '6 button "Button 6"', "gone: 3-5"]);
    expect(changesText(before, [1, 2, 3, 4, 5].map((ref) => item(ref))).text).toBe("Nothing changed.");
    expect(ranges([9, 1, 2, 3, 7])).toBe("1-3, 7, 9");
  });
});

describe("keys", () => {
  it("allows named keys and single characters, but no shortcut that could paste the clipboard", () => {
    expect(parseKey("Enter")).toMatchObject({ keyCode: 13, shift: false });
    expect(parseKey("Shift+Tab")).toMatchObject({ key: "Tab", shift: true });
    expect(parseKey("ü")).toMatchObject({ text: "ü" });
    for (const key of ["Control+V", "Ctrl+v", "Meta+V", "F12", "toString", "Shift+a", ""]) expect(parseKey(key)).toBeUndefined();
  });

  it("lets the user type anything, with AltGr too, and edit, but not use the browser's own shortcuts", () => {
    const key = (name: string, modifiers = 0) => userKey({ kind: "key", action: "down", key: name, code: "", keyCode: 0, modifiers, repeat: false });
    expect(key("ü")).toMatchObject({ text: "ü" });
    expect(key("@", 3)).toMatchObject({ text: "@", key: { modifiers: 0 } });
    expect(key("Enter")).toMatchObject({ text: "\r" });
    expect(key("a", 2)).toMatchObject({ command: "selectAll" });
    expect(key("Z", 2 | 8)).toMatchObject({ command: "redo" });
    expect(key("ArrowLeft", 2)).toMatchObject({ key: { modifiers: 2 } });
    for (const other of ["v", "c", "t", "w"]) expect(key(other, 2)).toBeUndefined();
    expect(key("F12")).toBeUndefined();
  });
});

it("introduces itself as the browser it is, in the version that runs", () => {
  const says = (product: string, userAgent: string): string => plainUserAgent({ product, userAgent });
  expect(says("Chrome/150.0.1.2", "Mozilla/5.0 (Windows NT 10.0) HeadlessChrome/150.0.0.0 Safari/537.36")).toBe("Mozilla/5.0 (Windows NT 10.0) Chrome/150.0.0.0 Safari/537.36");
  // Kept from before an update.
  expect(says("Edg/151.0.1.2", "Mozilla/5.0 Chrome/150.0.0.0 Safari/537.36 Edg/150.0.0.0")).toBe("Mozilla/5.0 Chrome/151.0.0.0 Safari/537.36 Edg/151.0.0.0");
});
