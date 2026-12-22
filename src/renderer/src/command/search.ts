export interface Searchable {
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly keywords?: readonly string[] | undefined;
}

function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function isBoundary(text: string, index: number): boolean {
  if (index === 0) return true;
  const previous = text[index - 1];
  return previous === " " || previous === "/" || previous === "·" || previous === "-" || previous === ":" || previous === "_";
}

/** Scores one query text against one candidate text. Higher is better, undefined when it doesn't match. */
export function fuzzyScoreText(queryText: string, candidateText: string): number | undefined {
  const query = normalize(queryText);
  const text = normalize(candidateText);
  if (query === "") return 0;
  if (text === "") return undefined;
  if (text === query) return 1000;
  if (text.startsWith(query)) return 860 - Math.min(80, text.length - query.length);
  const substringAt = text.indexOf(query);
  if (substringAt !== -1) {
    const boundaryBonus = isBoundary(text, substringAt) ? 80 : 0;
    return 620 + boundaryBonus - Math.min(80, substringAt * 4) - Math.min(40, text.length - query.length) * 0.25;
  }

  let cursor = 0;
  let score = 180;
  let previousMatch = -2;
  let firstMatch = -1;
  let matched = 0;
  for (let i = 0; i < query.length; i += 1) {
    const character = query[i];
    if (character === " ") continue;
    let found = -1;
    for (let j = cursor; j < text.length; j += 1) {
      if (text[j] === character) {
        found = j;
        break;
      }
    }
    if (found === -1) return undefined;
    if (firstMatch === -1) firstMatch = found;
    if (found === previousMatch + 1) score += 14;
    if (isBoundary(text, found)) score += 10;
    score -= Math.min(8, found - cursor) * 1.5;
    previousMatch = found;
    cursor = found + 1;
    matched += 1;
  }
  if (matched === 0) return 0;
  score -= Math.max(0, firstMatch) * 2;
  score -= Math.min(30, text.length - query.length) * 0.2;
  return Math.max(1, score);
}

function scoreField(query: string, text: string | undefined, multiplier: number): number | undefined {
  if (text === undefined || text.trim() === "") return undefined;
  const score = fuzzyScoreText(query, text);
  return score === undefined ? undefined : score * multiplier;
}

function scoreTokens(query: string, item: Searchable): number | undefined {
  const tokens = normalize(query).split(" ").filter((token) => token !== "");
  if (tokens.length === 0) return 0;
  let total = 0;
  for (const token of tokens) {
    const candidates: Array<number | undefined> = [
      scoreField(token, item.title, 1),
      scoreField(token, item.subtitle, 0.55),
      ...(item.keywords ?? []).map((keyword) => scoreField(token, keyword, 0.62)),
    ];
    const best = candidates.filter((value): value is number => value !== undefined).reduce<number | undefined>(
      (top, value) => (top === undefined || value > top ? value : top),
      undefined,
    );
    if (best === undefined) return undefined;
    total += best;
  }
  return total / tokens.length;
}

/** Score a whole query against a searchable item, combining title, subtitle and keywords. */
export function scoreSearchable(query: string, item: Searchable): number | undefined {
  const normalized = normalize(query);
  if (normalized === "") return 0;
  const tokenScore = scoreTokens(normalized, item);
  if (tokenScore === undefined) return undefined;
  const phraseTitle = fuzzyScoreText(normalized, item.title);
  let phraseBonus = 0;
  if (phraseTitle !== undefined) {
    phraseBonus = phraseTitle >= 1000 ? 400 : phraseTitle >= 800 ? 220 : phraseTitle >= 600 ? 120 : 0;
  }
  return tokenScore + phraseBonus;
}

/** Fuzzy ranks items by query, preserving input order for ties and for an empty query. */
export function rankByQuery<T extends Searchable>(query: string, items: readonly T[]): T[] {
  if (normalize(query) === "") return [...items];
  const scored: Array<{ readonly item: T; readonly score: number; readonly order: number }> = [];
  items.forEach((item, order) => {
    const score = scoreSearchable(query, item);
    if (score !== undefined) scored.push({ item, score, order });
  });
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.map((entry) => entry.item);
}
