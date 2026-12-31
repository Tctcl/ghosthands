import { z } from "zod";
import type { CursorLook } from "./cursors.js";
import type { ReadWhat } from "./extract/types.js";

/**
 * What Ghosthands and its browser extension say to each other, as JSON over a WebSocket on 127.0.0.1.
 *
 * Neither side trusts the port: another program could listen there, or connect. After pairing both know a secret and
 * prove it with HMAC-SHA-256 over random values, so the secret itself is never sent again.
 *
 *   app        -> { kind: "hello", nonce }
 *   extension  -> { kind: "prove", id, nonce, proof }    proof  = HMAC(secret, "extension:" + app nonce + ":" + own nonce)
 *   app        -> { kind: "welcome", proof }             proof  = HMAC(secret, "app:" + extension nonce + ":" + app nonce)
 *
 * The first time, the user types the code that Ghosthands shows into the extension. The code is short, so it is never
 * sent. Both derive a key from it (PBKDF2-SHA-256, 600,000 rounds, salt = both nonces) and use it as the secret above
 * with { kind: "pair", ... } instead of "prove". The welcome then holds the real secret, encrypted with AES-GCM under
 * a second key derived the same way with "wrap:" in front of the salt. A code works once, for two minutes, and three
 * wrong tries end it.
 *
 * The extension only ever offers tabs the user handed over, or that Ghosthands opened. It enforces this itself.
 */
export const EXTENSION_PATH = "/extension";
export const EXTENSION_VERSION = 1;

const nonce = z.string().regex(/^[0-9a-f]{64}$/);
const proof = z.string().regex(/^[0-9a-f]{64}$/);
const tab = z.number().int().nonnegative();
export const browserKindSchema = z.enum(["chrome", "edge", "firefox"]);
export type BrowserKind = z.infer<typeof browserKindSchema>;

/** A tab the user handed over. */
export const handedTabSchema = z
  .object({
    tab,
    address: z.string().max(4_000),
    title: z.string().max(500),
    /** The user sees it: active in its window, and the window isn't minimised. */
    visible: z.boolean(),
    width: z.number().int().positive().max(20_000),
    height: z.number().int().positive().max(20_000),
  })
  .strict();
export type HandedTab = z.infer<typeof handedTabSchema>;

/** Before the proof only these are accepted, and nothing else is answered. */
export const extensionHandshakeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("prove"), version: z.literal(EXTENSION_VERSION), browser: browserKindSchema, id: z.uuid(), nonce, proof }).strict(),
  z.object({ kind: z.literal("pair"), version: z.literal(EXTENSION_VERSION), browser: browserKindSchema, nonce, proof }).strict(),
]);
export type ExtensionHandshake = z.infer<typeof extensionHandshakeSchema>;

export type AppHandshake =
  | { readonly kind: "hello"; readonly version: number; readonly nonce: string }
  | { readonly kind: "welcome"; readonly proof: string; readonly paired?: { readonly id: string; readonly iv: string; readonly secret: string } }
  | { readonly kind: "refused"; readonly message: string };

/** What the extension sends once both sides are proven. */
export const fromExtensionSchema = z.discriminatedUnion("kind", [
  /** Every handed-over tab, whenever one is added, changes or goes. */
  z.object({ kind: z.literal("tabs"), tabs: z.array(handedTabSchema).max(50) }).strict(),
  z.object({ kind: z.literal("answer"), id: z.number().int(), result: z.unknown() }).strict(),
  z.object({ kind: z.literal("error"), id: z.number().int(), message: z.string().max(1_000), /** Nobody knows whether it ran. */ lost: z.boolean().optional(), /** Firefox: the page or element isn't the one that was asked for. Nothing was done. */ stale: z.boolean().optional() }).strict(),
  /** Chrome and Edge: an event of the debugger. */
  z.object({ kind: z.literal("event"), tab, method: z.string().max(100), params: z.record(z.string(), z.unknown()), sessionId: z.string().max(100).optional() }).strict(),
  /** The user pressed "Cancel" in Chrome's bar, or took the tab back. */
  z.object({ kind: z.literal("detached"), tab }).strict(),
  /** The user clicked or typed in a handed-over tab. Never says what. At most one in 200 ms. */
  z.object({ kind: z.literal("user"), tab }).strict(),
  z.object({ kind: z.literal("alive") }).strict(),
]);
export type FromExtension = z.infer<typeof fromExtensionSchema>;

