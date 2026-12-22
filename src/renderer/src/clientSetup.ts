import type { ClientConfigAction, ClientInfo } from "../../shared/api.js";

export type ClientPrimaryAction = "setup" | "update";

export interface ClientRowState {
  readonly detected: boolean;
  readonly configured: boolean;
  readonly upToDate: boolean;
  readonly detectedLabel: string;
  readonly configuredLabel: string;
  readonly primaryAction: ClientPrimaryAction;
  readonly primaryLabel: "Set up" | "Update";
  readonly canRemove: boolean;
  readonly path: string;
}

/** What the client setup row shows and which action button it offers. */
export function clientRowState(client: ClientInfo): ClientRowState {
  const detected = client.detected !== false;
  const configured = client.configured === true;
  const upToDate = configured && client.upToDate === true;
  return {
    detected,
    configured,
    upToDate,
    detectedLabel: detected ? "Detected" : "Not detected",
    configuredLabel: !configured ? "Not configured" : upToDate ? "Configured" : "Needs update",
    primaryAction: configured ? "update" : "setup",
    primaryLabel: configured ? "Update" : "Set up",
    canRemove: configured,
    path: client.configPath,
  };
}

/** The confirm button text for a config preview. */
export function confirmActionLabel(action: ClientConfigAction, changed: boolean): string {
  if (action === "remove") return "Remove from config";
  if (!changed) return "Write anyway";
  return "Write changes";
}

/** A short plain sentence for the result of writing or removing a config entry. */
export function formatClientResult(ok: boolean, message: string): string {
  const trimmed = message.trim();
  if (trimmed === "") {
    return ok ? "The config file was updated." : "The config file could not be updated. Try again.";
  }
  return trimmed.endsWith(".") ? trimmed : `${trimmed}.`;
}
