import type { HandedTab } from "../../shared/extension-protocol.js";
import type { OwnView } from "../drivers/browser/launch.js";
import type { ConnectedBrowser } from "./link.js";

/** As --agent-1 to --agent-4 in the window's styles. */
const COLORS = ["#7cf2c4", "#ffc65c", "#ff8fb8", "#7cc8ff"] as const;

/** How the user sees a tab of their own browser. */
export function ownPlace(browser: ConnectedBrowser, tab: number, now: () => HandedTab | undefined): OwnView {
  return {
    kind: browser.kind,
    size: () => ({ width: now()?.width ?? 1280, height: now()?.height ?? 800 }),
    visible: () => browser.open && now()?.visible === true,
    show: () => browser.ask({ kind: "show", tab }),
    cursor: (at, label, slot) => {
      const color = COLORS[(slot - 1) % COLORS.length] ?? COLORS[0];
      void browser.ask({ kind: "cursor", tab, ...(at === undefined ? {} : { at }), label, color }).catch(() => undefined);
    },
    onUser: (listener) => {
      const stop = browser.onEvent((event) => {
        if (event.kind === "user" && event.tab === tab) listener();
        if (event.kind === "detached" && event.tab === tab) stop();
      });
    },
  };
}
