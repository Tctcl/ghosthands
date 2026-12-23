/**
 * Pure redaction for log lines and problem reports. It removes tokens, PINs,
 * phone serials, addresses, e-mail addresses, paths with the PC user name, the
 * PC host name and URL query strings. Sensitive values are replaced with
 * stable labels such as phone-1 where a caller passes a label map.
 */

export type SerialLabels = ReadonlyMap<string, string> | Readonly<Record<string, string>>;

export interface RedactOptions {
  /** The PC user's home folder, such as C:\Users\Alice or /home/alice. */
  readonly homeDir?: string | undefined;
  /** The PC user name, when known. */
  readonly userName?: string | undefined;
  /** The PC's host name, when known. */
  readonly hostName?: string | undefined;
  /** Stable per-run labels for known phone serials, such as phone-1. */
  readonly serialLabels?: SerialLabels | undefined;
  /** Extra serials to redact even when they do not match a known format. */
  readonly knownSerials?: readonly string[] | undefined;
}

const IPV4_OCTET = "(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)";
const IPV4_SOURCE = `(?:${IPV4_OCTET}\\.){3}${IPV4_OCTET}`;
const IPV4_PORT = new RegExp(`(?<![\\d.])(${IPV4_SOURCE}):(\\d{1,5})(?!\\d)`, "g");
const IPV4 = new RegExp(`(?<![\\d.])${IPV4_SOURCE}(?![\\d.])`, "g");
const IPV6_BRACKETED = /\[[0-9A-Fa-f:.]+\](?::\d{1,5})?/g;
const IPV6_COMPRESSED =
  /(?<![0-9A-Fa-f:])(?:[0-9A-Fa-f]{1,4}(?::[0-9A-Fa-f]{1,4})*)?::(?:[0-9A-Fa-f]{1,4}(?::[0-9A-Fa-f]{1,4})*)?(?![0-9A-Fa-f:])/g;
