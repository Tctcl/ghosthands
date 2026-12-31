import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addEntry,
  applicable,
  applicableTo,
  briefText,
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
import { parseScope, scopeOfPackage, type Scope } from "../../shared/scope.js";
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

const CACHE_MS = 5_000;

export interface KnowledgeTarget {
  readonly about: KnowledgeScope;
  readonly name: string;
  /** An Android app that belongs to this kind or company. */
  readonly app?: string | undefined;
  /** A website or program scope that belongs to this kind or company. */
  readonly scope?: string | undefined;
}

function nameError(about: KnowledgeScope): string {
  if (about === "app") return "Give the app's package name, such as com.example.app.";
  if (about === "web") return "Give a website's host name, such as example.com. No paths, odd hosts or public suffixes.";
  if (about === "desktop") return "Give the program's file name, such as notepad.exe.";
  return "Give a short name, such as chess or supercell.";
}

/** What agents and the user know about apps, websites, programs and phones. It stays on this PC. */
export class KnowledgeStore {
  /** Kept in memory for a few seconds, so briefs cost no disk time and edits by hand still show up. */
  private cached: KnowledgeFile[] | undefined;
  private readAt = 0;

  constructor(
    private readonly files: GameProfileFiles,
    private readonly now: () => number = Date.now,
  ) {}

  /** Reads every page from disk again, for example after the user edited the folder by hand. */
  refresh(): KnowledgeFile[] {
    this.readAt = this.now();
    this.cached = this.files
      .list()
      .flatMap((file) => this.load(file) ?? [])
      .toSorted((a, b) => a.file.localeCompare(b.file));
    return this.cached;
  }

  list(): KnowledgeFile[] {
    return this.cached === undefined || this.now() - this.readAt > CACHE_MS ? this.refresh() : this.cached;
  }

  for(packageName: string | undefined, maker: string | undefined): KnowledgeFile[] {
    return applicable(this.list(), packageName, maker === undefined ? undefined : knowledgeName(maker));
  }

  forScope(scope: string | Scope, maker?: string): KnowledgeFile[] {
    return applicableTo(this.list(), scope, maker === undefined ? undefined : knowledgeName(maker));
  }

  /** A few lines about an app, read from memory. */
  briefFor(packageName: string | undefined, maker: string | undefined): string | undefined {
    return briefText(this.for(packageName, maker));
  }

  /** A few lines about a website or program scope, read from memory. */
  briefForScope(scope: string | Scope, maker?: string): string | undefined {
    return briefText(this.forScope(scope, maker));
  }

  add(target: KnowledgeTarget, entry: NewEntry): { readonly page: KnowledgeFile; readonly id: string } {
    const name =
      target.about === "app" || target.about === "web" || target.about === "desktop" ? target.name : knowledgeName(target.name);
    const file = knowledgeFileName(target.about, name);
    if (file === undefined) throw new Error(nameError(target.about));
    // From disk, not from memory: the user may have just changed the file in an editor.
    const added = addEntry(this.files.read(file) ?? newPage(target.about, name), entry);
    this.save(file, added.text);
    if (target.about === "kind" || target.about === "company") {
      const links: Scope[] = [];
      if (target.app !== undefined) {
        const app = scopeOfPackage(target.app);
        if (app !== undefined) links.push(app);
      }
      if (target.scope !== undefined) {
        const linked = parseScope(target.scope);
        if (linked !== undefined) links.push(linked);
      }
      for (const link of links) {
        const about = link.kind === "android" ? "app" : link.kind;
        const linkFile = knowledgeFileName(about, link.target);
        if (linkFile === undefined) continue;
        this.save(linkFile, linkPage(this.files.read(linkFile) ?? newPage(about, link.target), target.about, name));
      }
    }
    const page = this.list().find((item) => item.file === file);
    if (page === undefined) throw new Error("The knowledge couldn't be read again after saving.");
    return { page, id: added.id };
  }

  /** Saves a whole page, as the user edited it. */
  save(file: string, text: string): void {
    if (parseFileName(file) === undefined) {
      throw new Error("That name doesn't fit. Use a package name for an app, a host name for a website, a file name for a program, or a short name.");
    }
    if (text.length > MAX_PAGE_TEXT) throw new Error("That page is too long. Keep it under 200,000 characters.");
    this.files.write(file, text);
    const parsed = parsePage(file, text);
    if (this.cached !== undefined && parsed !== undefined) {
      const exists = this.cached.some((page) => page.file === file);
      const next = exists ? this.cached.map((page) => (page.file === file ? parsed : page)) : [...this.cached, parsed];
      this.cached = next.toSorted((a, b) => a.file.localeCompare(b.file));
    }
  }

  delete(file: string): boolean {
    if (parseFileName(file) === undefined || this.files.read(file) === undefined) return false;
    this.files.remove(file);
    if (this.cached !== undefined) this.cached = this.cached.filter((page) => page.file !== file);
    return true;
  }

  private load(file: string): KnowledgeFile | undefined {
    const text = parseFileName(file) === undefined ? undefined : this.files.read(file);
    return text === undefined || text.length > MAX_PAGE_TEXT ? undefined : parsePage(file, text);
  }
}
