/** An app on this computer that an agent uses, as the window shows it. */
export interface OpenApp {
  /** "app-1" */
  readonly id: string;
  /** What the program is called, such as "notepad.exe". */
  readonly name: string;
  /** The title of its window in front. */
  readonly title: string;
  /** The agent that used it last. */
  readonly agentName: string;
  readonly slot: number;
}

export type AppsEvent =
  | { readonly kind: "open"; readonly app: OpenApp }
  /** Another agent uses it, or its window has another title. */
  | { readonly kind: "changed"; readonly app: OpenApp }
  | { readonly kind: "closed"; readonly id: string }
  /** A JPEG of its window, only while a panel shows it. */
  | { readonly kind: "picture"; readonly id: string; readonly data: Uint8Array };
