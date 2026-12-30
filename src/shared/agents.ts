import type { DialogQuestion } from "./browsers.js";
import type { AppNames } from "./app-names.js";
import type { HelperCard } from "./helpers.js";
import type { AgentUsage } from "./tokens.js";
import type { AdapterWatch, RunningRules } from "./adapters/state.js";
import type { Area } from "./adapters/schema.js";
import type { ControlState } from "./control.js";
import type { CursorLook } from "./cursors.js";
import type { Point } from "./geometry.js";
import type { AgentLevel, AgentLevelsState, RiskyKind } from "./levels.js";
import type { QuestionPrompt } from "./questions.js";
import type { Room } from "./rooms.js";
import type { ScreenInfo } from "./screen.js";

/** How the single MCP token is stored at rest. */
export type TokenStorage = "encrypted" | "plain";

/** A live agent session, as the window sees it. */
export interface ConnectedAgent {
  readonly nickname: string;
  /** Cursor colour: agent-1 .. agent-6. */
  readonly slot: number;
  /** The hat and face the agent picked for its cursor. */
  readonly look?: CursorLook;
  /** Calls and estimated tokens exchanged with Ghosthands since it connected. */
  readonly usage?: AgentUsage;
  /** True when a named token identifies this agent rather than a self-chosen nickname. */
  readonly verified?: boolean;
  /** How much it may do without a question. Missing means Ask. */
  readonly level?: AgentLevel;
  /** True when the user paused this agent in the window. */
  readonly paused?: boolean;
  /** Allowed phone serials when the user limited this agent; absent means all phones. */
  readonly phones?: readonly string[];
}

/** Pause and phone controls the user set for one agent nickname. */
export interface AgentControl {
  readonly nickname: string;
  readonly paused: boolean;
  /** null means all phones; otherwise only these serials are allowed. */
  readonly phones: readonly string[] | null;
}

export type AgentPermissionScope = "session" | "always" | "denied";

/** One permission answer the user can see or remove for an agent. */
export interface AgentPermission {
  readonly agentName: string;
  readonly serial: string;
  readonly deviceName: string;
  readonly capability: AgentCapability;
  readonly scope: AgentPermissionScope;
  /** Present for "always" grants. */
  readonly id?: string;
}

