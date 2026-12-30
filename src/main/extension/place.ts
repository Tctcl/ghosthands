import type { HandedTab } from "../../shared/extension-protocol.js";
import { agentColor } from "../../shared/cursor-shape.js";
import type { Point } from "../../shared/geometry.js";
import type { OwnView } from "../drivers/browser/launch.js";
import type { ConnectedBrowser } from "./link.js";

/** How the user sees a tab of their own browser. */
export function ownPlace(browser: ConnectedBrowser, tab: number, now: () => HandedTab | undefined): OwnView {
  let last: Point | undefined;
  return {
    kind: browser.kind,
    size: () => ({ width: now()?.width ?? 1280, height: now()?.height ?? 800 }),
    visible: () => browser.open && now()?.visible === true,
    show: () => browser.ask({ kind: "show", tab }),
    cursor: (at, label, slot, look) => {
      // A step without a place, such as opening an address, leaves the cursor where it is.
      last = at ?? last;
      if (last === undefined) return;
      const color = agentColor(slot);
      void browser
        .ask({
          kind: "cursor",
          tab,
          at: last,
          label,
          color,
          ...(look === undefined ? {} : { look }),
        })
        .catch(() => undefined);
    },
    onUser: (listener) => {
      const stop = browser.onEvent((event) => {
        if (event.kind === "user" && event.tab === tab) listener();
        if (event.kind === "detached" && event.tab === tab) stop();
      });
    },
  };
}
