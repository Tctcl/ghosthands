import type { UsageActor } from "./recorder.js";

/** What the agent hub reports for sharing. Only these fields leave the hub: no names, text or serials. */
export type UsageHubEvent =
  | { readonly kind: "agent-connected"; readonly clientName: string | undefined }
  | { readonly kind: "action"; readonly actor: UsageActor; readonly tool: string; readonly ok: boolean }
  | { readonly kind: "permission"; readonly answer: "allowed" | "denied" | "unanswered"; readonly capability: string }
  | { readonly kind: "pause"; readonly paused: boolean };
