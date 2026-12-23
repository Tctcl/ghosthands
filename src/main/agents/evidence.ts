import type { ActivityActor, ActivityEntry } from "../../shared/agents.js";

/** Pictures kept in memory for the timeline viewer, never on disk. */
export const EVIDENCE_MAX_PICTURES = 60;
export const EVIDENCE_MAX_BYTES = 40 * 1024 * 1024;

export interface EvidencePicture {
  readonly id: string;
  readonly jpeg: Uint8Array;
  readonly agentName: string;
  readonly slot: number;
  readonly verified?: boolean;
  readonly actor?: ActivityActor;
  readonly serial: string;
  readonly display?: string;
  readonly deviceName: string;
  readonly time: string;
}

export interface EvidenceStoreOptions {
  /** Most recent pictures to keep. Defaults to 60. */
  readonly maxPictures?: number;
  /** Total bytes of all kept pictures. Defaults to 40 MB. */
  readonly maxBytes?: number;
  /** When false, nothing is kept and anything already stored is dropped. */
  readonly keep?: boolean;
}

interface StoredPicture {
  readonly picture: EvidencePicture;
  readonly bytes: number;
}

/**
 * A picture is the exact JPEG a screenshot call returned. It is linked to its
 * activity entry by the entry's id. The oldest pictures are dropped when the
 * count or total byte limit is exceeded. Only the main process holds this.
 */
export class EvidenceStore {
  private readonly pictures = new Map<string, StoredPicture>();
  private totalBytes = 0;
  private keeping: boolean;
  private readonly maxPictures: number;
  private readonly maxBytes: number;

  constructor(options: EvidenceStoreOptions = {}) {
    this.maxPictures = Math.max(0, options.maxPictures ?? EVIDENCE_MAX_PICTURES);
    this.maxBytes = Math.max(0, options.maxBytes ?? EVIDENCE_MAX_BYTES);
    this.keeping = options.keep ?? true;
  }

  /** `false` turns the setting off and empties the store immediately. */
  setKeep(keep: boolean): void {
    this.keeping = keep;
    if (!keep) this.clear();
  }

  isKeeping(): boolean {
    return this.keeping;
  }

  /** Keeps one screenshot for its activity entry. Returns true when it is now stored. */
  keep(entry: ActivityEntry, jpeg: Uint8Array): boolean {
    if (!this.keeping) return false;
    const id = entry.id;
    if (id === undefined || id === "") return false;
    const bytes = jpeg.byteLength;
    if (bytes > this.maxBytes) return false;

    const previous = this.pictures.get(id);
    if (previous !== undefined) {
      this.totalBytes -= previous.bytes;
      this.pictures.delete(id);
    }
    this.pictures.set(id, { picture: pictureFrom(entry, id, jpeg), bytes });
    this.totalBytes += bytes;

    while (this.pictures.size > this.maxPictures) this.dropOldest();
    while (this.totalBytes > this.maxBytes) this.dropOldest();
    return this.pictures.has(id);
  }

  get(id: string): EvidencePicture | undefined {
    return this.pictures.get(id)?.picture;
  }

  clear(): void {
    this.pictures.clear();
    this.totalBytes = 0;
  }

  /** How many pictures are kept now. */
  get count(): number {
    return this.pictures.size;
  }

  /** Total bytes of kept pictures. */
  get bytes(): number {
    return this.totalBytes;
  }

  private dropOldest(): void {
    const oldest = this.pictures.keys().next();
    if (oldest.done === true) return;
    const stored = this.pictures.get(oldest.value);
    if (stored === undefined) return;
    this.pictures.delete(oldest.value);
    this.totalBytes -= stored.bytes;
  }
}

function pictureFrom(entry: ActivityEntry, id: string, jpeg: Uint8Array): EvidencePicture {
  return {
    id,
    jpeg,
    agentName: entry.agentName,
    slot: entry.slot,
    ...(entry.verified === true ? { verified: true } : {}),
    ...(entry.actor === undefined ? {} : { actor: entry.actor }),
    serial: entry.serial,
    ...(entry.display === undefined ? {} : { display: entry.display }),
    deviceName: entry.deviceName,
    time: entry.time,
  };
}
