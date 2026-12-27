import { placeOf } from "../../../shared/addresses.js";

/** The web stores can change the browser itself, so they don't even resolve. */
export const BLOCKED_HOSTS = [
  "chromewebstore.google.com",
  "chrome.google.com",
  "microsoftedge.microsoft.com",
  "addons.opera.com",
] as const;

/**
 * This computer and link-local addresses, as the browser's resolver matches them. It covers redirects, frames and
 * scripts too. IPv6 has no brackets there.
 */
export const BLOCKED_PLACES = ["localhost", "*.localhost", "127.*", "0.0.0.0", "169.254.*", "::1", "::", "fe??:*", "::ffff:7f??:*", "::ffff:0:*", "::ffff:a9fe:*"] as const;

/** Services on this computer and link-local ones, such as cloud metadata, often trust whoever can reach them. */
export function blockedPlace(host: string): boolean {
  const place = placeOf(host);
  return place === "this-computer" || place === "link-local";
}

const EMPTY = "about:blank";

function parse(address: string): URL | undefined {
  return URL.canParse(address) ? new URL(address) : undefined;
}

/** A website's name for permissions: the host, with the port when it isn't the usual one. Undefined for an empty page. */
export function siteOf(address: string): string | undefined {
  const url = parse(address);
  return url !== undefined && (url.protocol === "https:" || url.protocol === "http:") ? url.host : undefined;
}

/** Why the address can't be opened, or undefined when it can. Only tests and the benchmark open pages of this computer. */
export function refusedAddress(address: string, thisComputer = false): string | undefined {
  if (address === EMPTY) return undefined;
  const url = parse(address);
  if (url === undefined) return "That isn't a full address. Start it with https://.";
  if (url.protocol !== "https:" && url.protocol !== "http:") return "Only http and https pages can be opened.";
  const host = url.hostname.replace(/\.$/, "");
  if (BLOCKED_HOSTS.some((blocked) => host === blocked)) return "The web store can't be opened by agents.";
  if (!thisComputer && blockedPlace(host)) return "Pages of this computer and link-local addresses can't be opened by agents.";
  if (url.username !== "" || url.password !== "") return "An address with a password in it can't be opened.";
  return undefined;
}

/** What the agent and the log see: without the query, which often holds a key. */
export function shortAddress(address: string): string {
  const url = parse(address);
  return url === undefined || siteOf(address) === undefined ? "empty page" : `${url.host}${url.pathname}`.slice(0, 200);
}
