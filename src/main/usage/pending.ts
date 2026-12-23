import { parseUsageReport, type UsageReport } from "../../shared/usage/index.js";
import { readJson, type JsonFile } from "./json-file.js";

/** Reports that were not sent yet. The newest ten are kept. */
export const MAX_PENDING_REPORTS = 10;

export class PendingReports {
  constructor(private readonly file: JsonFile) {}

  load(): UsageReport[] {
    const value = readJson(this.file);
    if (!Array.isArray(value)) return [];
    const reports: UsageReport[] = [];
    for (const item of value) {
      const parsed = parseUsageReport(item);
      if (parsed.ok) reports.push(parsed.report);
    }
    return reports.slice(-MAX_PENDING_REPORTS);
  }

  save(reports: readonly UsageReport[]): void {
    const kept = reports.slice(-MAX_PENDING_REPORTS);
    if (kept.length === 0) this.file.remove();
    else this.file.write(`${JSON.stringify(kept, null, 2)}\n`);
  }
}
