import type { OpenBrowser } from "../../shared/browsers.js";
import type { OpenApp } from "../../shared/desktops.js";
import { browserLabel } from "./browserLabel";
import { appScreenRef, browserScreenRef, type ScreenRef } from "./canvas/screens";
import { kindIcon } from "./deviceKind";
import type { IconName } from "./Icons";

/** One open browser or app in the left dock, with the same shape as a phone button. */
export interface SessionRailItem {
  readonly deviceKey: string;
  readonly screenId: string;
  readonly screen: ScreenRef;
  readonly kind: "browser" | "app";
  readonly icon: IconName;
  readonly name: string;
  readonly subtitle: string;
  readonly state: "ready" | "warn";
  readonly title: string;
  readonly ariaLabel: string;
}

/** The open browsers and apps, newest state included, as the dock shows them. */
export function sessionRailItems(
  browsers: readonly OpenBrowser[],
  apps: readonly OpenApp[],
): SessionRailItem[] {
  const browserItems = browsers.map((browser): SessionRailItem => {
    const label = browserLabel(browser, browsers);
    const subtitle =
      browser.own !== undefined
        ? `In your ${browser.own === "edge" ? "Edge" : browser.own === "firefox" ? "Firefox" : "Chrome"}`
        : browser.session !== undefined
          ? `Saved session: ${browser.session}`
          : "";
    const needsAnswer = browser.dialog !== undefined;
    const stateText = needsAnswer
      ? "waiting for your answer"
      : browser.yours !== undefined
        ? "you have control"
        : "open";
    return {
      deviceKey: browser.id,
      screenId: browserScreenRef(browser).id,
      screen: browserScreenRef(browser),
      kind: "browser",
      icon: kindIcon("browser"),
      name: label.display,
      subtitle,
      state: needsAnswer ? "warn" : "ready",
      title: subtitle === "" ? label.tooltip : `${label.tooltip} · ${subtitle}`,
      ariaLabel: `${label.display}, ${subtitle === "" ? label.tooltip : subtitle}, ${stateText}`,
    };
  });
  const appItems = apps.map((app): SessionRailItem => {
    const subtitle = app.title === "" ? `${app.agentName} is using it` : app.title;
    return {
      deviceKey: app.id,
      screenId: appScreenRef(app).id,
      screen: appScreenRef(app),
      kind: "app",
      icon: kindIcon("app"),
      name: app.name,
      subtitle,
      state: "ready",
      title: `${app.name} · ${subtitle}`,
      ariaLabel: `${app.name}, ${subtitle}, open`,
    };
  });
  return [...browserItems, ...appItems];
}
