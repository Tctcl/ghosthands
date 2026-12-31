import { z } from "zod";
import { browserKindSchema, type BrowserKind } from "./extension-protocol.js";
import type { RiskyKind } from "./levels.js";

export type DialogKind = "alert" | "confirm" | "beforeunload" | "prompt";

/** A question of the page itself. Everything on the page waits until it is answered. */
export interface PageDialog {
  readonly id: string;
  readonly kind: DialogKind;
  /** The page's own words, so it can say anything. */
  readonly message: string;
  /** What a prompt suggests as its answer. */
  readonly suggested?: string;
}

/** The question to the user before an agent answers a dialog of a page. */
export interface DialogQuestion {
  readonly kind: DialogKind;
  readonly message: string;
  /** What the agent wants to enter in a prompt. */
  readonly text?: string;
  /** Set when the action before it, or the dialog itself, looks like one of these. */
  readonly risk?: RiskyKind;
}

/** Mean something else than a saved session, now or later. */
const RESERVED = new Set(["fresh", "mine", "chrome", "edge", "firefox", "chromium"]);

/** The name of a saved session: a browser profile that stays, with what is signed in there. Also a folder name. */
export const sessionNameSchema = z
  .string()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/, "Use 1 to 30 small letters, digits and hyphens, such as work.")
  .refine((name) => !RESERVED.has(name), "This name is reserved. Use another one, such as work.");

/** What an agent can ask for: a tab in the user's own browser, or a saved session. */
export const sessionChoiceSchema = z.union([browserKindSchema, sessionNameSchema]);
export const isOwnBrowser = (session: string): session is BrowserKind => browserKindSchema.safeParse(session).success;

/** Which built extension folder to open. Chrome and Edge use the same one. */
export type ExtensionFolder = "chrome" | "firefox";

/** The user's own browsers with the Ghosthands extension. */
export interface OwnBrowsersState {
  readonly enabled: boolean;
  /** The port of Ghosthands' local server, which the extension connects to. */
  readonly port: number;
  readonly browsers: readonly { readonly id: string; readonly browser: BrowserKind; readonly created: string; readonly connected: boolean; /** Handed over. */ readonly tabs: number }[];
}

/** A code the user types into the extension. It works once, for two minutes. It is a secret. */
export interface OwnBrowsersCode {
  readonly code: string;
  readonly until: number;
}

/** A saved session, as the settings show it. */
export interface SavedSession {
  readonly name: string;
  /** The agent that has it open right now. */
  readonly usedBy?: string;
}

/** One tab of a browser. Only the website is told, because an agent may not be allowed to see the page. */
export interface BrowserTab {
  readonly id: number;
  readonly site: string;
  readonly front: boolean;
}

/** A browser that Ghosthands started for an agent, as the window shows it. */
export interface OpenBrowser {
  /** "browser-1" */
  readonly id: string;
  readonly name: string;
  readonly agentName: string;
  readonly slot: number;
  /** Set for a tab in the user's own browser. It is seen there, so there is no picture here. */
  readonly own?: BrowserKind;
  /** The saved session it uses. Without one it started empty and forgets everything. */
  readonly session?: string;
  /** The website in front, such as "wikipedia.org", when the browser has one. */
  readonly site?: string;
  /** The user uses it right now and its agent waits. "kept" until they hand it back, "now" until a moment after their last input. */
  readonly yours?: "now" | "kept";
  readonly dialog?: PageDialog;
  /** Set when there is more than one. */
  readonly tabs?: readonly BrowserTab[];
}

export type BrowsersEvent =
  | { readonly kind: "open"; readonly browser: OpenBrowser }
  /** Someone else is in control, or a dialog opened or closed. */
  | { readonly kind: "changed"; readonly browser: OpenBrowser }
  | { readonly kind: "closed"; readonly id: string }
  /** A JPEG of the page. */
  | { readonly kind: "picture"; readonly id: string; readonly data: Uint8Array };

const place = { x: z.number().min(0).max(10_000), y: z.number().min(0).max(10_000) };
/** 1 Alt, 2 Ctrl, 4 Cmd, 8 Shift, as the browser counts them. */
const modifiers = z.number().int().min(0).max(15);

/** What the user does in the panel of a browser. Never written down: it can be a password. */
export const browserInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("mouse"), action: z.enum(["down", "move", "up"]), ...place, clicks: z.number().int().min(1).max(3), modifiers }).strict(),
  z.object({ kind: z.literal("wheel"), ...place, dx: z.number().min(-10_000).max(10_000), dy: z.number().min(-10_000).max(10_000) }).strict(),
  z
    .object({
      kind: z.literal("key"),
      action: z.enum(["down", "up"]),
      key: z.string().min(1).max(30),
      code: z.string().max(30),
      keyCode: z.number().int().min(0).max(255),
      modifiers,
      repeat: z.boolean(),
    })
    .strict(),
  /** Letters that took several keys, such as é. */
  z.object({ kind: z.literal("text"), text: z.string().min(1).max(1_000) }).strict(),
  /** The computer's clipboard. Only the main process touches it, and only for the user's own shortcut. */
  z.object({ kind: z.literal("clipboard"), action: z.enum(["copy", "cut", "paste"]) }).strict(),
  z.object({ kind: z.literal("answer"), dialog: z.string().max(20), accept: z.boolean(), text: z.string().max(10_000).optional() }).strict(),
  z.object({ kind: z.literal("tab"), action: z.enum(["show", "close"]), tab: z.number().int().positive() }).strict(),
  /** The panel lost the keyboard: lifts whatever is still down. */
  z.object({ kind: z.literal("release") }).strict(),
]);
export type BrowserInput = z.infer<typeof browserInputSchema>;
