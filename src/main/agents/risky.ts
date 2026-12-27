import type { RiskyKind } from "../../shared/agents.js";
import type { Point } from "../../shared/geometry.js";
import type { UiNode } from "../ui-tree.js";

/** A button that spends money or deletes something for good, as far as its words tell. */
export interface RiskyTap {
  readonly kind: RiskyKind;
  /** The words on the button, as the phone shows them. */
  readonly label: string;
  /** The app's package name. */
  readonly app: string;
  /** How far down the button is, in the phone's own pixels. */
  readonly y: number;
}

const PLAY_STORE = "com.android.vending";
const MAX_BUTTON = 60;
const MAX_SHOWN = 60;
/** An area with more texts than this is a page or a list, not a button. */
const MAX_TEXTS = 4;

const CURRENCY = "(?:[$€£¥₹]|usd|eur|gbp|chf)";
const PRICE = new RegExp(`${CURRENCY}\\s?\\d[\\d.,]*|\\d[\\d.,]*\\s?${CURRENCY}`, "u");

// A short list on purpose: whole buttons in English, German, French and Spanish. "Order" or "Subscribe" alone
// are left out, because they are far more often a sort order or a free channel.
const BUY = new RegExp(
  `^(?:${[
    "(?:1|one)-(?:tap|click) buy",
    "buy(?: it)?(?: now)?(?: with .+)?",
    "purchase(?: now)?",
    "(?:confirm|complete) (?:your )?(?:purchase|payment|order|transfer)",
    "pay(?: now| securely)?(?: with .+)?",
    "(?:confirm|order|agree) (?:and|&) pay",
    "make payment",
    "(?:place|submit) (?:your |my )?order(?: now)?",
    "(?:send|transfer) money",
    "(?:jetzt |sofort )?kaufen",
    "(?:jetzt )?mit .+ (?:kaufen|bezahlen|zahlen)",
    "(?:1|one)-(?:tap|klick)-kauf",
    "(?:kauf|zahlung|bestellung|überweisung) (?:bestätigen|abschließen|abschicken|absenden|aufgeben)",
    "(?:jetzt |sicher )?(?:be)?zahlen",
    "(?:jetzt )?(?:zahlungspflichtig|kostenpflichtig) (?:bestellen|abonnieren|buchen)",
    "geld (?:senden|überweisen)",
    "(?:jetzt )?überweisen",
    "(?:acheter|payer)(?: maintenant)?",
    "(?:confirmer|valider) (?:le paiement|l['’]achat|la commande|et payer)",
    "(?:passer la commande|commander et payer)",
    "(?:comprar|pagar)(?: ahora| ya)?",
    "confirmar (?:el |la )?(?:pago|compra|pedido)",
    "(?:realizar|hacer) (?:el )?pedido",
  ].join("|")})$`,
  "u",
);
/** Harmless words by themselves. Next to a price they start paying. */
const PAY_WITH_PRICE =
  /^(?:subscribe(?: now)?|start (?:free )?trial|continue|confirm|order(?: now)?|(?:jetzt )?(?:abonnieren|bestellen)|abo abschließen|kostenlos testen|weiter|bestätigen|s['’]abonner|continuer|confirmer|suscribirse|continuar|confirmar)$/u;

const DELETE_ACCOUNT =
  /^(?:(?:permanently )?(?:delete|close|erase) (?:(?:my|your|this|the) )?(?:[\p{L}\d-]+ )?account(?: permanently| forever| now)?|(?:(?:mein|dein|ihr|dieses|das) )?(?:[\p{L}\d-]+ )?[\p{L}\d-]*(?:konto|account)(?: endgültig| dauerhaft| unwiderruflich| jetzt)? (?:löschen|schließen)|supprimer (?:définitivement )?(?:(?:mon|votre|le|ce) )?compte(?: définitivement)?|(?:eliminar|borrar) (?:(?:mi|tu|la|esta) )?cuenta(?: definitivamente)?)$/u;
const ERASE =
  /^(?:(?:erase|delete|wipe) (?:all data|everything|phone|tablet|device)|factory (?:data )?reset|reset (?:phone|tablet|device)|(?:alle daten|handy|telefon) löschen|(?:auf )?werkseinstellungen zurücksetzen|(?:handy|telefon|smartphone|tablet) zurücksetzen|(?:effacer|supprimer) toutes les données|borrar todos los datos)(?: \(.+\))?$/u;

/** The last button of a deletion often says no more than this. The screen around it says what it deletes. */
const CONFIRMS =
  /^(?:(?:yes, )?(?:delete|erase|reset|close)(?: it| permanently| forever| now)?|confirm|yes|ok|continue|(?:ja, )?(?:endgültig |dauerhaft |jetzt )?löschen|bestätigen|ja|weiter|supprimer|confirmer|oui|continuer|eliminar|borrar|confirmar|sí|continuar)$/u;
const ABOUT_ACCOUNT =
  /\b(?:delet(?:e|ing)|clos(?:e|ing)) (?:[\p{L}\d-]+ ){0,3}account\b|\baccount (?:[\p{L}]+ ){0,4}deleted\b|(?:konto|account)\b.{0,40}(?:löschen|gelöscht)|supprimer .{0,20}compte|(?:eliminar|borrar) .{0,20}cuenta/u;
const ABOUT_ERASING =
  /\b(?:erase|delete|wipe) (?:all|everything)\b.{0,60}\b(?:data|phone|tablet|device|personal information)\b|factory (?:data )?reset|alle daten.{0,60}(?:löschen|gelöscht)|werkseinstellungen/u;

function tidy(text: string): string {
  return text
    .normalize("NFKC")
    .replaceAll(/[\u200B-\u200F\u2060\uFEFF]/gu, "")
    .replaceAll(/\s+/gu, " ")
    .trim();
}

function plain(text: string): string {
  return tidy(text)
    .toLowerCase()
    .replaceAll(/^[\s"'“„»«]+|[\s"'“”»«.!?…›>→]+$/gu, "");
}

function textsOf(node: UiNode): string[] {
  return [node.text, node.description].map(tidy).filter((text) => text !== "");
}

function shown(node: UiNode): boolean {
  return node.visibleToUser && node.bounds.right > node.bounds.left && node.bounds.bottom > node.bounds.top;
}

function area(node: UiNode): number {
  return (node.bounds.right - node.bounds.left) * (node.bounds.bottom - node.bounds.top);
}

function inside(inner: UiNode, outer: UiNode): boolean {
  const [a, b] = [inner.bounds, outer.bounds];
  return a.left >= b.left && a.top >= b.top && a.right <= b.right && a.bottom <= b.bottom;
}

function kindOf(label: string, button: readonly string[], screen: readonly string[], app: string): RiskyKind | undefined {
  const text = plain(label);
  if (text === "" || text.length > MAX_BUTTON) return undefined;
  if (DELETE_ACCOUNT.test(text)) return "delete_account";
  if (ERASE.test(text)) return "erase";
  const priced = button.some((other) => PRICE.test(plain(other)));
  const words = plain(text.replace(PRICE, "").replace(/\s(?:for|für|pour|por|·|-|–|\|)\s*$/u, ""));
  if (BUY.test(words)) return "buy";
  if (PAY_WITH_PRICE.test(words)) {
    // In the Play Store's payment sheet the price stands above the button.
    if (priced || (app === PLAY_STORE && screen.some((other) => PRICE.test(plain(other))))) return "buy";
  }
  if (CONFIRMS.test(text)) {
    const about = screen.map(plain);
    if (about.some((other) => ABOUT_ACCOUNT.test(other))) return "delete_account";
    if (about.some((other) => ABOUT_ERASING.test(other))) return "erase";
  }
  return undefined;
}

function check(button: readonly UiNode[], screen: readonly UiNode[], app: string, y: number): RiskyTap | undefined {
  const texts = button.flatMap(textsOf);
  const around = screen.flatMap(textsOf);
  for (const label of texts) {
    const kind = kindOf(label, texts, around, app);
    if (kind !== undefined) return { kind, label: label.length > MAX_SHOWN ? `${label.slice(0, MAX_SHOWN - 1)}…` : label, app, y };
  }
  return undefined;
}

/**
 * What a tap at this point (in the phone's own pixels) would press, when that spends money or deletes an
 * account or the phone's data. It goes by the words on the button, so it can't know every app's buttons.
 */
export function riskyTapAt(nodes: readonly UiNode[], at: Point): RiskyTap | undefined {
  const screen = nodes.filter(shown);
  const under = screen
    .filter(({ bounds }) => at.x >= bounds.left && at.x < bounds.right && at.y >= bounds.top && at.y < bounds.bottom)
    .toSorted((a, b) => area(a) - area(b));
  const target = under.find((node) => node.clickable) ?? under[0];
  if (target === undefined || !target.enabled || target.className.endsWith("EditText")) return undefined;
  const parts = screen.filter((node) => node !== target && inside(node, target) && textsOf(node).length > 0);
  // The words directly under the finger count too: web pages often don't say what is a button.
  const touched = under.filter((node) => node !== target && textsOf(node).length > 0).slice(0, 1);
  const app = target.packageName;
  return check([target, ...(parts.length <= MAX_TEXTS ? parts : touched)], screen, app, at.y) ?? check(touched, screen, app, at.y);
}

/** The same for the Enter key, which presses the button that has the focus. */
export function riskyFocus(nodes: readonly UiNode[]): RiskyTap | undefined {
  const node = nodes.find((candidate) => candidate.focused && candidate.clickable && shown(candidate));
  if (node === undefined) return undefined;
  return riskyTapAt(nodes, { x: (node.bounds.left + node.bounds.right) / 2, y: (node.bounds.top + node.bounds.bottom) / 2 });
}

/** The same for a button on a website, by its name and the texts near it. */
export function riskyButton(name: string, around: readonly string[]): { readonly kind: RiskyKind; readonly label: string } | undefined {
  const label = tidy(name);
  const kind = kindOf(label, [label], around, "");
  return kind === undefined ? undefined : { kind, label: label.length > MAX_SHOWN ? `${label.slice(0, MAX_SHOWN - 1)}…` : label };
}
