import { describe, expect, it } from "vitest";
import type { UiNode } from "../ui-tree.js";
import { riskyFocus, riskyTapAt, sendButton } from "./risky.js";

const node = (text: string, bounds: readonly [number, number, number, number], more: Partial<UiNode> = {}): UiNode => ({
  text,
  description: "",
  resourceId: "",
  className: "android.widget.Button",
  packageName: "com.shop",
  clickable: true,
  scrollable: false,
  focused: false,
  checked: undefined,
  enabled: true,
  visibleToUser: true,
  bounds: { left: bounds[0], top: bounds[1], right: bounds[2], bottom: bounds[3] },
  ...more,
});
const page = node("", [0, 0, 1000, 2000], { clickable: false, className: "android.widget.FrameLayout" });
const words = (text: string, top: number): UiNode => node(text, [50, top, 950, top + 50], { clickable: false, className: "android.widget.TextView" });
const BUTTON = [100, 1000, 900, 1100] as const;
const AT = { x: 500, y: 1050 };
const kindOf = (label: string, ...around: readonly UiNode[]) => riskyTapAt([page, ...around, node(label, BUTTON)], AT)?.kind;

describe("riskyTapAt", () => {
  it.each([
    "Buy now",
    "BUY",
    "1-tap buy",
    "Buy for €4.99",
    "Pay $12.50",
    "Pay with PayPal",
    "Place your order",
    "Confirm purchase",
    "Send money",
    "Subscribe for $9.99",
    "Kaufen",
    "Jetzt kaufen",
    "Zahlungspflichtig bestellen",
    "Jetzt mit PayPal bezahlen",
    "4,99 € bezahlen",
    "Payer maintenant",
    "Comprar ahora",
  ])("asks before spending money: %s", (label) => {
    expect(kindOf(label)).toBe("buy");
  });

  it.each(["Delete account", "Permanently delete my account", "Delete your Google account", "Konto löschen", "Instagram-Konto endgültig löschen", "Supprimer mon compte", "Eliminar cuenta"])(
    "asks before deleting an account: %s",
    (label) => {
      expect(kindOf(label)).toBe("delete_account");
    },
  );

  it.each(["Erase all data (factory reset)", "Factory reset", "Alle Daten löschen (Auf Werkseinstellungen zurücksetzen)"])("asks before erasing the phone: %s", (label) => {
    expect(kindOf(label)).toBe("erase");
  });

  it.each([
    ["delete_many", "Delete 12 items"],
    ["delete_many", "Delete all"],
    ["delete_many", "Empty trash"],
    ["delete_many", "Clear storage"],
    ["delete_many", "Papierkorb leeren"],
    ["delete_many", "Alle Nachrichten löschen"],
    ["security", "Change password"],
    ["security", "Turn off 2-Step Verification"],
    ["security", "Remove screen lock"],
    ["security", "Passwort ändern"],
    ["security", "Sign out of all devices"],
    ["post", "Post"],
    ["post", "Tweet"],
    ["post", "Veröffentlichen"],
    ["message", "Send"],
    ["message", "Send encrypted message"],
    ["message", "Nachricht senden"],
    ["message", "Envoyer"],
  ])("asks before %s: %s", (kind, label) => {
    expect(kindOf(label)).toBe(kind);
  });

  it("looks at the screen when Delete is about many things, or Share is about a new post", () => {
    expect(kindOf("Delete", words("Delete 12 photos?", 500))).toBe("delete_many");
    expect(kindOf("Löschen", words("Möchtest du 5 Fotos löschen?", 500))).toBe("delete_many");
    expect(kindOf("Delete", words("Delete 1 photo?", 500))).toBeUndefined();
    expect(kindOf("Share", words("New post", 100))).toBe("post");
  });

  it.each([
    "Share",
    "Reply",
    "Posts",
    "New post",
    "Send feedback",
    "Send code",
    "Clear all",
    "Delete 1 item",
    "Remove pin",
    "Save password",
    "Forgot password?",
    "Password",
    "Sign out",
    "Messages",
    "Subscribe",
    "Order",
    "Delete",
    "OK",
    "Continue",
    "Install",
    "Add to cart",
    "€4.99",
    "Buyer protection",
    "Payment methods",
    "Accounts",
    "Remove account",
    "How to buy a house in Portugal",
    "Löschen",
    "Weiter",
    "Kontoeinstellungen",
    "",
  ])("lets ordinary buttons through: %s", (label) => {
    expect(kindOf(label)).toBeUndefined();
  });

  it("looks at the screen when the last button only says Delete", () => {
    expect(kindOf("Delete", words("Delete your account?", 500))).toBe("delete_account");
    expect(kindOf("Löschen", words("Möchtest du dein Konto wirklich löschen?", 500))).toBe("delete_account");
    expect(kindOf("Delete", words("Delete this photo?", 500))).toBeUndefined();
    expect(kindOf("Cancel", words("Delete your account?", 500))).toBeUndefined();
  });

  it("knows the Play Store's payment sheet, where the price stands above the button", () => {
    const sheet = (packageName: string) => [page, words("€9.99/month", 500), node("Subscribe", BUTTON, { packageName })];
    expect(riskyTapAt(sheet("com.android.vending"), AT)).toEqual({ kind: "buy", label: "Subscribe", app: "com.android.vending", y: 1050 });
    expect(riskyTapAt(sheet("com.google.android.youtube"), AT)).toBeUndefined();
  });

  it("reads the words inside a button, and those under the finger in a web page", () => {
    const row = node("", BUTTON);
    expect(riskyTapAt([page, row, node("Buy now", [200, 1020, 600, 1080], { clickable: false })], { x: 850, y: 1050 })?.kind).toBe("buy");
    const web = node("", [0, 0, 1000, 2000], { className: "android.webkit.WebView" });
    const texts = [100, 200, 300, 400, 500].map((top) => words(`Line ${top}`, top));
    const buy = node("Buy now", [200, 1020, 600, 1080], { clickable: false });
    expect(riskyTapAt([web, ...texts, buy], { x: 400, y: 1050 })?.kind).toBe("buy");
    expect(riskyTapAt([web, ...texts, buy], { x: 850, y: 1800 })).toBeUndefined();
  });

  it("ignores hidden and switched off buttons, and text fields", () => {
    for (const more of [{ visibleToUser: false }, { enabled: false }, { className: "android.widget.EditText" }]) {
      expect(riskyTapAt([node("Buy now", BUTTON, more)], AT)).toBeUndefined();
    }
  });

  it("isn't fooled by capitals, extra spaces or invisible characters, and shortens what it shows", () => {
    expect(riskyTapAt([node("  Buy\n\u200b now! ", BUTTON)], AT)).toMatchObject({ kind: "buy", label: "Buy now!" });
    expect(kindOf(`Buy ${"x".repeat(100)}`)).toBeUndefined();
  });

  it("finds what Enter in a chat's field would send", () => {
    const field = node("Hi Anna", [0, 1000, 800, 1100], { focused: true, className: "android.widget.EditText" });
    const send = node("", [850, 1000, 1000, 1100], { description: "Send" });
    expect(riskyFocus([page, field, send])).toMatchObject({ kind: "message", label: "Send" });
    expect(riskyFocus([page, field, node("Search", [850, 1000, 1000, 1100])])).toBeUndefined();
    expect(sendButton(["Attach a file", "Buy now", "Send message"])).toEqual({ kind: "message", label: "Send message" });
  });

  it("checks the button Enter would press", () => {
    expect(riskyFocus([page, node("Buy now", BUTTON, { focused: true })])?.kind).toBe("buy");
    expect(riskyFocus([page, node("Buy now", BUTTON)])).toBeUndefined();
  });
});