const IPV6_FULL = /(?<![0-9A-Fa-f:])(?:[0-9A-Fa-f]{1,4}:){7}[0-9A-Fa-f]{1,4}(?![0-9A-Fa-f:])/g;
const MAC = /\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b/g;
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const URL_QUERY = /([a-z][a-z0-9+.-]*:\/\/[^\s?#]*)\?[^\s#]*/gi;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const GH_TOKEN = /\bgh_[A-Za-z0-9_-]{6,}/g;
const PIN_KEY = /(\b(?:pin|passcode)\b["']?\s*(?:[:=]|is)\s*["']?)[A-Za-z0-9_-]{4,16}(["']?)/gi;
const PIN_WORD = /(\b(?:pin|passcode)\s+)(?:\d{4,12}|[A-Za-z0-9_-]*\d[A-Za-z0-9_-]*)\b/gi;
const MDNS_SERIAL = /\badb-[A-Za-z0-9_-]+\._adb-tls-(?:connect|pairing)\._tcp(?:\.local)?\.?/g;
const EMULATOR_SERIAL = /\bemulator-\d+\b/g;
const ADB_DEVICES_LINE = /^((?=[^\s]*\d)[^\s]+)[ \t]+(device|offline|unauthorized|recovery|sideload|bootloader|host|no permissions)\b/gm;
const ADB_SERIAL_FLAG = /\b-s[ \t]+([^\s"'`]+)/g;
const UPPER_SERIAL = /\b(?=[A-Z0-9]{8,}\b)(?=[A-Z0-9]*[A-Z])(?=[A-Z0-9]*\d)[A-Z0-9]{8,}\b/g;
const WINDOWS_USER_PATH = /\b([A-Za-z]:(?:\\\\|\\|\/)Users(?:\\\\|\\|\/))([^\\/\s"'<>|]+)/gi;
const UNIX_USER_PATH = /(\/(?:home|Users)\/)([^/\s"'<>:]+)/g;

/** adb errors repeat the whole command, which can hold typed text, a pairing code or file names. */
const ADB_COMMAND = /\badb ([^\n]*) (failed(?: with code \d+)?\.)/g;
const NODE_COMMAND = /\bCommand failed: [^\n]*/g;
const PHONE_PATH = /\/(?:sdcard|storage|data\/media|data\/local\/tmp)\/[^'"\n]*/g;

/** Keeps only which adb command it was, such as "adb shell input". */
function adbCommandName(args: string): string {
  const words = args.replace(/^-s \S+ /, "").split(" ");
  const command = words[0] ?? "";
  if (!/^[a-z][a-z-]*$/.test(command)) return "adb command";
  const program = words[1] ?? "";
  if ((command !== "shell" && command !== "exec-out") || !/^[a-z][a-z_]*$/.test(program)) return `adb ${command}`;
  return `adb ${command} ${program}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length;
}

/** A path pattern that accepts single backslashes, escaped backslashes and forward slashes. */
function pathPattern(path: string): RegExp | undefined {
  const segments = path
    .split(/[\\/]+/)
    .map((segment) => segment.trim())
    .filter((segment) => segment !== "");
  if (segments.length === 0) return undefined;
  const separator = String.raw`(?:\\\\|\\|\/)`;
  return new RegExp(segments.map(escapeRegExp).join(separator), "gi");
}

function labelMap(labels: SerialLabels | undefined): Map<string, string> {
  if (labels === undefined) return new Map();
  if (labels instanceof Map) return new Map(labels);
  return new Map(Object.entries(labels));
}

function nextLabelNumber(labels: ReadonlyMap<string, string>): number {
  let max = 0;
  for (const label of labels.values()) {
    const match = /^phone-(\d+)$/.exec(label);
    if (match?.[1] !== undefined) {
      const value = Number.parseInt(match[1], 10);
      if (Number.isFinite(value) && value > max) max = value;
    }
  }
  return max + 1;
}

function serializeForMatch(text: string): string {
  // Tokens can contain uppercase alphanumeric runs that look like a serial.
  // Blank them out while keeping offsets so serial discovery ignores them.
  return text
    .replace(BEARER, (match) => " ".repeat(match.length))
    .replace(GH_TOKEN, (match) => " ".repeat(match.length));
}

function isLoopbackIpv4(address: string): boolean {
  return address.startsWith("127.") || address.startsWith("0.") || address === "255.255.255.255";
}

function isValidIpv4(address: string): boolean {
  const parts = address.split(".");
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const value = Number.parseInt(part, 10);
    return value >= 0 && value <= 255;
  });
}

function collect(text: string, pattern: RegExp, group = 0): Array<{ readonly value: string; readonly index: number }> {
  const found: Array<{ readonly value: string; readonly index: number }> = [];
  for (const match of text.matchAll(pattern)) {
    const value = match[group];
    if (value === undefined || value === "") continue;
    const index = match.index ?? 0;
    found.push({ value, index });
  }
  return found;
}

/**
 * Finds phone serial candidates in text: known serials plus mDNS names,
 * IP:port Wi-Fi serials, emulator names, adb device columns, -s values and
 * common uppercase device serials.
 */
export function extractSerials(text: string, knownSerials: readonly string[] = []): string[] {
  const masked = serializeForMatch(text);
  const found: Array<{ readonly value: string; readonly index: number }> = [];
  for (const serial of knownSerials) {
    if (serial === "") continue;
    const index = text.indexOf(serial);
    if (index !== -1) found.push({ value: serial, index });
  }
  found.push(...collect(masked, MDNS_SERIAL));
  for (const match of masked.matchAll(IPV4_PORT)) {
    const address = match[1];
    const full = match[0];
    if (address === undefined || full === undefined) continue;
    if (!isValidIpv4(address) || isLoopbackIpv4(address)) continue;
    found.push({ value: full, index: match.index ?? 0 });
  }
  found.push(...collect(masked, EMULATOR_SERIAL));
  found.push(...collect(masked, ADB_DEVICES_LINE, 1));
  for (const match of masked.matchAll(ADB_SERIAL_FLAG)) {
    const value = match[1];
    if (value === undefined || value.startsWith("-")) continue;
    found.push({ value, index: (match.index ?? 0) + match[0].length - value.length });
  }
  found.push(...collect(masked, UPPER_SERIAL));

  found.sort((a, b) => a.index - b.index);
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const entry of found) {
    if (seen.has(entry.value)) continue;
    if (entry.value.length === 0) continue;
    seen.add(entry.value);
    ordered.push(entry.value);
  }
  return ordered;
}

function redactSerialValues(text: string, options: RedactOptions): string {
  const labels = labelMap(options.serialLabels);
  const serials = extractSerials(text, options.knownSerials ?? []);
  let next = nextLabelNumber(labels);
  for (const serial of serials) {
    if (labels.has(serial)) continue;
    labels.set(serial, `phone-${next}`);
    next += 1;
  }
  let out = text;
  const ordered = [...labels.entries()]
    .filter(([serial]) => serial !== "")
    .sort((a, b) => b[0].length - a[0].length);
  for (const [serial, label] of ordered) {
    out = out.split(serial).join(label);
  }
  return out;
}

const PLACEHOLDER = /(<[a-z]+>)/g;

function replaceOutsidePlaceholders(
  text: string,
  pattern: RegExp,
  replacement: string,
): string {
  return text
    .split(PLACEHOLDER)
    .map((part) => (/^<[a-z]+>$/.test(part) ? part : part.replace(pattern, replacement)))
    .join("");
}

function redactPathsAndUser(text: string, options: RedactOptions): string {
  let out = text;
  const homeDir = options.homeDir?.trim();
  if (homeDir !== undefined && homeDir !== "") {
    const pattern = pathPattern(homeDir);
    if (pattern !== undefined) out = out.replace(pattern, "<home>");
  }
  out = out.replace(WINDOWS_USER_PATH, (_match, prefix: string) => `${prefix}<user>`);
  out = out.replace(UNIX_USER_PATH, (_match, prefix: string) => `${prefix}<user>`);
  out = out.replace(/(^|[\s"'`(])\/root(?=[/\s"'`):]|$)/g, "$1<home>");
  const userName = options.userName?.trim();
  if (userName !== undefined && userName.length >= 2) {
    const pattern = new RegExp(
      `(?<![A-Za-z0-9_])${escapeRegExp(userName)}(?![A-Za-z0-9_])`,
      "gi",
    );
    out = replaceOutsidePlaceholders(out, pattern, "<user>");
  }
  return out;
}

function redactHost(text: string, options: RedactOptions): string {
  const host = options.hostName?.trim();
  if (host === undefined || host.length < 3) return text;
  const pattern = new RegExp(
    `(?<![A-Za-z0-9-])${escapeRegExp(host)}(?![A-Za-z0-9-])`,
    "gi",
  );
  return replaceOutsidePlaceholders(text, pattern, "<host>");
}

/** Redacts one line of text. Pure: the same text and options always give the same result. */
export function redact(text: string, options: RedactOptions = {}): string {
  let out = text;
  out = out.replace(ADB_COMMAND, (_match, args: string, result: string) => `${adbCommandName(args)} ${result}`);
  out = out.replace(NODE_COMMAND, "Command failed");
  out = out.replace(PHONE_PATH, "<phone path>");
  out = out.replace(BEARER, "Bearer <token>");
  out = out.replace(GH_TOKEN, "gh_<token>");
  out = out.replace(PIN_KEY, "$1<pin>$2");
  out = out.replace(PIN_WORD, "$1<pin>");
  out = out.replace(URL_QUERY, "$1?<query>");
  out = out.replace(EMAIL, "<email>");
  out = out.replace(MAC, "<mac>");
  out = redactSerialValues(out, options);
  out = out.replace(IPV4_PORT, "<ip>");
  out = out.replace(IPV4, "<ip>");
  out = out.replace(IPV6_BRACKETED, "<ip>");
  out = out.replace(IPV6_COMPRESSED, (match) => (match === "::" ? match : "<ip>"));
  out = out.replace(IPV6_FULL, "<ip>");
  out = redactPathsAndUser(out, options);
  out = redactHost(out, options);
  return out;
}

/** Keeps only the tail of a text in UTF-8 bytes without splitting a character. */
export function truncateToUtf8Bytes(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return "";
  if (utf8Length(text) <= maxBytes) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (utf8Length(text.slice(0, mid)) <= maxBytes) low = mid;
    else high = mid - 1;
  }
  return text.slice(0, low);
}
