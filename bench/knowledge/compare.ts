/**
 * Compares ways to find the right knowledge. Run: node bench/knowledge/compare.ts [model folders]
 * Shows how often an answer is among the first five results, how much text an agent has to read
 * for it, and what comes back when no note fits.
 */
import { readFileSync } from "node:fs";
import { METHODS, prepare, type Note } from "./methods.ts";

const read = (name: string): string[][] =>
  readFileSync(new URL(name, import.meta.url), "utf8")
    .split(/\r?\n/)
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => line.split("|").map((part) => part.trim()));

const KINDS: Readonly<Record<string, readonly string[]>> = {
  "org.lichess.mobileV2": ["chess"], "com.ebay.mobile": ["shop"], "com.whatsapp": ["messenger"], "com.instagram.android": ["messenger"],
};
const notes: Note[] = read("notes.txt").map(([id = "", page = "", text = ""]) => ({ id, page, text }));
const questions = read("questions.txt").map(([type = "", app = "", text = "", answers = ""]) => ({ type, app, text, answers: answers.split(" ").filter((id) => id !== "") }));
const ids = new Set(notes.map(({ id }) => id));
for (const { answers, text } of questions) for (const id of answers) if (!ids.has(id)) throw new Error(`${text}: no note ${id}`);

const fits = (app: string) => ({ page }: Note): boolean =>
  page === `app.${app}` || page === "everything" || page === "maker.google" ||
  (KINDS[app] ?? []).some((kind) => page === `kind.${kind}`) || (page.startsWith("company.") && app.includes(`.${page.slice(8)}.`));

const TYPES = ["same", "other", "german", "typo"];
const percent = (part: number, whole: number): string => `${Math.round((100 * part) / Math.max(1, whole))}%`.padStart(5);
await prepare(notes, questions.map(({ text }) => text), process.argv.slice(2));

for (const scope of ["all notes", "notes for the app"] as const) {
  console.log(`\nSearching ${scope}`);
  console.log(`${"method".padEnd(26)}${TYPES.map((type) => type.padStart(8)).join("")}   total  first  words read  none: words   ms`);
  for (const [name, find] of Object.entries(METHODS)) {
    const hits: Record<string, number> = {};
    let [first, words, noneWords] = [0, 0, 0];
    const started = performance.now();
    for (const { type, app, text, answers } of questions) {
      const found = find(text, scope === "all notes" ? notes : notes.filter(fits(app)));
      const size = found.reduce((sum, note) => sum + note.text.split(" ").length, 0);
      if (type === "none") noneWords += size;
      else {
        words += size;
        if (found.some(({ id }) => answers.includes(id))) hits[type] = (hits[type] ?? 0) + 1;
        if (answers.includes(found[0]?.id ?? "")) first++;
      }
    }
    const ms = (performance.now() - started) / questions.length;
    const answered = questions.filter(({ type }) => type !== "none").length;
    const total = Object.values(hits).reduce((sum, value) => sum + value, 0);
    const columns = TYPES.map((type) => percent(hits[type] ?? 0, questions.filter((question) => question.type === type).length).padStart(8)).join("");
    console.log(
      `${name.padEnd(26)}${columns}  ${percent(total, answered)}  ${percent(first, answered)}  ${Math.round(words / answered).toString().padStart(10)}  ${Math.round(noneWords / (questions.length - answered)).toString().padStart(11)}  ${ms.toFixed(2)}`,
    );
  }
}
