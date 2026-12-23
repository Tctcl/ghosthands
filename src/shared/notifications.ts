/** One current notification from the phone's notification shade. */
export interface PhoneNotification {
  readonly key: string;
  readonly package: string;
  readonly title: string;
  readonly text: string;
  /** ISO time reported by the phone. */
  readonly time: string;
  readonly ongoing: boolean;
}

export interface NotificationFilter {
  readonly package?: string;
  readonly contains?: string;
}

/** A parsed notification plus the phone's own update time, for comparing snapshots while waiting. */
export interface NotificationSnapshot {
  readonly notification: PhoneNotification;
  readonly updatedMs: number;
}

/** True when a notification matches the optional package and case-insensitive title/text filter. */
export function notificationMatches(notification: PhoneNotification, filter: NotificationFilter): boolean {
  if (filter.package !== undefined && notification.package !== filter.package) return false;
  if (filter.contains !== undefined) {
    const wanted = filter.contains.toLowerCase();
    if (!notification.title.toLowerCase().includes(wanted) && !notification.text.toLowerCase().includes(wanted)) {
      return false;
    }
  }
  return true;
}

interface ParsedNotification {
  readonly notification: PhoneNotification;
  readonly ms: number;
  readonly updatedMs: number;
  readonly order: number;
}

function indentOf(line: string): number {
  let count = 0;
  while (count < line.length && (line[count] === " " || line[count] === "\t")) count++;
  return count;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseFlags(raw: string | undefined): { readonly ongoing: boolean; readonly groupSummary: boolean } {
  if (raw === undefined) return { ongoing: false, groupSummary: false };
  let ongoing = false;
  let groupSummary = false;
  for (const part of raw.split("|")) {
    const token = part.trim();
    if (token === "") continue;
    const upper = token.toUpperCase();
    if (upper.includes("ONGOING_EVENT")) ongoing = true;
    if (upper.includes("GROUP_SUMMARY")) groupSummary = true;
    let value: number | undefined;
    if (/^0x[0-9a-f]+$/i.test(token)) value = Number.parseInt(token.slice(2), 16);
    else if (/^\d+$/.test(token)) value = Number.parseInt(token, 10);
    if (value !== undefined) {
      if ((value & 2) !== 0) ongoing = true;
      if ((value & 512) !== 0) groupSummary = true;
    }
  }
  return { ongoing, groupSummary };
}

/**
 * Reads one Bundle extra value, such as `String (text)`. Apps write the text, so it can hold unbalanced
 * brackets and line breaks: the value ends at the bracket before the next extra or the end of the bundle.
 */
function extractExtra(text: string, key: string): string | undefined {
  const pattern = new RegExp(`^[ \\t]*${escapeRegExp(key)}=`, "m");
  const match = pattern.exec(text);
  if (match === null) return undefined;
  let index = match.index + match[0].length;
  while (index < text.length && (text[index] === " " || text[index] === "\t")) index++;
  const rest = text.slice(index);
  if (/^null(?:\r?\n|$|[ \t])/.test(rest)) return undefined;
  const typed = /^([A-Za-z_$][\w.$]*)[ \t]*\(/.exec(rest);
  if (typed !== null) {
    const value = text.slice(index + typed[0].length);
    const end = /\)[ \t]*\r?\n(?=[ \t]+(?:[\w.$-]+=|\}))/.exec(value) ?? /\)\s*$/.exec(value);
    return end === null ? undefined : value.slice(0, end.index);
  }
  const lineEnd = text.indexOf("\n", index);
  const raw = text
    .slice(index, lineEnd === -1 ? undefined : lineEnd)
    .replace(/\r$/, "")
    .trim();
  return raw === "" || raw === "null" ? undefined : raw;
}

