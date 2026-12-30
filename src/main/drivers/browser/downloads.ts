import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { copyFile, constants, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { sanitizePcFileName, uniquePcName } from "../../agents/phone-files.js";
import type { Cdp, CdpEvent } from "./pipe.js";

export interface DownloadPlaces {
  /** Where files are while they arrive, under a random name. */
  readonly arriving: string;
  /** Where the user finds them. */
  readonly folder: string;
}

const MAX_BYTES = 2 * 1024 ** 3;
const MAX_AT_ONCE = 3;
const MAX_FILES = 50;

interface Coming {
  readonly name: string;
  readonly frameId: string;
}

/** Saves what one browser downloads. Never opens it, never replaces a file, and marks it as from the internet. */
export class Downloads {
  private readonly coming = new Map<string, Coming>();
  private readonly finishing = new Set<Promise<void>>();
  private count = 0;

  constructor(
    private readonly cdp: Cdp,
    private readonly places: DownloadPlaces | undefined,
    /** Tells the tab of this frame what became of a file. */
    private readonly note: (frameId: string, text: string) => void,
  ) {}

  async start(): Promise<void> {
    if (this.places !== undefined) mkdirSync(this.places.arriving, { recursive: true });
    await this.cdp.send("Browser.setDownloadBehavior", {
      ...(this.places === undefined ? { behavior: "deny" } : { behavior: "allowAndName", downloadPath: this.places.arriving }),
      eventsEnabled: true,
    });
  }

  handle({ method, params }: CdpEvent): void {
    if (method === "Browser.downloadWillBegin") {
      const name = sanitizePcFileName(String(params["suggestedFilename"] ?? ""));
      const frameId = String(params["frameId"] ?? "");
      const guid = String(params["guid"]);
      if (this.places === undefined) return this.note(frameId, `A download was blocked: ${JSON.stringify(name)}.`);
      this.count += 1;
      if (this.coming.size >= MAX_AT_ONCE || this.count > MAX_FILES) {
        this.cancel(guid);
        return this.note(frameId, `A download was stopped, because there were too many: ${JSON.stringify(name)}.`);
      }
      this.coming.set(guid, { name, frameId });
      return;
    }
    if (method !== "Browser.downloadProgress") return;
    const guid = String(params["guid"]);
    const file = this.coming.get(guid);
    if (file === undefined) return;
    if (params["state"] === "canceled") {
      this.coming.delete(guid);
      return this.note(file.frameId, `The download of ${JSON.stringify(file.name)} didn't finish.`);
    }
    if (Math.max(Number(params["receivedBytes"]), Number(params["totalBytes"])) > MAX_BYTES) {
      this.coming.delete(guid);
      this.cancel(guid);
      return this.note(file.frameId, `The download of ${JSON.stringify(file.name)} was stopped, because it is larger than 2 GB.`);
    }
    if (params["state"] !== "completed") return;
    const saved = this.save(guid, file)
      .then((path) => this.note(file.frameId, `Downloaded to ${path}. Nothing has opened it.`))
      .catch(() => this.note(file.frameId, `${JSON.stringify(file.name)} was downloaded, but couldn't be saved.`))
      .finally(() => {
        this.coming.delete(guid);
        this.finishing.delete(saved);
      });
    this.finishing.add(saved);
  }

  /** Waits a moment, so the answer to a click can say where a small file is. */
  async rest(ms: number): Promise<void> {
    const end = Date.now() + ms;
    while (this.coming.size > 0 && Date.now() < end) await new Promise((resolve) => void setTimeout(resolve, 20));
    for (const { frameId, name } of this.coming.values()) this.note(frameId, `Still downloading ${JSON.stringify(name)}. Look again later.`);
  }

  async stop(): Promise<void> {
    for (const guid of this.coming.keys()) this.cancel(guid);
    await Promise.allSettled(this.finishing);
  }

  private cancel(guid: string): void {
    void this.cdp.send("Browser.cancelDownload", { guid }).catch(() => undefined);
  }

  private async save(guid: string, { name }: Coming): Promise<string> {
    if (this.places === undefined || !/^[\w-]+$/.test(guid)) throw new Error("There is no folder for it.");
    const from = join(this.places.arriving, guid);
    const { folder } = this.places;
    if (!(await stat(from)).isFile()) throw new Error("This isn't a file.");
    mkdirSync(folder, { recursive: true });
    for (let tries = 0; ; tries += 1) {
      const to = join(folder, uniquePcName(name, (other) => existsSync(join(folder, other))));
      try {
        // Fails when another file took the name meanwhile, instead of replacing it.
        await copyFile(from, to, constants.COPYFILE_EXCL);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST" || tries > 5) throw error;
        continue;
      }
      // Windows and Office are careful with files that carry this.
      if (process.platform === "win32") writeFileSync(`${to}:Zone.Identifier`, "[ZoneTransfer]\r\nZoneId=3\r\n");
      await rm(from, { force: true });
      return to;
    }
  }
}
