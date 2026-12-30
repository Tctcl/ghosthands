/** Limits and formatting for the page's console and network log. The lines are shown to agents as page content. */

export const MAX_LOG_LINES = 200;
export const MAX_CONSOLE_LINE = 500;

export interface RequestRecord {
  readonly requestId: string;
  readonly method: string;
  address: string;
  type: string;
  readonly loaderId: string;
  readonly start: number;
  status: number | undefined;
  failure: string | undefined;
  durationMs: number | undefined;
  finished: boolean;
}

function redactQuery(search: string): string {
  return search
    .split("&")
    .map((part) => {
      if (part === "") return part;
      const at = part.indexOf("=");
      return at < 0 ? `${part}=…` : `${part.slice(0, at + 1)}…`;
    })
    .join("&");
}

/** An address as it may appear in a log: no user info, no fragment, and every query value replaced. */
export function loggedAddress(address: string): string {
  const lower = address.toLowerCase();
  if (lower.startsWith("data:")) return "data:";
  if (lower.startsWith("blob:")) return "blob:";
  if (!URL.canParse(address)) {
    const noFragment = address.replace(/#.*$/s, "");
    const at = noFragment.indexOf("?");
    const base = (at < 0 ? noFragment : noFragment.slice(0, at)).replace(/\/\/[^/@]*@/, "//");
    return at < 0 ? base : `${base}?${redactQuery(noFragment.slice(at + 1))}`;
  }
  const url = new URL(address);
  const search = url.search;
  url.username = "";
  url.password = "";
  url.hash = "";
  url.search = "";
  return `${url.href}${search === "" ? "" : `?${redactQuery(search.slice(1))}`}`;
}

export function requestLine(request: RequestRecord): string {
  const outcome = request.failure ?? (request.status === undefined ? (request.finished ? "done" : "pending") : String(request.status));
  const duration = request.durationMs === undefined ? "" : ` ${Math.round(request.durationMs)} ms`;
  const type = request.type === "" ? "Other" : request.type;
  return `${request.method} ${loggedAddress(request.address)} ${outcome} ${type}${duration}`;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
}

function argumentText(value: unknown): string {
  const remote = asRecord(value);
  if (remote === undefined) return "";
  const type = typeof remote["type"] === "string" ? remote["type"] : "";
  const raw = remote["value"];
  if (type === "string" && typeof raw === "string") return raw;
  if (type === "number" && typeof raw === "number") return String(raw);
  if (type === "boolean" && typeof raw === "boolean") return String(raw);
  if (typeof remote["description"] === "string") return remote["description"];
  if (type === "undefined") return "undefined";
  if (raw === null) return "null";
  if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") return String(raw);
  return "";
}

export function consoleArguments(args: unknown): string {
  return Array.isArray(args) ? args.map(argumentText).join(" ") : "";
}

function sanitizedText(text: string): string {
  return text.replace(/\b(?:https?|wss?):\/\/[^\s"'<>)]+/gi, (url) => loggedAddress(url));
}

export function consoleLine(level: string, text: string): string {
  const flat = text.replace(/\r\n|\r|\n/g, " ").trim();
  return `${level}: ${flat}`.slice(0, MAX_CONSOLE_LINE);
}

export function consoleCallLine(params: Readonly<Record<string, unknown>>): string {
  const level = typeof params["type"] === "string" && params["type"] !== "" ? params["type"] : "log";
  return consoleLine(level, sanitizedText(consoleArguments(params["args"])));
}

export function exceptionLine(value: unknown): string {
  const details = asRecord(value);
  if (details === undefined) return consoleLine("error", "Uncaught");
  const exception = asRecord(details["exception"]);
  const description = typeof exception?.["description"] === "string" ? exception["description"] : undefined;
  const text = typeof details["text"] === "string" ? details["text"] : undefined;
  const raw = description !== undefined && description !== "" ? description : text !== undefined && text !== "" ? text : "Uncaught";
  const said = sanitizedText(raw.split(/\r\n|\r|\n/)[0] ?? raw);
  let file = typeof details["url"] === "string" ? details["url"] : "";
  let line = typeof details["lineNumber"] === "number" ? details["lineNumber"] + 1 : undefined;
  if (file === "" || line === undefined) {
    const trace = asRecord(details["stackTrace"]);
    const frames = trace?.["callFrames"];
    const first = Array.isArray(frames) ? asRecord(frames[0]) : undefined;
    if (file === "" && typeof first?.["url"] === "string") file = first["url"];
    if (line === undefined && typeof first?.["lineNumber"] === "number") line = first["lineNumber"] + 1;
  }
  const where = file === "" ? (line === undefined ? "" : ` (line ${line})`) : ` (${loggedAddress(file)}${line === undefined ? "" : `:${line}`})`;
  return consoleLine("error", `${said}${where}`);
}

export function logEntryLine(value: unknown): string {
  const entry = asRecord(value);
  if (entry === undefined) return consoleLine("info", "");
  const level = typeof entry["level"] === "string" && entry["level"] !== "" ? entry["level"] : "info";
  const text = sanitizedText(typeof entry["text"] === "string" ? entry["text"] : "");
  const url = typeof entry["url"] === "string" ? entry["url"] : "";
  const lineNumber = typeof entry["lineNumber"] === "number" ? entry["lineNumber"] : undefined;
  const where =
    url === ""
      ? ""
      : lineNumber !== undefined && lineNumber >= 0
        ? ` (${loggedAddress(url)}:${lineNumber + 1})`
        : ` (${loggedAddress(url)})`;
  return consoleLine(level, `${text}${where}`);
}
