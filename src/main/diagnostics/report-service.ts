import {
  buildIssueUrl,
  buildProblemReport,
  type ProblemReportInput,
  type ReportPhone,
} from "../../shared/problem-report.js";

export interface ProblemReportData {
  readonly appVersion: string;
  readonly osName: string;
  readonly osVersion: string;
  readonly installType: string;
  readonly appLanguage: string;
  readonly adbVersion?: string | undefined;
  readonly startedAt: Date;
  readonly now: Date;
  readonly phones: readonly ReportPhone[];
  readonly features: readonly string[];
  readonly lastErrors: readonly string[];
  readonly appLog: readonly string[];
  readonly crashedLastTime: boolean;
  readonly nativeCrashDumps: number;
}

export interface ProblemReportRequestData {
  readonly what: string;
  readonly includeLog: boolean;
}

function toInput(data: ProblemReportData, includeLog: boolean): ProblemReportInput {
  return {
    appVersion: data.appVersion,
    osName: data.osName,
    osVersion: data.osVersion,
    installType: data.installType,
    appLanguage: data.appLanguage,
    adbVersion: data.adbVersion,
    startedAt: data.startedAt.toISOString(),
    now: data.now.toISOString(),
    phones: data.phones,
    features: data.features,
    lastErrors: data.lastErrors,
    appLog: data.appLog,
    includeLog,
    crashedLastTime: data.crashedLastTime,
    nativeCrashDumps: data.nativeCrashDumps,
  };
}

/**
 * Builds the problem report body and applies one final redaction pass to the
 * finished text. The user's own "What happened?" text is not part of this body
 * and is not redacted; it only prefills the issue form.
 */
export function buildRedactedProblemReport(
  data: ProblemReportData,
  request: ProblemReportRequestData,
  redactText: (text: string) => string,
): string {
  const raw = buildProblemReport(toInput(data, request.includeLog));
  return redactText(raw);
}

/** Builds the fixed GitHub issue form URL for this report; the user's text is kept as typed. */
export function buildIssueUrlFor(data: ProblemReportData, what: string): string {
  return buildIssueUrl(toInput(data, true), what);
}
