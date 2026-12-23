/**
 * Pure problem report text and GitHub issue form prefill. The main process
 * supplies data, builds this text, then applies redaction once more; the
 * renderer only shows what main gives it. The user's own "What happened?"
 * text is used only for the issue form fields and is not part of the report
 * body or redacted with the system report.
 */

export const REPORT_MAX_LOG_LINES = 200;
export const REPORT_MAX_LOG_BYTES = 60 * 1024;
export const GITHUB_ISSUE_BASE_URL = "https://github.com/Tctcl/ghosthands/issues/new";
export const GITHUB_ISSUE_TEMPLATE = "bug_report.yml";
export const GITHUB_ISSUE_URL_MAX_LENGTH = 6000;

export interface ReportPhone {
  /** Phone model, already cleaned for display. */
  readonly model: string;
  /** Android version, when known. */
  readonly androidVersion?: string | undefined;
  /** Connection kind shown as USB, Wi-Fi or Emulator. */
  readonly connection: string;
  /** adb state, such as device, offline or unauthorized. */
  readonly state: string;
}

export interface ProblemReportInput {
  readonly appVersion: string;
  readonly osName: string;
  readonly osVersion: string;
  /** installer, zip, AppImage, deb, rpm, dev or unknown. */
  readonly installType: string;
  readonly appLanguage: string;
  readonly adbVersion?: string | undefined;
  readonly startedAt: string;
  readonly now: string;
  readonly phones: readonly ReportPhone[];
  readonly features: readonly string[];
  readonly lastErrors: readonly string[];
  readonly appLog: readonly string[];
  readonly includeLog: boolean;
  readonly crashedLastTime: boolean;
  readonly nativeCrashDumps: number;
}

export interface IssuePrefill {
  readonly template: string;
  readonly title: string;
  readonly what: string;
  readonly version: string;
  readonly environment: string;
}

function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length;
}

/**
 * Keeps the newest lines up to maxLines and at most maxBytes of UTF-8 text.
 * Older lines are dropped first; the last kept line is trimmed if needed.
 */
export function selectLogTail(
  lines: readonly string[],
  maxLines: number = REPORT_MAX_LOG_LINES,
  maxBytes: number = REPORT_MAX_LOG_BYTES,
): string[] {
  const start = Math.max(0, lines.length - Math.max(0, maxLines));
  const kept: string[] = [];
  let bytes = 0;
  for (let index = lines.length - 1; index >= start; index--) {
    const line = lines[index] ?? "";
    const lineBytes = utf8Length(line);
    const newlineBytes = kept.length === 0 ? 0 : 1;
    if (bytes + newlineBytes + lineBytes <= maxBytes) {
      kept.push(line);
      bytes += newlineBytes + lineBytes;
      continue;
    }
    const room = maxBytes - bytes - newlineBytes;
    if (room > 0) {
      // Keep the end of the newest line when even one line is too long.
      let low = 0;
      let high = line.length;
      let best = "";
      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        const suffix = line.slice(line.length - mid);
        if (utf8Length(suffix) <= room) {
          best = suffix;
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }
      if (best !== "") kept.push(best);
    }
    break;
  }
  return kept.toReversed();
}

function pad2(value: number): string {
  return String(Math.max(0, Math.trunc(value))).padStart(2, "0");
}

/** A short duration such as 3s, 2m 5s, 1h 4m or 2d 3h. */
export function formatDuration(fromIso: string, toIso: string): string {
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return "unknown";
  const totalSeconds = Math.max(0, Math.round((to - from) / 1000));
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  if (minutes > 0) return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  return `${seconds}s`;
}

function formatTime(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return `${parsed.getUTCFullYear()}-${pad2(parsed.getUTCMonth() + 1)}-${pad2(parsed.getUTCDate())}T${pad2(parsed.getUTCHours())}:${pad2(parsed.getUTCMinutes())}:${pad2(parsed.getUTCSeconds())}Z`;
}

function phoneLine(phone: ReportPhone): string {
  const android = phone.androidVersion === undefined || phone.androidVersion === "" ? "Android version unknown" : `Android ${phone.androidVersion}`;
  return `- ${phone.model} · ${android} · ${phone.connection} · ${phone.state}`;
}

