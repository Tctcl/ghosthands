/** Hosts where handing a tab to an agent could let the agent change the browser or its extensions. */
export const BLOCKED_HOSTS: ReadonlySet<string> = new Set([
  "chromewebstore.google.com",
  "chrome.google.com",
  "microsoftedge.microsoft.com",
  "addons.mozilla.org",
  "addons.opera.com",
]);

/** Why a tab can't be handed over, or undefined when it can. */
export function handoverRefusal(address: string | undefined): string | undefined {
  if (address === undefined || address === "") return "This tab has no page to hand over yet. Open an http or https page first.";
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return "Only http and https pages can be handed over.";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "Only http and https pages can be handed over.";
  const host = url.hostname.replace(/\.$/, "").toLowerCase();
  if (BLOCKED_HOSTS.has(host)) return "Web store pages can't be handed over.";
  return undefined;
}

/** A blank tab that Ghosthands itself opened may start at about:blank before the app navigates it. */
export const isEmptyPage = (address: string | undefined): boolean => address === undefined || address === "" || address === "about:blank";

export function handedTabRefusal(address: string | undefined, openedByAgent: boolean): string | undefined {
  if (openedByAgent && isEmptyPage(address)) return undefined;
  return handoverRefusal(address);
}

/** Only http/https addresses and not a web store may be navigated to by an agent. */
export function navigationRefusal(address: unknown): string | undefined {
  if (typeof address !== "string") return "Page.navigate needs an address.";
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return "Only http and https addresses can be opened.";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "Only http and https addresses can be opened.";
  const host = url.hostname.replace(/\.$/, "").toLowerCase();
  if (BLOCKED_HOSTS.has(host)) return "The web store can't be opened by agents.";
  return undefined;
}
