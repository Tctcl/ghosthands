import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  OwnBrowsersView,
  connectBrowserGuide,
  connectBrowserState,
  formatCodeTimeLeft,
  initialConnectBrowser,
  type OwnBrowsersViewProps,
} from "./OwnBrowsersCard";

const baseProps: OwnBrowsersViewProps = {
  enabled: true,
  port: 47110,
  browsers: [],
  code: undefined,
  expired: false,
  now: 1_000_000,
  confirming: undefined,
  busy: undefined,
  error: undefined,
  onCode: () => undefined,
  onCancelCode: () => undefined,
  onConfirm: () => undefined,
  onForget: () => undefined,
  onOpenFolder: () => undefined,
};

const chrome = {
  id: "11111111-1111-4111-8111-111111111111",
  browser: "chrome",
  created: "2026-12-30T10:00:00.000Z",
  connected: true,
  tabs: 2,
} as const;

function view(overrides: Partial<OwnBrowsersViewProps>): string {
  return renderToStaticMarkup(createElement(OwnBrowsersView, { ...baseProps, ...overrides }));
}

describe("OwnBrowsersView", () => {
  it("is hidden when own browsers are not enabled", () => {
    expect(view({ enabled: false })).toBe("");
  });

  it("explains own browsers, shows how to load the extension and offers the code", () => {
    const html = view({});
    expect(html).toContain("Your own browsers");
    expect(html).toContain(
      "Agents can use tabs in your own browser that you hand over, with your sign-ins. They never see other tabs.",
    );
    expect(html).toContain("Chrome or Edge");
    expect(html).toContain("chrome://extensions (edge://extensions)");
    expect(html).toContain("Load unpacked");
    expect(html).toContain("Firefox");
    expect(html).toContain("about:debugging#/runtime/this-firefox");
    expect(html).toContain("Load Temporary Add-on");
    expect(html).toContain("Firefox forgets it when it closes, until the extension is signed.");
    expect(html.match(/Open the extension&#x27;s folder/g)).toHaveLength(2);
    expect(html).toContain("started debugging this browser");
    expect(html).toContain("Cancel there takes every tab back.");
    expect(html).toContain("Show the code");
    expect(html).not.toContain("Connect a browser");
    expect(html).not.toContain("47110");
  });

  it("shows the port when Ghosthands doesn't use the default one", () => {
    const html = view({ port: 47111 });
    expect(html).toContain("Ghosthands uses port 47111.");
    expect(html).toContain("Set the same port in the extension before you pair.");
  });

  it("lists paired browsers with their name and state", () => {
    const html = view({
      browsers: [
        chrome,
        { ...chrome, id: "22222222-2222-4222-8222-222222222222", browser: "firefox", connected: false, tabs: 0 },
        { ...chrome, id: "33333333-3333-4333-8333-333333333333", browser: "edge", tabs: 1 },
      ],
    });
    expect(html).toContain("Chrome");
    expect(html).toContain("Connected, 2 tabs handed over");
    expect(html).toContain("Firefox");
    expect(html).toContain("Not connected");
    expect(html).toContain("Connected, 1 tab handed over");
    expect(html.match(/<button[^>]*>Remove<\/button>/g)).toHaveLength(3);
    expect(html).toContain("Open a page, click the Ghosthands icon, then choose &quot;Hand this tab to agents&quot;.");
  });

  it("asks before removing a browser and says what happens to its extension", () => {
    const html = view({ browsers: [chrome], confirming: chrome.id });
    expect(html).toContain("Remove Chrome? Its extension can&#x27;t connect until you pair it again.");
    expect(html).toContain("Cancel");
    expect(html).toContain("btn xs danger");
  });

  it("shows the code large and the time left", () => {
    const html = view({
      code: { code: "ABCD-EFGH-JKLM", until: baseProps.now + 119_000 },
    });
    expect(html).toContain("Type this code in the extension:");
    expect(html).toContain("own-browser-code-value");
    expect(html).toContain("ABCD-EFGH-JKLM");
    expect(html).toContain("1:59 left");
    expect(html).toContain("Cancel");
    expect(html).not.toContain("Show the code");
  });

  it("offers the code again when its time is over", () => {
    const html = view({ expired: true });
    expect(html).toContain("The code has ended. Get a new one to connect a browser.");
    expect(html).toContain("Show the code");
    expect(html).not.toContain("Connect a browser");
  });

  it("treats a code past its time as over even before the timer clears it", () => {
    const html = view({ code: { code: "ABCD-EFGH-JKLM", until: baseProps.now - 1 } });
    expect(html).not.toContain("ABCD-EFGH-JKLM");
    expect(html).toContain("Show the code");
  });

  it("shows the hand-over instructions only once a browser is connected", () => {
    const disconnected = renderToStaticMarkup(
      createElement(OwnBrowsersView, {
        ...baseProps,
        browsers: [{ ...chrome, connected: false, tabs: 0 }],
      }),
    );
    expect(disconnected).toContain("Not connected");
    expect(disconnected).not.toContain("Hand this tab to agents");
    const connected = renderToStaticMarkup(createElement(OwnBrowsersView, { ...baseProps, browsers: [chrome] }));
    expect(connected).toContain("Hand this tab to agents");
    expect(connected).toContain('<h3 class="label">Your own browsers</h3>');
  });

  it("shows errors with role alert", () => {
    const html = view({ error: "Not allowed." });
    expect(html).toContain('role="alert"');
    expect(html).toContain("Not allowed.");
  });

  it("folds Chrome, Edge and Firefox steps in Connect except for the browser being connected", () => {
    const firefox = { ...chrome, id: "22222222-2222-4222-8222-222222222222", browser: "firefox", connected: true, tabs: 0 } as const;
    const html = view({ connect: true, browsers: [firefox] });
    expect(html).toContain("Chrome");
    expect(html).toContain("Edge");
    expect(html).toContain("Firefox");
    expect(html).toContain("about:debugging#/runtime/this-firefox");
    expect(html).not.toContain("chrome://extensions");
    expect(html).not.toContain("edge://extensions");
    expect(html).toContain('aria-expanded="true"');
    expect(html.match(/aria-expanded="false"/g)?.length).toBe(2);

    const chromeHtml = view({ connect: true, browsers: [chrome] });
    expect(chromeHtml).toContain("chrome://extensions");
    expect(chromeHtml).not.toContain("edge://extensions");
    expect(chromeHtml).not.toContain("about:debugging#/runtime/this-firefox");
  });

  it("picks the connected browser to show first and states each browser's state", () => {
    const edge = { ...chrome, id: "33333333-3333-4333-8333-333333333333", browser: "edge", connected: false, tabs: 0 } as const;
    const firefox = { ...chrome, id: "22222222-2222-4222-8222-222222222222", browser: "firefox", connected: true, tabs: 1 } as const;
    expect(initialConnectBrowser([])).toBe("chrome");
    expect(initialConnectBrowser([edge])).toBe("edge");
    expect(initialConnectBrowser([edge, firefox])).toBe("firefox");
    expect(connectBrowserState("firefox", [edge, firefox])).toBe("Connected, 1 tab handed over");
    expect(connectBrowserState("edge", [edge, firefox])).toBe("Not connected");
    expect(connectBrowserState("chrome", [edge, firefox])).toBe("Not paired");
    expect(connectBrowserGuide("chrome").steps[0]).toContain("chrome://extensions");
    expect(connectBrowserGuide("edge").steps[0]).toContain("edge://extensions");
    expect(connectBrowserGuide("firefox").steps[0]).toContain("about:debugging");
  });
});

describe("formatCodeTimeLeft", () => {
  it("rounds up and never goes below zero", () => {
    expect(formatCodeTimeLeft(1_000_000 + 120_000, 1_000_000)).toBe("2:00 left");
    expect(formatCodeTimeLeft(1_000_001, 1_000_000)).toBe("0:01 left");
    expect(formatCodeTimeLeft(999_000, 1_000_000)).toBe("0:00 left");
  });
});
