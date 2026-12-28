export interface SchemaIssue {
  readonly path: readonly PropertyKey[];
  readonly code: string;
  readonly message: string;
  readonly keys?: readonly string[];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function nodeIdAtPath(input: unknown, path: readonly PropertyKey[]): string | undefined {
  let current: unknown = input;
  let found: string | undefined;
  for (const key of path) {
    if (typeof key === "number") {
      if (!Array.isArray(current)) {
        current = undefined;
        break;
      }
      current = current[key];
    } else {
      if (!isRecord(current) || typeof key !== "string") {
        current = undefined;
        break;
      }
      current = current[key];
    }
    if (isRecord(current) && typeof current.id === "string" && typeof current.piece === "string") {
      found = current.id;
    }
  }
  return found;
}

export function issueMessage(issue: SchemaIssue): string {
  if (issue.code === "unrecognized_keys" && issue.keys !== undefined && issue.keys.length > 0) {
    const names = issue.keys.map((key) => `"${key}"`).join(", ");
    return `Remove unknown field${issue.keys.length === 1 ? "" : "s"} ${names}.`;
  }
  return issue.message;
}
