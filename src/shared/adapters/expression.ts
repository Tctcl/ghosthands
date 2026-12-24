/**
 * The small language for conditions such as `elixir >= cost[card1] and enemyLeft < 300`.
 * Parsed here and never run as code. A value that couldn't be read is unknown, and an
 * unknown answer is never true, so nothing happens on a guess.
 */
export type AdapterValue = number | string | boolean;

export type Expression =
  | { readonly kind: "value"; readonly value: AdapterValue }
  | { readonly kind: "name"; readonly name: string }
  | { readonly kind: "lookup"; readonly table: string; readonly key: Expression }
  | { readonly kind: "not"; readonly of: Expression }
  | { readonly kind: "and" | "or"; readonly left: Expression; readonly right: Expression }
  | { readonly kind: "compare"; readonly operator: CompareOperator; readonly left: Expression; readonly right: Expression }
  | { readonly kind: "sum"; readonly sign: 1 | -1; readonly left: Expression; readonly right: Expression };

type CompareOperator = "==" | "!=" | "<" | "<=" | ">" | ">=";

export interface ExpressionScope {
  value(name: string): AdapterValue | undefined;
  table(name: string, key: string): AdapterValue | undefined;
}

export const MAX_EXPRESSION_LENGTH = 300;
const MAX_DEPTH = 20;
const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|"([^"]*)"|'([^']*)'|([A-Za-z_]\w*)|(==|!=|<=|>=|[<>()[\]+-]))/y;

interface Token {
  readonly kind: "number" | "text" | "word" | "symbol";
  readonly text: string;
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.trimEnd().length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(source);
    if (match === null) throw new Error(`The condition has something unexpected at "${source.slice(at).trim().slice(0, 20)}".`);
    if (match[1] !== undefined) tokens.push({ kind: "number", text: match[1] });
    else if (match[2] !== undefined || match[3] !== undefined) tokens.push({ kind: "text", text: match[2] ?? match[3] ?? "" });
    else if (match[4] !== undefined) tokens.push({ kind: "word", text: match[4] });
    else tokens.push({ kind: "symbol", text: match[5] ?? "" });
  }
  return tokens;
}

const COMPARE: ReadonlySet<string> = new Set(["==", "!=", "<", "<=", ">", ">="]);

function isCompare(text: string): text is CompareOperator {
  return COMPARE.has(text);
}

/** Parses a condition, or throws an error that says what is wrong with it. */
export function parseExpression(source: string): Expression {
  if (source.length > MAX_EXPRESSION_LENGTH) throw new Error(`Keep a condition under ${MAX_EXPRESSION_LENGTH} characters.`);
  const tokens = tokenize(source);
  let position = 0;
  let depth = 0;
  const peek = (): Token | undefined => tokens[position];
  const take = (text: string): boolean => {
    const token = peek();
    if (token === undefined || token.text !== text || token.kind === "text" || token.kind === "number") return false;
    position++;
    return true;
  };
  const expect = (text: string): void => {
    if (!take(text)) throw new Error(`The condition is missing "${text}"${peek() === undefined ? " at the end" : ` before "${peek()?.text}"`}.`);
  };

  const primary = (): Expression => {
    if (++depth > MAX_DEPTH) throw new Error("The condition is nested too deeply.");
    try {
      if (take("(")) {
        const inner = either();
        expect(")");
        return inner;
      }
      if (take("not")) return { kind: "not", of: primary() };
      if (take("-")) return { kind: "sum", sign: -1, left: { kind: "value", value: 0 }, right: primary() };
      const token = peek();
      if (token === undefined) throw new Error("The condition ends too early.");
      position++;
      if (token.kind === "number") return { kind: "value", value: Number(token.text) };
      if (token.kind === "text") return { kind: "value", value: token.text };
      if (token.kind === "symbol" || token.text === "and" || token.text === "or") {
        throw new Error(`The condition has "${token.text}" where a value should be.`);
      }
      if (token.text === "true" || token.text === "false") return { kind: "value", value: token.text === "true" };
      if (take("[")) {
        const key = either();
        expect("]");
        return { kind: "lookup", table: token.text, key };
      }
      return { kind: "name", name: token.text };
    } finally {
      depth--;
    }
  };
  const sum = (): Expression => {
    let left = primary();
    for (;;) {
      if (take("+")) left = { kind: "sum", sign: 1, left, right: primary() };
      else if (take("-")) left = { kind: "sum", sign: -1, left, right: primary() };
      else return left;
    }
  };
  const comparison = (): Expression => {
    const left = sum();
    const token = peek();
    if (token?.kind !== "symbol" || !isCompare(token.text)) return left;
    position++;
    return { kind: "compare", operator: token.text, left, right: sum() };
  };
  const both = (): Expression => {
    let left = comparison();
    while (take("and")) left = { kind: "and", left, right: comparison() };
    return left;
  };
  const either = (): Expression => {
    let left = both();
    while (take("or")) left = { kind: "or", left, right: both() };
    return left;
  };

  const result = either();
  const rest = peek();
  if (rest !== undefined) throw new Error(`The condition has "${rest.text}" where it should end or continue with and/or.`);
  return result;
}

/** The result, or undefined when a value it depends on is unknown. */
export function evaluate(expression: Expression, scope: ExpressionScope): AdapterValue | undefined {
  switch (expression.kind) {
    case "value":
      return expression.value;
    case "name":
      return scope.value(expression.name);
    case "lookup": {
      const key = evaluate(expression.key, scope);
      return key === undefined ? undefined : scope.table(expression.table, String(key));
    }
    case "not": {
      const value = evaluate(expression.of, scope);
      return value === undefined ? undefined : value !== true;
    }
    case "and":
    case "or": {
      const decided = expression.kind === "or";
      const left = evaluate(expression.left, scope);
      if (left === decided) return decided;
      const right = evaluate(expression.right, scope);
      if (right === decided) return decided;
      return left === undefined || right === undefined ? undefined : !decided;
    }
    case "sum": {
      const left = evaluate(expression.left, scope);
      const right = evaluate(expression.right, scope);
      return typeof left === "number" && typeof right === "number" ? left + expression.sign * right : undefined;
    }
    case "compare": {
      const left = evaluate(expression.left, scope);
      const right = evaluate(expression.right, scope);
      if (left === undefined || right === undefined) return undefined;
      if (expression.operator === "==") return left === right;
      if (expression.operator === "!=") return left !== right;
      if (typeof left !== "number" || typeof right !== "number") return undefined;
      if (expression.operator === "<") return left < right;
      if (expression.operator === "<=") return left <= right;
      if (expression.operator === ">") return left > right;
      return left >= right;
    }
  }
}

/** Every value name a condition uses, so unknown names can be refused before it runs. */
export function namesIn(expression: Expression): ReadonlySet<string> {
  const names = new Set<string>();
  const visit = (e: Expression): void => {
    if (e.kind === "name") names.add(e.name);
    else if (e.kind === "lookup") visit(e.key);
    else if (e.kind === "not") visit(e.of);
    else if (e.kind !== "value") {
      visit(e.left);
      visit(e.right);
    }
  };
  visit(expression);
  return names;
}