/** Builds the exact report body shown in the dialog and pasted into GitHub. Pure. */
export function buildProblemReport(input: ProblemReportInput): string {
  const lines: string[] = [];
  lines.push("Ghosthands problem report");
  lines.push(`Generated: ${formatTime(input.now)}`);
  lines.push(`App version: ${input.appVersion}`);
  lines.push(`OS: ${input.osName} ${input.osVersion}`.trim());
  lines.push(`Install type: ${input.installType}`);
  lines.push(`App language: ${input.appLanguage}`);
  lines.push(`adb version: ${input.adbVersion === undefined || input.adbVersion === "" ? "unknown" : input.adbVersion}`);
  lines.push(
    `Uptime: ${formatTime(input.startedAt)} to ${formatTime(input.now)} (${formatDuration(input.startedAt, input.now)})`,
  );
  lines.push(`Last session ended unexpectedly: ${input.crashedLastTime ? "yes" : "no"}`);
  lines.push(`Native crash dumps on this PC: ${Math.max(0, Math.trunc(input.nativeCrashDumps))} (not included)`);
  lines.push("");
  if (input.phones.length === 0) {
    lines.push("Connected phones: none");
  } else {
    lines.push("Connected phones:");
    for (const phone of input.phones) lines.push(phoneLine(phone));
  }
  lines.push("");
  if (input.features.length === 0) {
    lines.push("Running features now: none");
  } else {
    lines.push("Running features now:");
    for (const feature of input.features) lines.push(`- ${feature}`);
  }
  lines.push("");
  const errors = input.lastErrors.slice(-10).map((line) => line.trim()).filter((line) => line !== "");
  if (errors.length === 0) {
    lines.push("Last errors: none");
  } else {
    lines.push("Last errors:");
    for (const error of errors) lines.push(`- ${error}`);
  }
  lines.push("");
  if (!input.includeLog) {
    lines.push("App log: not included.");
  } else {
    const tail = selectLogTail(input.appLog);
    const bytes = utf8Length(tail.join("\n"));
    lines.push(`App log (last ${tail.length} lines, ${Math.ceil(bytes / 1024)} KB):`);
    for (const line of tail) lines.push(line);
  }
  return `${lines.join("\n")}\n`;
}

function cleanWhat(what: string): string {
  return what.replace(/\r\n/g, "\n").trim();
}

function issueTitle(what: string, appVersion: string): string {
  const firstLine = cleanWhat(what)
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line !== "");
  if (firstLine === undefined) return `Problem report from Ghosthands ${appVersion}`;
  const single = firstLine.replace(/\s+/g, " ");
  return single.length <= 80 ? single : `${single.slice(0, 77)}...`;
}

/** The short fields prefilled into the existing GitHub bug form. */
export function buildIssuePrefill(input: ProblemReportInput, what: string): IssuePrefill {
  const androidPhones = input.phones.length === 0 ? "no phones connected" : `${input.phones.length} phone(s) connected`;
  const environment =
    `${input.osName} ${input.osVersion}; ${input.installType}; app ${input.appVersion}; adb ${input.adbVersion ?? "unknown"}; ${androidPhones}`;
  return {
    template: GITHUB_ISSUE_TEMPLATE,
    title: issueTitle(what, input.appVersion),
    what: cleanWhat(what),
    version: `${input.appVersion} (${input.installType})`,
    environment,
  };
}

function encodeIssueUrl(prefill: IssuePrefill): string {
  const params = new URLSearchParams();
  params.set("template", prefill.template);
  params.set("title", prefill.title);
  params.set("what", prefill.what);
  params.set("version", prefill.version);
  params.set("environment", prefill.environment);
  return `${GITHUB_ISSUE_BASE_URL}?${params.toString()}`;
}

function trimToFit(what: string, prefill: IssuePrefill): IssuePrefill {
  // Trim the user's long description first, then the environment line, then the title.
  let current = { ...prefill, what };
  const tryValue = (value: string): IssuePrefill | undefined => {
    let low = 0;
    let high = value.length;
    let best: IssuePrefill | undefined;
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const candidate = { ...current, what: value.slice(0, mid) };
      if (encodeIssueUrl(candidate).length <= GITHUB_ISSUE_URL_MAX_LENGTH) {
        best = candidate;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    return best;
  };
  if (encodeIssueUrl(current).length > GITHUB_ISSUE_URL_MAX_LENGTH) {
    const bestWhat = tryValue(prefill.what) ?? { ...current, what: "" };
    current = bestWhat;
  }
  if (encodeIssueUrl(current).length > GITHUB_ISSUE_URL_MAX_LENGTH) {
    const rawEnv = current.environment;
    let best: IssuePrefill | undefined;
    let low = 0;
    let high = rawEnv.length;
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const candidate = { ...current, environment: rawEnv.slice(0, mid) };
      if (encodeIssueUrl(candidate).length <= GITHUB_ISSUE_URL_MAX_LENGTH) {
        best = candidate;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    current = best ?? { ...current, environment: "" };
  }
  if (encodeIssueUrl(current).length > GITHUB_ISSUE_URL_MAX_LENGTH) {
    let rawTitle = current.title;
    let low = 0;
    let high = rawTitle.length;
    let best: IssuePrefill | undefined;
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const candidate = { ...current, title: rawTitle.slice(0, mid) };
      if (encodeIssueUrl(candidate).length <= GITHUB_ISSUE_URL_MAX_LENGTH) {
        best = candidate;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    current = best ?? { ...current, title: "" };
  }
  return current;
}

/**
 * Builds the GitHub issue form URL with the short fields prefilled. Always
 * points at the fixed Ghosthands issues/new address and stays under 6000
 * characters by trimming the user text first.
 */
export function buildIssueUrl(input: ProblemReportInput, what: string): string {
  const prefill = buildIssuePrefill(input, what);
  const fitted = trimToFit(prefill.what, prefill);
  return encodeIssueUrl(fitted);
}

/** True only for URLs on the fixed Ghosthands GitHub issues/new address. */
export function isGhosthandsIssueUrl(url: string): boolean {
  if (!url.startsWith(`${GITHUB_ISSUE_BASE_URL}?`)) return false;
  try {
    const parsed = new URL(url);
    return parsed.origin === "https://github.com" && parsed.pathname === "/Tctcl/ghosthands/issues/new";
  } catch {
    return false;
  }
}
