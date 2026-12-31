/**
 * The maker name written into a macro. Agents may not use the user's reserved names,
 * because isUsersOwn trusts the name "user".
 */
export function macroMaker(name: string, agent = false): string {
  const trimmed = name.trim();
  if (!agent) return trimmed;
  const lower = trimmed.toLocaleLowerCase();
  if (lower === "user" || lower === "you") return `agent ${lower}`;
  return trimmed;
}

/** Adds a maker to changedBy without repeats, and without cutting away another maker's name. */
export function withChangedBy(existing: readonly string[] | undefined, maker: string): string[] {
  const name = maker.trim();
  const list = [...(existing ?? [])];
  if (name === "" || list.includes(name)) return list;
  list.push(name);
  return list;
}
