import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  defaultDeviceLook,
  deviceLookSchema,
  parseStoredLooks,
  serializeLooks,
  type DeviceLook,
  type DeviceLookRecord,
} from "../../shared/looks.js";
import type { DeviceKind } from "../../shared/devices.js";

/** The device looks file. Tests pass an in-memory file. */
export interface LooksFile {
  read(): string | undefined;
  write(text: string): void;
}

/** A JSON file at `path`. Writes go to a temporary file and are renamed into place. */
export function nodeLooksFile(path: string): LooksFile {
  return {
    read: () => (existsSync(path) ? readFileSync(path, "utf8") : undefined),
    write: (text) => {
      mkdirSync(dirname(path), { recursive: true });
      const temporary = `${path}.${process.pid}.${Date.now()}.tmp`;
      try {
        writeFileSync(temporary, text, { encoding: "utf8", mode: 0o600 });
        renameSync(temporary, path);
      } catch (error) {
        rmSync(temporary, { force: true });
        throw error;
      }
    },
  };
}

export interface RememberConnectionInput {
  readonly hardwareId: string;
  readonly serial?: string | undefined;
  readonly kind: DeviceKind;
  readonly model?: string | undefined;
}

function copyRecord(record: DeviceLookRecord): DeviceLookRecord {
  return {
    ...record,
    serials: [...record.serials],
  };
}

/**
 * Remembers device looks by hardware id in the app's data folder.
 * A device keeps its nickname, icon and colour across USB and Wi-Fi reconnects.
 */
export class LookStore {
  private readonly records: Map<string, DeviceLookRecord>;

  constructor(
    private readonly file: LooksFile,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.records = new Map();
    for (const record of parseStoredLooks(file.read())) {
      this.records.set(record.hardwareId, copyRecord(record));
    }
  }

  list(): DeviceLookRecord[] {
    return [...this.records.values()].map(copyRecord);
  }

  get(hardwareId: string): DeviceLookRecord | undefined {
    const record = this.records.get(hardwareId);
    return record === undefined ? undefined : copyRecord(record);
  }

  /** Records a connected device and creates its default look the first time it is seen. */
  rememberConnection(input: RememberConnectionInput): DeviceLookRecord {
    const hardwareId = input.hardwareId.trim();
    const existing = this.records.get(hardwareId);
    const seen = this.now().toISOString();
    const serials = [...(existing?.serials ?? [])];
    if (input.serial !== undefined && input.serial !== "") {
      const index = serials.indexOf(input.serial);
      if (index !== -1) serials.splice(index, 1);
      serials.unshift(input.serial);
    }
    const record: DeviceLookRecord = existing === undefined
      ? {
          ...defaultDeviceLook(hardwareId, input.model, input.kind),
          lastSeen: seen,
          serials: serials.slice(0, 16),
        }
      : {
          ...existing,
          lastSeen: seen,
          serials: serials.slice(0, 16),
        };
    this.records.set(hardwareId, record);
    this.save();
    return copyRecord(record);
  }

  /** Updates the visible look and keeps last seen, connection serials and any other records intact. */
  set(look: DeviceLook): DeviceLookRecord {
    const validated = deviceLookSchema.parse(look);
    const existing = this.records.get(validated.hardwareId);
    const record: DeviceLookRecord = existing === undefined
      ? {
          ...validated,
          lastSeen: this.now().toISOString(),
          serials: [],
        }
      : {
          ...existing,
          nickname: validated.nickname,
          icon: validated.icon,
          color: validated.color,
        };
    this.records.set(validated.hardwareId, record);
    this.save();
    return copyRecord(record);
  }

  /** Removes a remembered look. Returns true when one was stored before. */
  forget(hardwareId: string): boolean {
    if (!this.records.delete(hardwareId)) return false;
    this.save();
    return true;
  }

  private save(): void {
    this.file.write(serializeLooks([...this.records.values()]));
  }
}
