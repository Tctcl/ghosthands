import { basename } from "node:path";
import { searchTexts } from "../../src/shared/knowledge-search.ts";
import { loadModel } from "./model.ts";

export interface Note {
  readonly id: string;
  readonly page: string;
  readonly text: string;
}
type Find = (query: string, notes: readonly Note[], limit?: number) => readonly Note[];

const TOP = 5;
const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const best = (notes: readonly Note[], score: (note: Note) => number, least = 0, limit = TOP): Note[] =>
  notes.map((note) => ({ note, score: score(note) })).filter((item) => item.score > least).toSorted((a, b) => b.score - a.score).slice(0, limit).map(({ note }) => note);

/** What the app did first: counts words that start the same. */
const wordCount: Find = (query, notes) => {
  const wanted = [...new Set(words(query))];
  return best(notes, (note) => {
    const [text, title] = [words(note.text), words(note.page)];
    return wanted.reduce((sum, word) => sum + (text.some((item) => item.startsWith(word)) ? 1 : title.some((item) => item.startsWith(word)) ? 0.5 : 0), 0);
  });
};

const STOP = new Set("a an and are as at be but by can can't cannot could did do does doesn don for from get has have how i if in into is it its just me my not of on one or so that the their them then there this to up use was what when where which who why will with without you your t s der die das ein eine zu nach soll im in und ohne einer".split(" "));
/** Cuts common English endings, so "messages" finds "message" and "scheduled" finds "schedule". */
const stem = (word: string): string => {
  if (word.length < 5) return word.replace(/s$/, "");
  return word.replace(/(ations|ation|ings|ing|ies|ied|es|ed|s|e|y)$/, "").replace(/(.)\1$/, "$1");
};
const terms = (text: string): string[] => words(text).filter((word) => !STOP.has(word)).map(stem);

const threes = (word: string): Set<string> => {
  const padded = ` ${word} `;
  return new Set(Array.from({ length: padded.length - 2 }, (_, index) => padded.slice(index, index + 3)));
};
const alike = (a: string, b: string): number => {
  if (a === b) return 1;
  if (Math.min(a.length, b.length) < 4) return 0;
  if (a.startsWith(b) || b.startsWith(a)) return 0.8;
  const [left, right] = [threes(a), threes(b)];
  let same = 0;
  for (const part of left) if (right.has(part)) same++;
  const share = (2 * same) / (left.size + right.size);
  return share >= 0.45 ? share * 0.8 : 0;
};

/** BM25: rare words count more, long notes less. Fuzzy also accepts words that look alike. */
const bm25 = (fuzzy: boolean, least = 0): Find => (query, notes, limit) => {
  const wanted = [...new Set(terms(query))];
  const documents = notes.map((note) => terms(`${note.text} ${note.page.replaceAll(".", " ")}`));
  const average = documents.reduce((sum, document) => sum + document.length, 0) / Math.max(1, documents.length);
  const match = (word: string, document: readonly string[]): number =>
    document.reduce((most, item) => Math.max(most, fuzzy ? alike(word, item) : word === item ? 1 : 0), 0);
  const table = wanted.map((word) => documents.map((document) => match(word, document)));
  const weights = table.map((row) => {
    const count = row.filter((value) => value > 0).length;
    return Math.log(1 + (notes.length - count + 0.5) / (count + 0.5));
  });
  const index = new Map(notes.map((note, at) => [note, at]));
  const possible = weights.reduce((sum, weight) => sum + weight, 0);
  return best(notes, (note) => {
    const at = index.get(note) ?? 0;
    const length = 0.75 + 0.25 * ((documents[at]?.length ?? 0) / average);
    const score = table.reduce((sum, row, word) => sum + (weights[word] ?? 0) * (((row[at] ?? 0) * 2.2) / ((row[at] ?? 0) + 1.2 * length)), 0);
    return possible === 0 ? 0 : score / possible;
  }, least, limit);
};

/** Shared groups of three letters across the whole text, without knowing words. */
const letters: Find = (query, notes) => {
  const groups = (text: string): Set<string> => new Set(terms(text).flatMap((word) => [...threes(word)]));
  const documents = new Map(notes.map((note) => [note, groups(note.text)]));
  const count = new Map<string, number>();
  for (const document of documents.values()) for (const group of document) count.set(group, (count.get(group) ?? 0) + 1);
  const wanted = groups(query);
  return best(notes, (note) => {
    const document = documents.get(note) ?? new Set();
    let sum = 0;
    for (const group of wanted) if (document.has(group)) sum += Math.log(notes.length / (count.get(group) ?? 1) + 1);
    return sum / Math.sqrt(document.size + 1);
  });
};

const everything: Find = (_query, notes) => notes;

export const METHODS: Record<string, Find> = {
  "word count (before)": wordCount,
  BM25: bm25(false),
  "BM25 and alike words": bm25(true),
  "in the app now": (query, notes, limit = TOP) => searchTexts(notes, (note) => `${note.text} ${note.page.replaceAll(".", " ")}`, query, limit),
  "groups of letters": letters,
  "no search, give all": everything,
};

/** Mixes rankings by place, not by score: being near the top of several lists counts most. */
const mix = (...finds: readonly Find[]): Find => (query, notes) => {
  const scores = new Map<Note, number>();
  for (const find of finds) {
    find(query, notes, 20).forEach((note, place) => scores.set(note, (scores.get(note) ?? 0) + 1 / (60 + place)));
  }
  return best(notes, (note) => scores.get(note) ?? 0);
};

/** Adds search by meaning for every model folder, alone and mixed with word search. */
export async function prepare(notes: readonly Note[], questions: readonly string[], folders: readonly string[]): Promise<void> {
  for (const folder of folders) {
    const name = basename(folder);
    const started = performance.now();
    const embed = await loadModel(folder);
    const loaded = performance.now();
    const numbers = new Map<string, Float32Array>();
    for (const { text } of notes) numbers.set(`note ${text}`, await embed(text, "note"));
    const noted = performance.now();
    for (const text of questions) numbers.set(`question ${text}`, await embed(text, "question"));
    const asked = performance.now();
    console.log(
      `${name}: loaded in ${Math.round(loaded - started)} ms, ${((noted - loaded) / notes.length).toFixed(1)} ms per note, ${((asked - noted) / questions.length).toFixed(1)} ms per question, ${Math.round(process.memoryUsage.rss() / 1e6)} MB memory`,
    );
    const meaning: Find = (query, among, limit) => {
      const wanted = numbers.get(`question ${query}`);
      return best(among, (note) => numbers.get(`note ${note.text}`)?.reduce((sum, value, at) => sum + value * (wanted?.[at] ?? 0), 0) ?? 0, -1, limit);
    };
    METHODS[`meaning, ${name}`] = meaning;
    METHODS[`mix, ${name}`] = mix(bm25(true), meaning);
  }
}
