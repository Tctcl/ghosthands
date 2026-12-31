import { describe, expect, it } from "vitest";
import { handedTabRefusal, handoverRefusal, navigationRefusal } from "./validation.js";

describe("handover validation", () => {
  it("allows only http and https pages", () => {
    expect(handoverRefusal("https://example.com/a")).toBeUndefined();
    expect(handoverRefusal("http://127.0.0.1:8080/")).toBeUndefined();
    for (const address of [
      "chrome://settings",
      "chrome-extension://abc/page.html",
      "file:///C:/Windows/win.ini",
      "javascript:alert(1)",
      "about:blank",
      "data:text/html,hi",
      "",
      undefined,
    ]) {
      expect(handoverRefusal(address)).toBeDefined();
    }
  });

  it("refuses the web stores, including a trailing dot", () => {
    for (const address of [
      "https://chromewebstore.google.com/detail/x",
      "https://chrome.google.com/webstore/category",
      "https://microsoftedge.microsoft.com/addons/detail/x",
      "https://addons.mozilla.org/en-US/firefox/",
      "https://chromewebstore.google.com./detail/x",
    ]) {
      expect(handoverRefusal(address)).toContain("store");
    }
  });

  it("lets an agent-opened blank tab wait for its first navigation", () => {
    expect(handedTabRefusal("about:blank", false)).toBeDefined();
    expect(handedTabRefusal("about:blank", true)).toBeUndefined();
    expect(handedTabRefusal("", true)).toBeUndefined();
    expect(handedTabRefusal("file:///tmp/x", true)).toBeDefined();
    expect(handedTabRefusal("https://chromewebstore.google.com/", true)).toBeDefined();
  });

  it("refuses navigations outside http and https and to the web stores", () => {
    expect(navigationRefusal("https://example.com/next")).toBeUndefined();
    expect(navigationRefusal("file:///C:/Windows/win.ini")).toBeDefined();
    expect(navigationRefusal("chrome://settings")).toBeDefined();
    expect(navigationRefusal("https://chromewebstore.google.com/")).toBeDefined();
    expect(navigationRefusal(42)).toBeDefined();
  });
});
