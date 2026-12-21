import type { Point } from "./geometry.js";
import type { Room } from "./rooms.js";

/** How the single MCP token is stored at rest. */
export type TokenStorage = "encrypted" | "plain";

/** A live agent session, as the window sees it. */
export interface ConnectedAgent {
  readonly nickname: string;
  /** Cursor colour: agent-1 .. agent-4. */
  readonly slot: number;
  /** True when a named token identifies this agent rather than a self-chosen nickname. */
  readonly verified?: boolean;
}

/** A user-created named token. The secret is only sent to the app's own window. */
export interface NamedTokenInfo {
  readonly id: string;
  readonly name: string;
  readonly slot: number;
  /** ISO timestamp of when the user created the token. */
  readonly created: string;
}

export interface NamedToken extends NamedTokenInfo {
  readonly token: string;
}

export type NamedTokenResult =
  | { readonly ok: true; readonly token: NamedToken }
  | { readonly ok: false; readonly error: string };

/** A permission the user chose to remember for an agent or named script on one device. */
export interface PersistentPermission {
  readonly id: string;
  readonly agentName: string;
  readonly serial: string;
  readonly deviceName: string;
  readonly capability: AgentCapability;
  readonly created: string;
}

export type PermissionAnswer = "allow" | "deny" | "always";

export interface AgentsState {
  readonly port: number;
  readonly listening: boolean;
  readonly error: string | undefined;
  readonly paused: boolean;
  readonly connected: readonly ConnectedAgent[];
  readonly tokenStored: TokenStorage;
  readonly namedTokens: readonly NamedTokenInfo[];
  readonly permissions: readonly PersistentPermission[];
  readonly rooms: readonly Room[];
}

export interface ActivityEntry {
  readonly time: string;
  /** The agent's nickname. */
  readonly agentName: string;
  readonly slot: number;
  readonly verified?: boolean;
  readonly serial: string;
  /** The display acted on: "main" or a room id, when known. */
  readonly display?: string;
  readonly deviceName: string;
  readonly tool: string;
  /** What happened, in plain words. Typed text is never included. */
  readonly summary: string;
  readonly ok: boolean;
}

/** What an agent may use on a device. Control implies view; camera, audio and clipboard are separate. */
export type AgentCapability =
  | "view"
  | "control"
  | "front_camera"
  | "back_camera"
  | "mic"
  | "device_audio"
  | "clipboard";

export interface PermissionPrompt {
  readonly id: string;
  /** The agent's nickname. */
  readonly agentName: string;
  readonly slot: number;
  readonly verified?: boolean;
  readonly serial: string;
  readonly deviceName: string;
  readonly capability: AgentCapability;
}

/** An agent's input, for drawing its cursor. Points are in video pixels. */
export interface AgentAction {
  readonly serial: string;
  /** The display acted on: "main" or a room id. */
  readonly display?: string;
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
  | { readonly kind: "openScreen"; readonly serial: string; readonly display: string; readonly room?: Room }
  | { readonly kind: "closeScreen"; readonly serial: string; readonly display: string }
  | { readonly kind: "rooms"; readonly rooms: readonly Room[] }
  | { readonly kind: "action"; readonly action: AgentAction }
  | {
      readonly kind: "capture";
      readonly id: string;
      readonly serial: string;
      readonly display: string;
      readonly width: number;
      readonly height: number;
    };

export type CaptureResult =
  | { readonly id: string; readonly ok: true; readonly data: Uint8Array }
  | { readonly id: string; readonly ok: false; readonly error: string };
