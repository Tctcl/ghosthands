/** Homebrew menu (hbmenu) configuration checks and fixes for the Switch SD folder. */

export const HOMEBREW_MODE_EXPLANATION =
  "Album opens the homebrew menu in applet mode with less memory. Holding R while launching a game opens it in full-memory mode for larger homebrew.";

const TAKEOVER_KEYS = ["override_key", "override_any_app_key", "override_key_0", "override_key_1", "override_key_2", "override_key_3", "override_key_4", "override_key_5", "override_key_6", "override_key_7"];

function normalizeKey(key: string): string {
  return key.trim().toLowerCase();
}

/** Parses the [hbl_config] section enough to read the title takeover key. */
export function parseHblConfig(text: string | undefined): Map<string, string> {
  const values = new Map<string, string>();
  if (text === undefined) return values;
  let inSection = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith(";") || line.startsWith("#")) continue;
    const section = /^\[([^\]]+)\]$/.exec(line);
    if (section !== null) {
      inSection = (section[1] ?? "").trim().toLowerCase() === "hbl_config";
      continue;
    }
    if (!inSection) continue;
    const equals = line.indexOf("=");
    if (equals < 0) continue;
    values.set(normalizeKey(line.slice(0, equals)), line.slice(equals + 1).trim());
  }
  return values;
}

/** True when override_config.ini makes holding R on a game open hbmenu (title takeover). */
export function hasTitleTakeoverKey(text: string | undefined): boolean {
  const config = parseHblConfig(text);
  if (config.get("override_any_app")?.toLowerCase() === "false") return false;
  return TAKEOVER_KEYS.some((key) => config.get(key)?.toUpperCase() === "R");
}

/** Adds or repairs the [hbl_config] title takeover keys without dropping other settings. */
export function mergeHomebrewOverrideConfig(existing: string | undefined): string {
  const desired: ReadonlyArray<readonly [string, string]> = [
    ["override_any_app", "true"],
    ["override_any_app_key", "R"],
  ];
  if (existing === undefined || existing.trim() === "") {
    return `[hbl_config]\n${desired.map(([key, value]) => `${key}=${value}`).join("\n")}\n`;
  }
  const lines = existing.replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n");
  const headerIndex = lines.findIndex((line) => /^\s*\[hbl_config\]\s*$/i.test(line));
  if (headerIndex < 0) {
    const prefix = existing.endsWith("\n") ? existing : `${existing}\n`;
    return `${prefix}[hbl_config]\n${desired.map(([key, value]) => `${key}=${value}`).join("\n")}\n`;
  }
  let end = lines.length;
  for (let index = headerIndex + 1; index < lines.length; index++) {
    if (/^\s*\[[^\]]+\]\s*$/.test(lines[index] ?? "")) {
      end = index;
      break;
    }
  }
  const seen = new Set<string>();
  const body = lines.slice(headerIndex + 1, end).map((line) => {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith(";") || trimmed.startsWith("#")) return line;
    const equals = line.indexOf("=");
    if (equals < 0) return line;
    const key = normalizeKey(line.slice(0, equals));
    const match = desired.find(([name]) => name === key);
    if (match !== undefined) {
      seen.add(key);
      return `${match[0]}=${match[1]}`;
    }
    if (key === "override_key") {
      seen.add("override_key");
      return "override_key=R";
    }
    if (key === "override_any_app" || key === "override_any_app_key") return line;
    return line;
  });
  for (const [key, value] of desired) {
    if (!seen.has(key)) body.push(`${key}=${value}`);
  }
  return [...lines.slice(0, headerIndex + 1), ...body, ...lines.slice(end)].join("\n");
}
