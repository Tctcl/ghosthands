/** Words that say nothing about the topic, in English and German. */
const FILLER = new Set(
  "a an and are as at be but by can cannot could did do does for from get has have how i if in into is it its just me my not of on one or so that the their them then there this to up use was what when where which who why will with without you your der die das ein eine einen zu nach soll im und ohne einer wie ich".split(" "),
);

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Cuts common English endings, so "messages" finds "message" and "scheduled" finds "schedule". */
function stem(word: string): string {
  if (word.length < 5) return word.replace(/s$/, "");
  return word.replace(/(ations|ation|ings|ing|ies|ied|es|ed|s|e|y)$/, "").replace(/(.)\1$/, "$1");
}

function terms(text: string): string[] {
  const all = words(text);
  const telling = all.filter((word) => !FILLER.has(word));
  return (telling.length > 0 ? telling : all).map(stem);
}

function threes(word: string): Set<string> {
  const padded = ` ${word} `;
  return new Set(Array.from({ length: padded.length - 2 }, (_, index) => padded.slice(index, index + 3)));
}

/** From 0 to 1. Words that look alike count too, so a typo still finds its note. */
function alike(a: string, b: string): number {
  if (a === b) return 1;
  if (Math.min(a.length, b.length) < 4) return 0;
  if (a.startsWith(b) || b.startsWith(a)) return 0.8;
  const [left, right] = [threes(a), threes(b)];
  const share = (2 * [...left].filter((part) => right.has(part)).length) / (left.size + right.size);
  return share >= 0.45 ? share * 0.8 : 0;
}

/**
 * Finds the texts that fit a question, best first (BM25: rare words count more, long texts less).
 * Compared with other methods in bench/knowledge.
 */
export function searchTexts<T>(items: readonly T[], textOf: (item: T) => string, query: string, limit: number): T[] {
  const wanted = [...new Set(terms(query))];
  const documents = items.map((item) => terms(textOf(item)));
  const average = documents.reduce((sum, document) => sum + document.length, 0) / Math.max(1, documents.length);
  const vocabulary = new Set(documents.flat());
  const scores = documents.map(() => 0);
  for (const word of wanted) {
    const close = new Map([...vocabulary].map((known) => [known, alike(word, known)] as const).filter(([, value]) => value > 0));
    const matches = documents.map((document) => document.reduce((most, item) => Math.max(most, close.get(item) ?? 0), 0));
    const count = matches.filter((value) => value > 0).length;
    const weight = Math.log(1 + (items.length - count + 0.5) / (count + 0.5));
    matches.forEach((match, at) => {
      const length = 0.75 + 0.25 * ((documents[at]?.length ?? 0) / Math.max(1, average));
      scores[at] = (scores[at] ?? 0) + weight * ((match * 2.2) / (match + 1.2 * length));
    });
  }
  return items
    .map((item, at) => ({ item, score: scores[at] ?? 0 }))
    .filter(({ score }) => score > 0)
    .toSorted((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ item }) => item);
}
