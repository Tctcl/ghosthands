import { join } from "node:path";
import type { AgentsState, ConnectedAgent } from "../../shared/agents.js";
import type { AudioStateEvent, PhoneMicState } from "../../shared/audio.js";
import type { CameraModeState } from "../../shared/camera.js";

export const TRAY_ICON_RESOURCE = "tray-icon.png";

export interface TrayIconPathOptions {
  readonly packaged: boolean;
  readonly resourcesPath: string;
  readonly appPath: string;
}

/** Packaged builds read extraResources/tray-icon.png; development uses the app's build icon. */
export function resolveTrayIconPath(options: TrayIconPathOptions): string {
  if (options.packaged) return join(options.resourcesPath, TRAY_ICON_RESOURCE);
  return join(options.appPath, "build", "icon.png");
}

export type AgentDeviceUse = "camera" | "microphone";

export interface AgentInUse {
  readonly agentName: string;
  readonly device: AgentDeviceUse;
}

export interface OpenRequest {
  readonly id: string;
  readonly agentName: string;
  readonly deviceName: string;
  /** A question from ask_user instead of a permission request. */
  readonly question?: boolean;
}

export interface PresenceSnapshot {
  readonly connected: readonly ConnectedAgent[];
  readonly openRequests: number;
  readonly paused: boolean;
  readonly inUse: AgentInUse | undefined;
}

export type TrayActionId = "pause" | "open" | "quit";

export type TrayMenuItem =
  | { readonly kind: "label"; readonly label: string }
  | { readonly kind: "separator" }
  | { readonly kind: "action"; readonly id: TrayActionId; readonly label: string };

export interface TrayPresentation {
  readonly tooltip: string;
  readonly menu: readonly TrayMenuItem[];
}

const STOPPED_CAMERA: CameraModeState = { running: false, mic: false, phoneSpeaker: false };
const STOPPED_PHONE_MIC: PhoneMicState = { running: false, sink: "" };
const STOPPED_AUDIO: AudioStateEvent = {
  phoneMic: STOPPED_PHONE_MIC,
  phoneSpeaker: { running: false },
};

function startedByAgent(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  return trimmed === "" ? undefined : trimmed;
}

/**
 * The agent currently using a camera or microphone, from the same state the live
 * presence badges read. A user-started session has no startedBy and never changes
 * the title. The camera wins when one session has both a camera and its mic.
 */
export function agentUsingDevice(camera: CameraModeState, phoneMic: PhoneMicState): AgentInUse | undefined {
  if (camera.running) {
    const agentName = startedByAgent(camera.startedBy);
    if (agentName !== undefined) {
      if (camera.audioOnly !== true) return { agentName, device: "camera" };
      if (camera.mic) return { agentName, device: "microphone" };
    }
  }
  if (phoneMic.running) {
    const agentName = startedByAgent(phoneMic.startedBy);
    if (agentName !== undefined) return { agentName, device: "microphone" };
  }
  return undefined;
}

export function windowTitle(inUse: AgentInUse | undefined): string {
  if (inUse === undefined) return "Ghosthands";
  return `● ${inUse.agentName} is using the ${inUse.device} — Ghosthands`;
}

function connectedLabel(agents: readonly ConnectedAgent[]): string {
  const names = agents.map((agent) => agent.nickname);
  if (names.length === 0) return "No agents connected";
  if (names.length === 1) return `1 agent connected: ${names[0] ?? ""}`;
  return `${names.length} agents connected: ${names.join(", ")}`;
}

function requestLabel(count: number): string {
  if (count === 0) return "No open requests";
  if (count === 1) return "1 open request";
  return `${count} open requests`;
}

function inUseLabel(inUse: AgentInUse): string {
  return `● ${inUse.agentName} is using the ${inUse.device}`;
}

export function trayPresentation(snapshot: PresenceSnapshot): TrayPresentation {
  const agents = connectedLabel(snapshot.connected);
  const requests = requestLabel(snapshot.openRequests);
  const usage = snapshot.inUse === undefined ? undefined : inUseLabel(snapshot.inUse);
  const tooltipParts = ["Ghosthands", agents, requests];
  if (snapshot.paused) tooltipParts.push("Agents paused");
  if (usage !== undefined) tooltipParts.push(usage);
  const menu: TrayMenuItem[] = [
    { kind: "label", label: agents },
    { kind: "label", label: requests },
    ...(usage === undefined ? [] : [{ kind: "label" as const, label: usage }]),
    { kind: "separator" },
    { kind: "action", id: "pause", label: snapshot.paused ? "Resume" : "Pause all agents" },
    { kind: "action", id: "open", label: "Open Ghosthands" },
    { kind: "separator" },
    { kind: "action", id: "quit", label: "Quit" },
  ];
  return { tooltip: tooltipParts.join(" · "), menu };
}

/** Pure state behind the tray, title and notifications. Electron calls stay in service.ts. */
export class PresenceTracker {
  private connected: readonly ConnectedAgent[] = [];
  private paused = false;
  private readonly requests = new Map<string, OpenRequest>();
  private camera: CameraModeState = STOPPED_CAMERA;
  private audio: AudioStateEvent = STOPPED_AUDIO;

  setAgentsState(state: Pick<AgentsState, "connected" | "paused">): void {
    this.connected = [...state.connected];
    this.paused = state.paused;
  }

  addRequest(request: OpenRequest): boolean {
    if (this.requests.has(request.id)) return false;
    this.requests.set(request.id, request);
    return true;
  }

  removeRequest(id: string): boolean {
    return this.requests.delete(id);
  }

  request(id: string): OpenRequest | undefined {
    return this.requests.get(id);
  }

  setCameraState(state: CameraModeState): void {
    this.camera = state;
  }

  setAudioState(state: AudioStateEvent): void {
    this.audio = state;
  }

  inUse(): AgentInUse | undefined {
    return agentUsingDevice(this.camera, this.audio.phoneMic);
  }

  isPaused(): boolean {
    return this.paused;
  }

  title(): string {
    return windowTitle(this.inUse());
  }

  snapshot(): PresenceSnapshot {
    return {
      connected: [...this.connected],
      openRequests: this.requests.size,
      paused: this.paused,
      inUse: this.inUse(),
    };
  }

  tray(): TrayPresentation {
    return trayPresentation(this.snapshot());
  }
}
