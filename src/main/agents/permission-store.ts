import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { AgentCapability, PersistentPermission } from "../../shared/agents.js";

export const capabilitySchema = z.enum([
  "view",
  "control",
  "front_camera",
  "back_camera",
  "mic",
  "device_audio",
  "clipboard",
  "notifications",
  "files",
]);

const permissionSchema = z.object({
  id: z.string().uuid(),
  agentName: z.string().min(1).max(64),
  serial: z.string().min(1).max(200),
  deviceName: z.string().min(1).max(200),
  capability: capabilitySchema,
  created: z.string().datetime(),
});

const permissionFileSchema = z.array(permissionSchema);

export interface PermissionFile {
  read(): string | undefined;
  write(text: string): void;
}

/** Parses the persistent-permissions file. Broken JSON or records become an empty list. */
export function parsePermissions(text: string): PersistentPermission[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  const parsed = permissionFileSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

export function serializePermissions(permissions: readonly PersistentPermission[]): string {
  return JSON.stringify(permissions);
}

/**
 * Remembers "always allow for this device" grants across restarts, keyed by agent name,
 * device serial and capability. Revoking a grant makes the next call ask again.
 */
export class PermissionStore {
  private grants: PersistentPermission[];

  constructor(
    private readonly file: PermissionFile,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.grants = parsePermissions(file.read() ?? "[]");
  }

  list(): PersistentPermission[] {
    return this.grants.map((grant) => ({ ...grant }));
  }

  find(id: string): PersistentPermission | undefined {
    const grant = this.grants.find((entry) => entry.id === id);
    return grant === undefined ? undefined : { ...grant };
  }

  /** True when an exact grant exists, or a control grant covers view. */
  allows(agentName: string, serial: string, capability: AgentCapability): boolean {
    if (this.has(agentName, serial, capability)) return true;
    return capability === "view" && this.has(agentName, serial, "control");
  }

  /** Adds a grant unless the same agent, device and capability are already remembered. */
  grant(
    agentName: string,
    serial: string,
    deviceName: string,
    capability: AgentCapability,
  ): PersistentPermission {
    const existing = this.grants.find(
      (entry) => entry.agentName === agentName && entry.serial === serial && entry.capability === capability,
    );
    if (existing !== undefined) return { ...existing };
    const grant: PersistentPermission = {
      id: randomUUID(),
      agentName,
      serial,
      deviceName,
      capability,
      created: this.now().toISOString(),
    };
    this.grants = [...this.grants, grant];
    this.save();
    return { ...grant };
  }

  revoke(id: string): PersistentPermission | undefined {
    const index = this.grants.findIndex((entry) => entry.id === id);
    if (index === -1) return undefined;
    const [removed] = this.grants.splice(index, 1);
    this.save();
    return removed === undefined ? undefined : { ...removed };
  }

  revokeAgent(agentName: string): number {
    const before = this.grants.length;
    this.grants = this.grants.filter((entry) => entry.agentName !== agentName);
    const removed = before - this.grants.length;
    if (removed > 0) this.save();
    return removed;
  }

  private has(agentName: string, serial: string, capability: AgentCapability): boolean {
    return this.grants.some(
      (entry) => entry.agentName === agentName && entry.serial === serial && entry.capability === capability,
    );
  }

  private save(): void {
    this.file.write(serializePermissions(this.grants));
  }
}
