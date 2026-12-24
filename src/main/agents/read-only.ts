import { z } from "zod";
import { serialSchema } from "../../shared/actions/schemas.js";

/** A remembered phone: its hardware id and every adb serial it has connected with. */
export interface KnownPhone {
  readonly hardwareId: string;
  readonly serials: readonly string[];
}

export interface ReadOnlyFile {
  read(): string | undefined;
  write(text: string): void;
}

const fileSchema = z.array(z.string().min(1).max(200)).max(256);

export const readOnlyRequestSchema = z.object({ serial: serialSchema, readOnly: z.boolean() }).strict();

/**
 * Phones the user locked for agents and scripts: they can look, but not touch. A phone is kept by
 * its hardware id, so a new Wi-Fi address or a cable doesn't lift the lock.
 */
export class ReadOnlyPhones {
  private readonly ids: Set<string>;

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
    this.ids = new Set(parsed.success ? parsed.data : []);
  }

  private idsFor(serial: string): string[] {
    const matches = this.known().filter((phone) => phone.serials.includes(serial));
    return [serial, ...matches.map((phone) => phone.hardwareId)];
  }

  /** True when this phone is locked. While any phone is, one not recognised yet counts as locked too. */
  has(serial: string): boolean {
    if (this.ids.size === 0) return false;
    const ids = this.idsFor(serial);
    return ids.length === 1 || ids.some((id) => this.ids.has(id));
  }

  set(serial: string, readOnly: boolean): void {
    for (const id of this.idsFor(serial)) {
      if (readOnly) this.ids.add(id);
      else this.ids.delete(id);
    }
    this.file.write(`${JSON.stringify([...this.ids])}\n`);
  }

  /** Every serial of the locked phones, for the window. */
  serials(): string[] {
    const serials = new Set(this.ids);
    for (const phone of this.known()) {
      if (this.ids.has(phone.hardwareId)) for (const serial of phone.serials) serials.add(serial);
    }
    return [...serials];
  }
}
