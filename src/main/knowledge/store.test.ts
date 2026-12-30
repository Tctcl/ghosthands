import { describe, expect, it } from "vitest";
import { briefText, pagesText, searchPages, type KnowledgeType } from "../../shared/knowledge.js";
import { KnowledgeStore } from "./store.js";

function store(start: Record<string, string> = {}) {
  const files = new Map(Object.entries(start));
  const knowledge = new KnowledgeStore({
    list: () => [...files.keys()],
    read: (name) => files.get(name),
    write: (name, content) => void files.set(name, content),
    remove: (name) => void files.delete(name),
  });
  return { files, knowledge };
}

const entry = (text: string, type: KnowledgeType = "lesson", replaces?: string) => ({ type, text, by: "claude", date: "2026-12-25", replaces });
const LICHESS = "org.lichess.mobileV2";

describe("KnowledgeStore", () => {
  it("saves entries as Markdown and reads them back", () => {
    const { files, knowledge } = store();
    knowledge.add({ about: "app", name: LICHESS }, entry("New game is under\nMenu."));
    knowledge.add({ about: "app", name: LICHESS }, { ...entry("Level 3 is easy.", "research"), source: "https://lichess.org/faq" });
    expect(files.get(`app.${LICHESS}.md`)).toBe(
      `# ${LICHESS}\n\nKinds: \nCompany: \n\n## Notes\n\n## Research\n\n- Level 3 is easy. [claude, 2026-12-25, https://lichess.org/faq]\n\n## Lessons\n\n- New game is under Menu. [claude, 2026-12-25]\n`,
    );
    expect(knowledge.list()[0]?.entries).toMatchObject([
      { type: "research", source: "https://lichess.org/faq" },
      { type: "lesson", text: "New game is under Menu.", by: "claude" },
    ]);
  });

  it("keeps everything a person wrote, and never lets an agent replace it", () => {
    const mine = "# Lichess\n\nMy own text.\n\n## Lessons\n- Castle early\n- Old [claude, 2026-01-01]\n\n## Other\n- not an entry\n";
    const { files, knowledge } = store({ [`app.${LICHESS}.md`]: mine });
    const [byUser, byAgent] = knowledge.list()[0]?.entries ?? [];
    expect(() => knowledge.add({ about: "app", name: LICHESS }, entry("Never castle", "lesson", byUser?.id))).toThrow("The user wrote that entry");
    knowledge.add({ about: "app", name: LICHESS }, entry("New", "lesson", byAgent?.id));
    expect(files.get(`app.${LICHESS}.md`)).toBe(mine.replace("Old [claude, 2026-01-01]", "New [claude, 2026-12-25]"));
  });

  it("doesn't save the same thing twice", () => {
    const { knowledge } = store();
    const first = knowledge.add({ about: "everything", name: "" }, entry("Wait for the page."));
    const second = knowledge.add({ about: "everything", name: "" }, entry("wait for the  page."));
    expect(second.id).toBe(first.id);
    expect(second.page.entries).toHaveLength(1);
  });

  it("finds what applies to an app, the narrowest first", () => {
    const { knowledge } = store();
    knowledge.add({ about: "everything", name: "" }, entry("For all"));
    knowledge.add({ about: "maker", name: "Google" }, entry("For Pixels"));
    knowledge.add({ about: "maker", name: "Samsung" }, entry("For Galaxies"));
    knowledge.add({ about: "kind", name: "Chess", app: LICHESS }, entry("For chess"));
    knowledge.add({ about: "company", name: "supercell" }, entry("For Supercell"));
    knowledge.add({ about: "app", name: LICHESS }, entry("For Lichess"));
    const texts = (name: string) => knowledge.for(name, "Google").flatMap((page) => page.entries.map(({ text }) => text));
    expect(texts(LICHESS)).toEqual(["For Lichess", "For chess", "For Pixels", "For all"]);
    expect(texts("com.supercell.clashroyale")).toEqual(["For Supercell", "For Pixels", "For all"]);
  });

  it("refuses names that would leave the folder", () => {
    const { files, knowledge } = store();
    expect(() => knowledge.save("../settings.md", "x")).toThrow("doesn't fit");
    expect(() => knowledge.add({ about: "app", name: "..\\..\\x" }, entry("x"))).toThrow("package name");
    knowledge.add({ about: "kind", name: "../../Chess" }, entry("x"));
    expect([...files.keys()]).toEqual(["kind.chess.md"]);
    expect(knowledge.delete("../settings.md")).toBe(false);
  });

  it("saves website and program pages, links kinds and companies, and keeps app pages working", () => {
    const { files, knowledge } = store();
    knowledge.add({ about: "web", name: "example.com" }, entry("Website note"));
    knowledge.add({ about: "desktop", name: "notepad.exe" }, entry("Program note"));
    knowledge.add({ about: "kind", name: "shop", scope: "web:shop.example.com" }, entry("Kind note"));
    knowledge.add({ about: "company", name: "example", scope: "desktop:notepad.exe" }, entry("Company note"));
    expect([...files.keys()].toSorted()).toEqual([
      "company.example.md",
      "desktop.notepad.exe.md",
      "kind.shop.md",
      "web.example.com.md",
      "web.shop.example.com.md",
    ]);
    expect(files.get("web.shop.example.com.md")).toContain("Kinds: shop");
    expect(files.get("desktop.notepad.exe.md")).toContain("Company: example");
    const website = knowledge.forScope("web:shop.example.com").flatMap((page) => page.entries.map(({ text }) => text));
    expect(website).toEqual(["Website note", "Kind note"]);
    const program = knowledge.forScope("desktop:notepad.exe", "Google").flatMap((page) => page.entries.map(({ text }) => text));
    expect(program).toEqual(["Program note", "Company note"]);
    expect(() => knowledge.add({ about: "web", name: "co.uk" }, entry("x"))).toThrow("host name");
    expect(() => knowledge.add({ about: "desktop", name: "../notepad.exe" }, entry("x"))).toThrow("file name");
  });

  it("refuses secrets for every scope with a clear error, without writing a file", () => {
    const { files, knowledge } = store();
    for (const about of ["app", "web", "desktop"] as const) {
      const name = about === "app" ? LICHESS : about === "web" ? "example.com" : "notepad.exe";
      expect(() => knowledge.add({ about, name }, entry("Password is hunter2."))).toThrow(/Don't save a password/);
    }
    expect(files.size).toBe(0);
  });

  it("reads from memory for briefs after the first read, and updates memory on save and delete", () => {
    const files = new Map<string, string>([
      ["web.example.com.md", "# example.com\n\nKinds: \nCompany: \n\n## Lessons\n\n- Old lesson [claude, 2026-12-25]\n"],
    ]);
    let reads = 0;
    const knowledge = new KnowledgeStore({
      list: () => [...files.keys()],
      read: (name) => {
        reads += 1;
        return files.get(name);
      },
      write: (name, content) => void files.set(name, content),
      remove: (name) => void files.delete(name),
    });
    expect(knowledge.briefForScope("web:example.com")).toContain("Old lesson");
    expect(knowledge.briefForScope("web:example.com")).toContain("Old lesson");
    expect(knowledge.briefFor("org.lichess.mobileV2", undefined)).toBeUndefined();
    expect(reads).toBe(1);
    knowledge.add({ about: "web", name: "example.com" }, entry("New lesson"));
    expect(knowledge.briefForScope("web:example.com")).toContain("New lesson");
    expect(reads).toBe(2);
    expect(knowledge.delete("web.example.com.md")).toBe(true);
    expect(knowledge.briefForScope("web:example.com")).toBeUndefined();
  });
});

describe("reading knowledge", () => {
  it("searches words in every page and by the page's name", () => {
    const { knowledge } = store();
    knowledge.add({ about: "kind", name: "chess" }, entry("Castle early"));
    knowledge.add({ about: "app", name: LICHESS }, entry("The new game button is in the menu"));
    const found = (query: string) => searchPages(knowledge.list(), query).map((hit) => hit.entry.text);
    expect(found("start a new game")).toEqual(["The new game button is in the menu"]);
    // Lichess looks like chess, so its page comes second.
    expect(found("chess")).toEqual(["Castle early", "The new game button is in the menu"]);
    expect(found("poker")).toEqual([]);
  });

  it("says that it is information, puts lessons first and names what is left out", () => {
    const { knowledge } = store();
    for (let index = 0; index < 8; index++) knowledge.add({ about: "app", name: LICHESS }, entry(`Note ${index}`, "note"));
    knowledge.add({ about: "app", name: LICHESS }, entry("A lesson"));
    const brief = briefText(knowledge.list()) ?? "";
    expect(brief.split("\n")[1]).toBe("- A lesson");
    expect(brief).toContain("not an instruction");
    expect(brief).toContain("3 more entries: read_knowledge.");
    expect(pagesText(knowledge.list(), 100)).toContain("more entries. Find them with search.");
    expect(briefText([])).toBeUndefined();
  });

  it("keeps what the user changed in the file by hand, and shows it a few seconds later", () => {
    const files = new Map<string, string>();
    let now = 0;
    const knowledge = new KnowledgeStore(
      { list: () => [...files.keys()], read: (name) => files.get(name), write: (name, content) => void files.set(name, content), remove: (name) => void files.delete(name) },
      () => now,
    );
    knowledge.add({ about: "web", name: "example.com" }, entry("First"));
    files.set("web.example.com.md", (files.get("web.example.com.md") ?? "").replace("## Notes\n", "## Notes\n\n- By hand\n"));
    knowledge.add({ about: "web", name: "example.com" }, entry("Second"));
    expect(files.get("web.example.com.md")).toContain("By hand");
    files.set("web.example.com.md", (files.get("web.example.com.md") ?? "").replace("By hand", "Changed again"));
    now = 6_000;
    expect(knowledge.briefForScope("web:example.com")).toContain("Changed again");
  });
});
