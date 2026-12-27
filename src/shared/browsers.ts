/** A browser that Ghosthands started for an agent, as the window shows it. */
export interface OpenBrowser {
  /** "browser-1" */
  readonly id: string;
  readonly name: string;
  readonly agentName: string;
  readonly slot: number;
}

export type BrowsersEvent =
  | { readonly kind: "open"; readonly browser: OpenBrowser }
  | { readonly kind: "closed"; readonly id: string }
  /** A JPEG of the page. */
  | { readonly kind: "picture"; readonly id: string; readonly data: Uint8Array };