export interface RemoveAgentPermissionRequest {
  readonly agentName: string;
  readonly serial: string;
  readonly capability: AgentCapability;
  readonly scope: AgentPermissionScope;
  readonly id?: string;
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

/** A phone the user gave to one agent, with every serial it is known by. */
export interface GivenPhone {
  readonly agent: string;
  readonly serials: readonly string[];
}

/** A permission the user chose to remember for an agent or named script on one device. */
export interface PersistentPermission {
  readonly id: string;
  readonly agentName: string;
  readonly serial: string;
  readonly deviceName: string;
  readonly capability: AgentCapability;
  readonly created: string;
}

/** "yolo_light" also sets the level of the agent's token, so the next questions don't come. */
export type PermissionAnswer = "allow" | "deny" | "always" | "yolo_light";

export interface AgentListening {
  readonly agentName: string;
  readonly serial: string;
  readonly source: "mic" | "output";
}

export interface AgentsState {
  readonly port: number;
  readonly listening: boolean;
  readonly error: string | undefined;
  readonly paused: boolean;
  readonly connected: readonly ConnectedAgent[];
  readonly tokenStored: TokenStorage;
  readonly namedTokens: readonly NamedTokenInfo[];
  readonly permissions: readonly PersistentPermission[];
  /** Per-agent pause and phone controls stored by nickname. */
  readonly agentControls: readonly AgentControl[];
  /** How much the agents of each token may do without a question. */
  readonly levels?: AgentLevelsState;
  /** Phones that belong to one agent. */
  readonly givenPhones?: readonly GivenPhone[];
  /** Serials of phones the user locked: agents and scripts can look, but not touch. */
  readonly readOnlyPhones: readonly string[];
  /** Agents recording sound right now. */
  readonly soundUses?: readonly AgentListening[];
  /** Adapter rules acting on their own right now. */
  readonly runningRules?: readonly RunningRules[];
  /** Built-in helpers and what each one does right now. */
  readonly helpers?: readonly HelperCard[];
  /** Helpers written by agents that wait for the user's OK. */
  readonly helpersWaiting?: number;
  /** Session, denied and always permissions for each agent. */
  readonly agentPermissions: readonly AgentPermission[];
  readonly rooms: readonly Room[];
  /** Open ask_user questions waiting for the user. */
  readonly questions: readonly QuestionPrompt[];
}

export type ActivityActor = "you" | "agent" | "script";

export interface ActivityEntry {
  /** Unique id of the activity entry, used to link a kept screenshot picture. */
  readonly id?: string;
  readonly time: string;
  /** The agent's nickname. "you" for the user's own actions. */
  readonly agentName: string;
  readonly slot: number;
  readonly verified?: boolean;
  /** Who acted. Older entries without this field are classified from the name. */
  readonly actor?: ActivityActor;
  readonly serial: string;
  /** The display acted on: "main" or a room id, when known. */
  readonly display?: string;
  readonly deviceName: string;
  readonly tool: string;
  /** What happened, in plain words. Typed text is never included. */
  readonly summary: string;
  readonly ok: boolean;
  /** True when agents on the device were held by the user for this step. */
  readonly held?: boolean;
  /** True when the global pause blocked this step. */
  readonly paused?: boolean;
  /** True when the exact JPEG from this screenshot is kept in memory for the viewer. */
  readonly hasPicture?: boolean;
}

/** What an agent may use on a device. Control implies view; camera, audio, clipboard, notifications and files are separate. */
export type AgentCapability =
  | "view"
  | "control"
  | "front_camera"
  | "back_camera"
  | "mic"
  | "device_audio"
  | "clipboard"
  | "notifications"
  | "files"
  | "rescue"
  | "admin";

export interface PermissionPrompt {
  readonly id: string;
  /** The agent's nickname. */
  readonly agentName: string;
  readonly slot: number;
  readonly verified?: boolean;
  readonly serial: string;
  readonly deviceName: string;
  readonly capability: AgentCapability;
  /** Set when this is about a browser that Ghosthands started: the website, or "" for browsers at all. */
  readonly site?: string;
  /** Set with `site` when the browser uses this saved session, where the user may be signed in. */
  readonly session?: string;
  /** True for one-shot actions that need a click from the user every time (pairing, file copy). */
  readonly needsUserClick?: boolean;
  /** Plain title of the action when needsUserClick is true. */
  readonly requestTitle?: string;
  /** Set when the click is for one tap on a risky button. The label is what the phone shows, so it can say anything. */
  readonly tap?: {
    readonly kind: RiskyKind;
    readonly label: string;
    readonly app: string;
    /** The button is in the upper half of the screen, so the question belongs in the lower one. */
    readonly high: boolean;
  };
  /** Set when this is about an app on this computer: the path of its program, or "" for the desktop at all. */
  readonly desktopApp?: string;
  /** Set when an agent wants to send these files of this computer to a website. Full paths. */
  readonly files?: readonly string[];
  /** Set when an agent wants to say OK to a dialog of a website. */
  readonly dialog?: DialogQuestion;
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
  | { readonly kind: "permissionDone"; readonly id: string }
  | { readonly kind: "question"; readonly question: QuestionPrompt }
  | { readonly kind: "questionDone"; readonly id: string }
  | {
      readonly kind: "openScreen";
      readonly serial: string;
      readonly display: string;
      readonly room?: Room;
      readonly screen?: ScreenInfo;
    }
  | { readonly kind: "closeScreen"; readonly serial: string; readonly display: string }
  | { readonly kind: "rooms"; readonly rooms: readonly Room[] }
  | { readonly kind: "control"; readonly state: ControlState }
  | { readonly kind: "action"; readonly action: AgentAction }
  | {
      readonly kind: "capture";
      readonly id: string;
      readonly serial: string;
      readonly display: string;
      /** Only this part of the screen. */
      readonly area?: Area;
      readonly width: number;
      readonly height: number;
    }
  | {
      /** Cuts boxes out of the live picture. Answered like capture, with their RGBA pixels one after another. */
      readonly kind: "look";
      readonly id: string;
      readonly serial: string;
      readonly display: string;
      /** The id of a capture to cut from instead of the live picture. */
      readonly still?: string;
      readonly areas: readonly { readonly area: Area; readonly width: number; readonly height: number; readonly smooth?: boolean }[];
    }
  | { readonly kind: "watch"; readonly watch: AdapterWatch }
  | { readonly kind: "appNames"; readonly names: AppNames }
  | { readonly kind: "helpers"; readonly cards: readonly HelperCard[]; readonly waiting: number }
  | {
      readonly kind: "signature";
      readonly id: string;
      readonly serial: string;
      readonly display: string;
    };

export type CaptureResult =
  | { readonly id: string; readonly ok: true; readonly data: Uint8Array }
  | { readonly id: string; readonly ok: false; readonly error: string };
