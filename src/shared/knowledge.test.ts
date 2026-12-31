import { describe, expect, it } from "vitest";
import { addEntry, applicableTo, knowledgeFileName, newPage, parseFileName, parsePage, sensitiveKind } from "./knowledge.js";

describe("knowledge pages per scope", () => {
  it("names website and program pages next to app pages, and keeps old files working", () => {
    expect(knowledgeFileName("app", "org.lichess.mobileV2")).toBe("app.org.lichess.mobileV2.md");
    expect(knowledgeFileName("web", "example.com")).toBe("web.example.com.md");
    expect(knowledgeFileName("web", "Shop.Example.COM")).toBe("web.shop.example.com.md");
    expect(knowledgeFileName("desktop", "notepad.exe")).toBe("desktop.notepad.exe.md");
    expect(parseFileName("app.org.lichess.mobileV2.md")).toEqual({ about: "app", name: "org.lichess.mobileV2" });
    expect(parseFileName("web.example.com.md")).toEqual({ about: "web", name: "example.com" });
    expect(parseFileName("desktop.notepad.exe.md")).toEqual({ about: "desktop", name: "notepad.exe" });
  });

  it("refuses path tricks, odd host names and public suffixes", () => {
    for (const [about, name] of [
      ["web", "co.uk"],
      ["web", "github.io"],
      ["web", "a..example.com"],
      ["web", "-bad.example.com"],
      ["web", "example.com."],
      ["web", "example.com/path"],
      ["web", "user@example.com"],
      ["desktop", "../notes.exe"],
      ["desktop", "C:\\notes.exe"],
      ["desktop", ".."],
      ["desktop", "notes:thing.exe"],
    ] as const) {
      expect(knowledgeFileName(about, name)).toBeUndefined();
    }
    for (const file of ["web.Example.com.md", "web.co.uk.md", "web.example.com/../x.md", "desktop...md"]) {
      expect(parseFileName(file)).toBeUndefined();
    }
  });

  it("notes kinds and companies on website and program pages", () => {
    const shop = `# shop.example.com\n\nKinds: shopping\nCompany: example\n\n## Notes\n\n- Search at the top [claude, 2026-12-30]\n`;
    expect(parsePage("web.shop.example.com.md", shop)).toMatchObject({
      about: "web",
      name: "shop.example.com",
      kinds: ["shopping"],
      companies: ["example"],
      entries: [{ text: "Search at the top" }],
    });
    const notes = `# notepad.exe\n\nKinds: editor\nCompany: microsoft\n\n## Lessons\n\n- Save first [claude, 2026-12-30]\n`;
    expect(parsePage("desktop.notepad.exe.md", notes)).toMatchObject({
      about: "desktop",
      name: "notepad.exe",
      kinds: ["editor"],
      companies: ["microsoft"],
    });
  });

  it("applies a website page to its subdomains, with the subdomain's page first", () => {
    const pages = [
      parsePage("web.example.com.md", newPage("web", "example.com") + "- Site wide [agent, 2026-12-30]\n"),
      parsePage(
        "web.shop.example.com.md",
        "# shop.example.com\n\nKinds: shopping\nCompany: example\n\n## Lessons\n\n- Shop only [agent, 2026-12-30]\n",
      ),
      parsePage("web.other.com.md", newPage("web", "other.com") + "- Other [agent, 2026-12-30]\n"),
      parsePage("kind.shopping.md", newPage("kind", "shopping") + "- Kind note [agent, 2026-12-30]\n"),
      parsePage("company.example.md", newPage("company", "example") + "- Company note [agent, 2026-12-30]\n"),
      parsePage("maker.google.md", newPage("maker", "google") + "- Maker note [agent, 2026-12-30]\n"),
      parsePage("everything.md", newPage("everything", "everything") + "- Everywhere [agent, 2026-12-30]\n"),
    ].filter((page) => page !== undefined);
    const texts = applicableTo(pages, "web:shop.example.com").flatMap((page) => page.entries.map((entry) => entry.text));
    expect(texts[0]).toBe("Shop only");
    expect(texts[1]).toBe("Site wide");
    expect(texts).toContain("Kind note");
    expect(texts).toContain("Company note");
    expect(texts).not.toContain("Maker note");
    expect(texts).toContain("Everywhere");
    expect(texts).not.toContain("Other");
  });

  it("applies program pages by their file name, with kinds, companies and everything, never a maker", () => {
    const pages = [
      parsePage("desktop.notepad.exe.md", `# notepad.exe\n\nKinds: editor\nCompany: microsoft\n\n## Notes\n- Save with Ctrl+S [agent, 2026-12-30]\n`),
      parsePage("kind.editor.md", `# All editor apps\n\n## Notes\n- Kind note [agent, 2026-12-30]\n`),
      parsePage("company.microsoft.md", `# All apps by microsoft\n\n## Notes\n- Company note [agent, 2026-12-30]\n`),
      parsePage("maker.google.md", `# All phones by google\n\n## Notes\n- Maker note [agent, 2026-12-30]\n`),
      parsePage("everything.md", `# Every app and phone\n\n## Notes\n- Everywhere [agent, 2026-12-30]\n`),
    ].filter((page) => page !== undefined);
    const texts = applicableTo(pages, "desktop:notepad.exe", "google").flatMap((page) => page.entries.map((entry) => entry.text));
    expect(texts).toEqual(["Save with Ctrl+S", "Kind note", "Company note", "Everywhere"]);
  });
});

describe("saving knowledge safely", () => {
  it("refuses passwords, tokens, e-mail addresses, phone numbers and card numbers with clear errors", () => {
    for (const [text, kind] of [
      ["The password is hunter2.", "password"],
      ["Use Bearer abcdef123456 for the request.", "token"],
      ["Ask at help@example.com for a reset.", "e-mail address"],
      ["Call +1 555 123 4567 for support.", "phone number"],
      ["Card 4111 1111 1111 1111 pays for it.", "card number"],
    ] as const) {
      expect(sensitiveKind(text)).toBe(kind);
      expect(() => addEntry(newPage("web", "example.com"), { type: "lesson", text, by: "claude", date: "2026-12-30" })).toThrow(
        /Don't save/,
      );
    }
  });

  it("lets ordinary sentences with prices, dates, versions and element numbers pass", () => {
    for (const text of [
      "The Pro plan costs 12.99 euros a month, or 1,299.00 a year.",
      "Offer ends 2026-12-30 and the event is on 30.12.2026.",
      "Version 14.2.1 is newer than 3.10.1234567.",
      "Tap element 12, then element 4 in the list.",
      "The password reset link is under Settings.",
      "The box shows EAN 4548736132610, order 123456789 and 1234567890 views.",
    ]) {
      expect(sensitiveKind(text)).toBeUndefined();
      expect(() => addEntry(newPage("web", "example.com"), { type: "lesson", text, by: "claude", date: "2026-12-30" })).not.toThrow();
    }
  });

  it("takes the address of an ordinary article as a source, but not one with a sign-in in it", () => {
    const save = (source: string): unknown => addEntry(newPage("web", "example.com"), { type: "research", text: "Tested in November", by: "claude", date: "2026-12-30", source });
    expect(() => save("https://example.com/roundup/best-noise-cancelling-earbuds-2026-expert-tested")).not.toThrow();
    expect(() => save("https://example.com/item/123456789012345?variant=4548736132610")).not.toThrow();
    expect(() => save("https://example.com/item?access_token=abc123")).toThrow("Don't save a token");
  });
});
