import { useMemo, useState, useEffect } from "react";
import type { OpenBrowser } from "../../shared/browsers.js";
import type { OpenApp } from "../../shared/desktops.js";
import { sessionRailItems, type SessionRailItem } from "./sessionRail";

/** Keeps the list of open browsers and apps current for the left dock. */
export function useSessionRail(): readonly SessionRailItem[] {
  const [browsers, setBrowsers] = useState<ReadonlyMap<string, OpenBrowser>>(new Map());
  const [apps, setApps] = useState<ReadonlyMap<string, OpenApp>>(new Map());

  useEffect(() => {
    let active = true;
    const stopBrowsers = window.ghosthands.onBrowsersEvent((event) => {
      if (event.kind === "open" || event.kind === "changed") {
        setBrowsers((current) => new Map(current).set(event.browser.id, event.browser));
      } else if (event.kind === "closed") {
        setBrowsers((current) => {
          if (!current.has(event.id)) return current;
          const next = new Map(current);
          next.delete(event.id);
          return next;
        });
      }
    });
    const stopApps = window.ghosthands.onAppsEvent((event) => {
      if (event.kind === "open" || event.kind === "changed") {
        setApps((current) => new Map(current).set(event.app.id, event.app));
      } else if (event.kind === "closed") {
        setApps((current) => {
          if (!current.has(event.id)) return current;
          const next = new Map(current);
          next.delete(event.id);
          return next;
        });
      }
    });
    void window.ghosthands.browsersList().then(
      (list) => {
        if (active) setBrowsers(new Map(list.map((browser) => [browser.id, browser])));
      },
      () => undefined,
    );
    void window.ghosthands.appsList().then(
      (list) => {
        if (active) setApps(new Map(list.map((app) => [app.id, app])));
      },
      () => undefined,
    );
    return () => {
      active = false;
      stopBrowsers();
      stopApps();
    };
  }, []);

  return useMemo(() => sessionRailItems([...browsers.values()], [...apps.values()]), [browsers, apps]);
}
