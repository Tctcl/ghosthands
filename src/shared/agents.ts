import type { Point } from "./geometry.js";

/** How the single MCP token is stored at rest. */
export type TokenStorage = "encrypted" | "plain";

/** A live agent session, as the window sees it. */
export interface ConnectedAgent {
  readonly nickname: string;
  /** Cursor colour: agent-1 .. agent-4. */
  readonly slot: number;
}

export interface AgentsState {
  readonly port: number;
  readonly listening: boolean;
  readonly error: string | undefined;
  readonly paused: boolean;
  readonly connected: readonly ConnectedAgent[];
  readonly tokenStored: TokenStorage;
}

export interface ActivityEntry {
  readonly time: string;
  /** The agent's nickname. */
  readonly agentName: string;
  readonly slot: number;
  readonly serial: string;
  readonly deviceName: string;
  readonly tool: string;
  /** What happened, in plain words. Typed text is never included. */
  readonly summary: string;
  readonly ok: boolean;
}

export interface PermissionPrompt {
  readonly id: string;
  /** The agent's nickname. */
  readonly agentName: string;
  readonly slot: number;
  readonly serial: string;
  readonly deviceName: string;
  readonly capability: "view" | "control";
}

/** An agent's input, for drawing its cursor. Points are in video pixels. */
export interface AgentAction {
  readonly serial: string;
  /** The agent's nickname. */
  readonly agentName: string;
  readonly slot: number;
  readonly kind: "tap" | "long_press" | "swipe" | "key" | "text" | "launch";
  readonly points: readonly Point[];
  readonly durationMs: number;
  /** For key, text and launch: a short label to show by the cursor. */
  readonly label?: string;
}

export type AgentsEvent =
  | { readonly kind: "state"; readonly state: AgentsState }
  | { readonly kind: "activity"; readonly entry: ActivityEntry }
  | { readonly kind: "permission"; readonly prompt: PermissionPrompt }
  | { readonly kind: "openScreen"; readonly serial: string }
  | { readonly kind: "action"; readonly action: AgentAction }
  | { readonly kind: "capture"; readonly id: string; readonly serial: string; readonly width: number; readonly height: number };

export type CaptureResult =
  | { readonly id: string; readonly ok: true; readonly data: Uint8Array }
  | { readonly id: string; readonly ok: false; readonly error: string };
