import { FIELDS } from "./snapshot.js";

/** How long a step waits for the element it names. */
export const NAMED_MS = 5_000;
const CLICKABLE = new Set([
  ...FIELDS,
  "button", "link", "checkbox", "radio", "switch", "slider", "tab", "option", "listbox", "treeitem",
  "menuitem", "menuitemcheckbox", "menuitemradio", "DisclosureTriangle", "PopUpButton",
]);
const CHOICES = new Set(["combobox", "listbox", "PopUpButton"]);
const MAX_LISTED = 5;

/** How long an element has to stay the same on a page that is still coming. */
const STEADY_MS = 200;

/** A page may give itself a new address right before it leaves. Only after this long without leaving it counts as staying. */
export const ADDRESS_MS = 400;

/**
 * Whether a named element may be used before its page is complete, as big shops send theirs in pieces. Only with its
 * whole name, and only for a step that leads to another page: there a click that came too early is noticed.
 */
export class Early {
  private ref: number | undefined;
  private since = 0;

  constructor(private readonly leads: boolean) {}

  ready(found: { readonly item: { readonly ref: number }; readonly whole: boolean }, now = Date.now()): boolean {
    if (!this.leads || !found.whole) return false;
    if (found.item.ref !== this.ref) {
      this.ref = found.item.ref;
      this.since = now;
    }
    return now - this.since >= STEADY_MS;
  }
}

const plain = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase();

export type Picked<T> = { readonly item: T; readonly whole: boolean } | { readonly several: readonly string[] };

/**
 * The one element an agent means by a name. The whole name wins over a part of it. Several are never guessed between,
 * except links with the same name, such as a product's picture and its title.
 */
export function pickNamed<T extends { readonly role: string; readonly name: string }>(items: readonly T[], what: "click" | "fill" | "select", name: string): Picked<T> | undefined {
  const roles = what === "fill" ? FIELDS : what === "select" ? CHOICES : CLICKABLE;
  const wanted = plain(name);
  const usable = wanted === "" ? [] : items.filter((item) => roles.has(item.role));
  const whole = usable.filter((item) => plain(item.name) === wanted);
  const found = whole.length > 0 ? whole : usable.filter((item) => plain(item.name).includes(wanted));
  const [first] = found;
  if (first === undefined) return undefined;
  if (found.length === 1 || found.every((item) => item.role === "link" && item.name === first.name)) return { item: first, whole: whole.length > 0 };
  return { several: found.slice(0, MAX_LISTED).map((item) => `${item.role} ${JSON.stringify(item.name.slice(0, 80))}`) };
}

export const missingText = (name: string): string => `Nothing to use is called ${JSON.stringify(name.slice(0, 80))} here. Look at the new state.`;
export const severalText = (name: string, several: readonly string[]): string =>
  `Several match ${JSON.stringify(name.slice(0, 80))}, so none was used: ${several.join(", ")}. Say more of the name, or use the number.`;
export const STAYED = "The page didn't change, so the rest was not done.";
