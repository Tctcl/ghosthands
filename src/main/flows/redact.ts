import { isRecord } from "../../shared/flows/issue.js";

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function collectSecrets(
  values?: Readonly<Record<string, string>> | undefined,
  extra?: Iterable<string> | undefined,
): string[] {
  const secrets = new Set<string>();
  for (const value of Object.values(values ?? {})) {
    if (value !== "") secrets.add(value);
  }
  if (extra !== undefined) {
    for (const value of extra) {
      if (value !== "") secrets.add(value);
    }
  }
  return [...secrets];
}

/** Replaces every secret in a text, ignoring upper and lower case. */
export function redactText(text: string, secrets: readonly string[]): string {
  let out = text;
  // The longest first, so a short secret inside a longer one doesn't leave the rest of it behind.
  for (const secret of [...secrets].toSorted((a, b) => b.length - a.length)) {
    if (secret === "") continue;
    out = out.replace(new RegExp(escapeRegExp(secret), "giu"), "[hidden]");
  }
  return out;
}

/** Replaces every secret in strings inside a JSON-like value. */
export function redactValue(value: unknown, secrets: readonly string[]): unknown {
  if (typeof value === "string") return redactText(value, secrets);
  if (Array.isArray(value)) return value.map((item) => redactValue(item, secrets));
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = redactValue(item, secrets);
    return out;
  }
  return value;
}
