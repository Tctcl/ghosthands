import type {
  AcpPermissionOption,
  AcpPermissionRequest,
} from "../../../shared/acp.js";
import { folderLabel } from "../../../shared/acp.js";

export interface PermissionActions {
  readonly allowOnce: AcpPermissionOption | undefined;
  readonly deny: AcpPermissionOption | undefined;
}

/** Picks the safe Allow once and Deny/Block options. allow_always is never offered by default. */
export function permissionActions(request: AcpPermissionRequest): PermissionActions {
  const visible = request.options.filter((option) => option.kind !== "allow_always");
  const allowOnce = visible.find((option) => option.kind === "allow_once");
  const deny = visible.find((option) => option.kind === "reject_once") ?? visible.find((option) => option.kind === "reject_always");
  return { allowOnce, deny };
}

export function guardDeviceLabel(request: AcpPermissionRequest): string {
  const name = request.guard?.deviceName?.trim();
  if (name !== undefined && name !== "") return name;
  const serials = request.guard?.serials.join(", ").trim();
  if (serials !== undefined && serials !== "") return serials;
  return "a device";
}

function kindPhrase(kind: string): string {
  switch (kind.toLowerCase()) {
    case "terminal":
    case "execute":
      return "run a terminal command on this PC";
    case "edit":
      return "edit a file on this PC";
    case "read":
      return "read a file on this PC";
    case "delete":
      return "delete a file on this PC";
    case "move":
      return "move a file on this PC";
    case "search":
      return "search files on this PC";
    case "fetch":
      return "fetch something from the web";
    default:
      return "use a tool on this PC";
  }
}

export function permissionHeadline(request: AcpPermissionRequest): string {
  if (request.bypassesGhosthands) {
    return `This would control ${guardDeviceLabel(request)} without showing it. Use the Ghosthands tools instead.`;
  }
  return `${request.agentName} wants to ${kindPhrase(request.kind)}.`;
}

export function permissionKindLabel(kind: string): string {
  switch (kind.toLowerCase()) {
    case "":
    case "other":
      return "TOOL";
    case "execute":
    case "terminal":
      return "TERMINAL";
    case "edit":
      return "EDIT";
    case "read":
      return "READ";
    case "delete":
      return "DELETE";
    case "move":
      return "MOVE";
    case "search":
      return "SEARCH";
    case "fetch":
      return "FETCH";
    default:
      return kind.toUpperCase();
  }
}

export function permissionMeta(request: AcpPermissionRequest): string {
  if (request.bypassesGhosthands) return "TERMINAL · THIS PC";
  const label = permissionKindLabel(request.kind);
  const folder = folderLabel(request.cwd);
  return folder === undefined ? `${label} · THIS PC` : `${label} · ${folder}`;
}

/** The command or path shown in the prompt's code block, with $ for shell commands. */
export function permissionDetailText(request: AcpPermissionRequest): string | undefined {
  const detail = request.detail?.trim();
  if (detail === undefined || detail === "") return undefined;
  const kind = request.kind.toLowerCase();
  const shell = request.bypassesGhosthands || kind === "execute" || kind === "terminal";
  if (!shell) return detail;
  return detail.startsWith("$ ") ? detail : `$ ${detail}`;
}

export function permissionKindNote(request: AcpPermissionRequest): string {
  if (request.bypassesGhosthands) return "Direct device commands would not appear in Ghosthands and would not follow Pause.";
  return "No always-allow by default.";
}
