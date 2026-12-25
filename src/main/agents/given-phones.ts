import { z } from "zod";
import { serialSchema } from "../../shared/actions/schemas.js";
import type { GivenPhone } from "../../shared/agents.js";
import type { KnownPhone, ReadOnlyFile } from "./read-only.js";

const fileSchema = z.array(z.object({ phone: z.string().min(1).max(200), agent: z.string().min(1).max(64) })).max(256);

export const givePhoneRequestSchema = z.object({ serial: serialSchema, agent: z.string().min(1).max(64).nullable() }).strict();

/**
 * Phones the user gave to one agent. Kept by hardware id like read-only phones, so a new Wi-Fi
 * address or a cable doesn't change whose phone it is.
 */
export class GivenPhones {
  private readonly owners: Map<string, string>;

  constructor(
    private readonly file: ReadOnlyFile,
    private readonly known: () => readonly KnownPhone[],
  ) {
    let raw: unknown;
    try {
      raw = JSON.parse(file.read() ?? "[]");
    } catch {
      raw = [];
    }
    const parsed = fileSchema.safeParse(raw);
    this.owners = new Map(parsed.success ? parsed.data.map((entry) => [entry.phone, entry.agent]) : []);
  }

  private idsFor(serial: string): string[] {
    return [...this.known().filter((phone) => phone.serials.includes(serial)).map((phone) => phone.hardwareId), serial];
  }

  ownerOf(serial: string): string | undefined {
    if (this.owners.size === 0) return undefined;
    for (const id of this.idsFor(serial)) {
      const owner = this.owners.get(id);
      if (owner !== undefined) return owner;
    }
    return undefined;
  }

  hasPhone(agent: string): boolean {
    return [...this.owners.values()].includes(agent);
  }

  /** Gives a phone to an agent, or takes it back with null. */
  give(serial: string, agent: string | null): void {
    const ids = this.idsFor(serial);
    for (const id of ids) this.owners.delete(id);
    // The hardware id is enough once it is known. An address can belong to another phone tomorrow.
    const id = ids[0];
    if (agent !== null && id !== undefined) this.owners.set(id, agent);
    this.save();
  }

  /** Takes back everything an agent had. */
  takeAll(agent: string): void {
    for (const [id, owner] of this.owners) if (owner === agent) this.owners.delete(id);
    this.save();
  }

  /** Every serial of the given phones, for the window. */
  list(): GivenPhone[] {
    const known = this.known();
    return [...this.owners].map(([id, agent]) => ({
      agent,
      serials: [...new Set([id, ...known.filter((phone) => phone.hardwareId === id).flatMap((phone) => phone.serials)])],
    }));
  }

  private save(): void {
    this.file.write(`${JSON.stringify([...this.owners].map(([phone, agent]) => ({ phone, agent })))}\n`);
  }
}