function positiveNumber(value: number): number | undefined {
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

function parseRecord(text: string, order: number): ParsedNotification | undefined {
  try {
    const newline = text.indexOf("\n");
    const header = newline === -1 ? text : text.slice(0, newline);
    const keyLine = /^[ \t]*key=(.+?)[ \t]*$/m.exec(text)?.[1]?.trim();
    const key =
      keyLine !== undefined && keyLine !== ""
        ? keyLine
        : /\bkey=([^\s]+?):(?:\s|$)/.exec(header)?.[1]?.trim();
    if (key === undefined || key === "") return undefined;

    const pkgHeader = /\bpkg=([^\s)]+)/.exec(header)?.[1];
    const opPkg = /^[ \t]*opPkg=([^\s]+)[ \t]*$/m.exec(text)?.[1];
    const keyPkg = key.split("|")[1];
    const packageName = pkgHeader ?? opPkg ?? keyPkg;
    if (packageName === undefined || packageName === "") return undefined;

    const flagsRaw =
      /^[ \t]*flags=([^\r\n]+?)[ \t]*$/m.exec(text)?.[1] ?? /\bflags=([^\s)]+)/.exec(header)?.[1];
    const flags = parseFlags(flagsRaw);

    const title = extractExtra(text, "android.title") ?? "";
    const plainText = extractExtra(text, "android.text") ?? "";
    const bigText = extractExtra(text, "android.bigText");
    const body = bigText !== undefined && bigText !== "" ? bigText : plainText;
    if (flags.groupSummary && body.trim() === "") return undefined;

    const whenRaw = /^[ \t]*when=(\d+)(?:\/\d+)?[ \t]*$/m.exec(text)?.[1];
    const when = whenRaw === undefined ? 0 : Number.parseInt(whenRaw, 10);
    const updateRaw = /^[ \t]*mUpdateTimeMs=(\d+)/m.exec(text)?.[1];
    const createRaw = /^[ \t]*mCreationTimeMs=(\d+)/m.exec(text)?.[1];
    const update = Number.parseInt(updateRaw ?? "", 10);
    const created = Number.parseInt(createRaw ?? "", 10);
    const ms = positiveNumber(when) ?? positiveNumber(update) ?? positiveNumber(created);
    if (ms === undefined) return undefined;
    const updatedMs = positiveNumber(update) ?? ms;
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) return undefined;

    return {
      notification: {
        key,
        package: packageName,
        title,
        text: body,
        time: date.toISOString(),
        ongoing: flags.ongoing,
      },
      ms,
      updatedMs,
      order,
    };
  } catch {
    return undefined;
  }
}

/**
 * Parses the current Notification List from `dumpsys notification --noredact`, newest first.
 * Archive, snoozed and ranking sections are ignored. A record that does not parse is skipped.
 */
function parseRecords(output: string): ParsedNotification[] {
  if (output === "") return [];
  const lines = output.split(/\r?\n/);
  const headingIndex = lines.findIndex((line) => /^[ \t]*Notification List:[ \t]*$/.test(line));
  if (headingIndex === -1) return [];
  const headingIndent = indentOf(lines[headingIndex] ?? "");

  const records: string[][] = [];
  let current: string[] | undefined;
  for (let index = headingIndex + 1; index < lines.length; index++) {
    const line = lines[index] ?? "";
    if (line.trim() !== "") {
      const trimmed = line.trim();
      const nextSection =
        /^(?:Notification List|Snoozed|Archive|Archived|Usage ?Stats|Ranking|Post History|Current Notification Manager state)\b/i.test(
          trimmed,
        ) || /^[A-Za-z][A-Za-z0-9 _()'-]{0,80}:$/.test(trimmed);
      // Exactly the heading's own indent: later lines of a message start at the edge and are not headings.
      if (indentOf(line) === headingIndent && nextSection) break;
    }
    if (/^[ \t]*NotificationRecord\(/.test(line)) {
      if (current !== undefined) records.push(current);
      current = [line];
      continue;
    }
    if (current !== undefined) current.push(line);
  }
  if (current !== undefined) records.push(current);

  const parsed: ParsedNotification[] = [];
  for (const [order, record] of records.entries()) {
    const item = parseRecord(record.join("\n"), order);
    if (item !== undefined) parsed.push(item);
  }
  parsed.sort((a, b) => (b.ms !== a.ms ? b.ms - a.ms : a.order - b.order));
  return parsed;
}

/** Parses current List notifications with the phone's own update time for snapshot comparison, newest first. */
export function parseNotificationSnapshots(output: string): NotificationSnapshot[] {
  return parseRecords(output).map((item) => ({ notification: item.notification, updatedMs: item.updatedMs }));
}

/**
 * Parses the current Notification List from `dumpsys notification --noredact`, newest first.
 * Archive, snoozed and ranking sections are ignored. A record that does not parse is skipped.
 */
export function parseNotifications(output: string): PhoneNotification[] {
  return parseRecords(output).map((item) => item.notification);
}
