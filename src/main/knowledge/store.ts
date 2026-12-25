import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addEntry,
  applicable,
  knowledgeFileName,
  knowledgeName,
  linkPage,
  MAX_PAGE_TEXT,
  newPage,
  parseFileName,
  parsePage,
  type KnowledgeFile,
  type KnowledgeScope,
  type NewEntry,
} from "../../shared/knowledge.js";
import type { GameProfileFiles } from "../games/store.js";

/** Plain Markdown files, so people can read and edit them with any program. */
export function nodeKnowledgeFiles(dir: string): GameProfileFiles {
  return {
    list: () => (existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".md")) : []),
    read: (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : undefined),
    write: (name, content) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, name), content, "utf8");
    },
    remove: (name) => rmSync(join(dir, name), { force: true }),
  };
}

export interface KnowledgeTarget {
  readonly about: KnowledgeScope;
  readonly name: string;
  /** An app that belongs to this kind or company. */
  readonly app?: string | undefined;
}

/** What agents and the user know about apps and phones. It stays on this PC. */
export class KnowledgeStore {
  constructor(private readonly files: GameProfileFiles) {}

  list(): KnowledgeFile[] {
    return this.files
      .list()
      .flatMap((file) => this.load(file) ?? [])
      .toSorted((a, b) => a.file.localeCompare(b.file));
  }

  for(packageName: string | undefined, maker: string | undefined): KnowledgeFile[] {
    return applicable(this.list(), packageName, maker === undefined ? undefined : knowledgeName(maker));
  }

  add(target: KnowledgeTarget, entry: NewEntry): { readonly page: KnowledgeFile; readonly id: string } {
    const name = target.about === "app" ? target.name : knowledgeName(target.name);
    const file = knowledgeFileName(target.about, name);
    if (file === undefined) {
      throw new Error(target.about === "app" ? "Give the app's package name, such as com.example.app." : "Give a short name, such as chess or supercell.");
    }
    const added = addEntry(this.files.read(file) ?? newPage(target.about, name), entry);
    this.save(file, added.text);
    if (target.app !== undefined && (target.about === "kind" || target.about === "company")) {
      const app = knowledgeFileName("app", target.app);
      if (app !== undefined) this.save(app, linkPage(this.files.read(app) ?? newPage("app", target.app), target.about, name));
    }
    const page = this.load(file);
    if (page === undefined) throw new Error("The knowledge couldn't be read again after saving.");
    return { page, id: added.id };
  }

  /** Saves a whole page, as the user edited it. */
  save(file: string, text: string): void {
    if (parseFileName(file) === undefined) throw new Error("That name doesn't fit. Use a package name for an app, or a short name.");
    if (text.length > MAX_PAGE_TEXT) throw new Error("That page is too long. Keep it under 200,000 characters.");
    this.files.write(file, text);
  }

  delete(file: string): boolean {
    if (parseFileName(file) === undefined || this.files.read(file) === undefined) return false;
    this.files.remove(file);
    return true;
  }

  private load(file: string): KnowledgeFile | undefined {
    const text = parseFileName(file) === undefined ? undefined : this.files.read(file);
    return text === undefined || text.length > MAX_PAGE_TEXT ? undefined : parsePage(file, text);
  }
}