/** What Ghosthands asks for. Each gets one answer or error with its id. */
export type ToExtension =
  /** Opens a tab for an agent, handed over from the start and in the group "Ghosthands". Answers with a HandedTab. */
  | { readonly kind: "open"; readonly id: number }
  /** Closes a tab. Only one that Ghosthands opened; others are only given back. */
  | { readonly kind: "close"; readonly id: number; readonly tab: number }
  /** Shows the tab and its window. */
  | { readonly kind: "show"; readonly id: number; readonly tab: number }
  /** Gives the tab back to the user: detaches, and takes it out of the group. */
  | { readonly kind: "release"; readonly id: number; readonly tab: number }
  /** Chrome and Edge: one command of the DevTools protocol, only from CDP_METHODS. */
  | { readonly kind: "cdp"; readonly id: number; readonly tab: number; readonly method: string; readonly params: Readonly<Record<string, unknown>>; readonly sessionId?: string }
  /** Firefox: runs in the page's content script. */
  | { readonly kind: "page"; readonly id: number; readonly tab: number; readonly ask: PageAsk }
  /** Firefox: opens an http or https address in the tab, or goes back without one. */
  | { readonly kind: "go"; readonly id: number; readonly tab: number; readonly address?: string }
  /** Firefox: a JPEG of the visible part, only while the tab is visible. Answers with { jpeg } in base64. */
  | { readonly kind: "picture"; readonly id: number; readonly tab: number }
  /** The cursor of an agent in the page, for the user. Without a place it goes away. */
  | { readonly kind: "cursor"; readonly id: number; readonly tab: number; readonly at?: { readonly x: number; readonly y: number }; readonly label: string; readonly color: string; readonly look?: CursorLook };

/** The extension refuses everything else, so a mistake in the app can't read cookies or reach other targets. */
export const CDP_METHODS: ReadonlySet<string> = new Set([
  "Accessibility.getFullAXTree", "Accessibility.getPartialAXTree",
  "DOM.describeNode", "DOM.getBoxModel", "DOM.getContentQuads", "DOM.getFrameOwner", "DOM.getNodeForLocation", "DOM.resolveNode",
  "DOM.scrollIntoViewIfNeeded", "DOM.setFileInputFiles",
  "Input.dispatchKeyEvent", "Input.dispatchMouseEvent", "Input.insertText",
  "Log.enable",
  "Network.enable",
  "Page.captureScreenshot", "Page.createIsolatedWorld", "Page.enable", "Page.getFrameTree", "Page.getLayoutMetrics", "Page.getNavigationHistory",
  "Page.handleJavaScriptDialog", "Page.navigate", "Page.navigateToHistoryEntry", "Page.setInterceptFileChooserDialog",
  "Runtime.callFunctionOn", "Runtime.enable", "Runtime.evaluate",
  "Target.setAutoAttach",
]);

/** One element, as Firefox's content script finds it. `key` stays the same while the element lives. */
export const pageNodeSchema = z
  .object({
    key: z.number().int().positive(),
    /** ARIA roles, as Chrome names them: "button", "link", "textbox", "checkbox", "combobox", "heading", "StaticText"... */
    role: z.string().max(60),
    name: z.string().max(2_000),
    /** Never sent for a secret field. */
    value: z.string().max(2_000).optional(),
    /** How long the value really is, when it was cut. Never for a secret field. Older extensions leave it out. */
    length: z.number().int().nonnegative().optional(),
    secret: z.boolean().optional(),
    /** A secret field that shows what is in it, so no picture may be taken. */
    exposed: z.boolean().optional(),
    /** Where a link leads. Older extensions leave it out. */
    address: z.string().max(4_000).optional(),
    states: z.array(z.string().max(40)).max(12),
  })
  .strict();
export type PageNode = z.infer<typeof pageNodeSchema>;

export const pageViewSchema = z
  .object({
    /** Random, new for every document. */
    document: z.string().max(60),
    /** From the page itself, so it always belongs to this document. */
    address: z.string().max(4_000),
    /** Counts changes that matter, not styles. */
    changes: z.number().int().nonnegative(),
    loading: z.boolean(),
    /** The page is on its way to another one, which may take a while to answer. */
    leaving: z.boolean().optional(),
    title: z.string().max(500),
    nodes: z.array(pageNodeSchema).max(20_000),
  })
  .strict();
export type PageView = z.infer<typeof pageViewSchema>;

export type PageAsk =
  /** Answers with a PageView. */
  | { readonly do: "look" }
  /** Runs the pure extractor over the page and answers with an ExtractedPage. */
  | { readonly do: "extract"; readonly what?: ReadWhat; readonly find?: string; readonly quick?: boolean }
  /** Answers with { document, address, changes, loading, leaving }. */
  | { readonly do: "state" }
  /** Scrolls to the element. Answers with { node, x, y, reachable, around, scrolled }: read fresh, `reachable` false when something covers it. */
  | { readonly do: "check"; readonly document: string; readonly key: number }
  /** These check once more that the element is the same, has this role and name, and is reachable. Otherwise they do nothing and fail with "stale". */
  | { readonly do: "click"; readonly document: string; readonly key: number; readonly role: string; readonly name: string }
  | { readonly do: "fill"; readonly document: string; readonly key: number; readonly role: string; readonly name: string; readonly text: string }
  | { readonly do: "select"; readonly document: string; readonly key: number; readonly role: string; readonly name: string; readonly option: string }
  | { readonly do: "press"; readonly document: string; readonly key: string; readonly shift: boolean }
  | { readonly do: "scroll"; readonly document: string; readonly key?: number; readonly x: number; readonly y: number };
