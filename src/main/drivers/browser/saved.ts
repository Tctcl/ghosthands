import { existsSync, readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { sessionNameSchema } from "../../../shared/browsers.js";

/** The prefix keeps names such as "con", which Windows reserves, out of the way. */
const PREFIX = "session-";

/** Browser profiles that stay after the browser closes, with what is signed in there. */
export class SavedSessions {
  constructor(private readonly folder: string) {}

  /** Where the profile of this session is. The name can come from an agent, so it is checked here too. */
  profile(name: string): string {
    return join(this.folder, `${PREFIX}${sessionNameSchema.parse(name)}`);
  }

  list(): string[] {
    if (!existsSync(this.folder)) return [];
    return readdirSync(this.folder, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith(PREFIX))
      .map((entry) => entry.name.slice(PREFIX.length))
      .filter((name) => sessionNameSchema.safeParse(name).success)
      .toSorted();
  }

  /** Deletes everything in it. Only while no browser uses it. */
  async remove(name: string): Promise<void> {
    await rm(this.profile(name), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
