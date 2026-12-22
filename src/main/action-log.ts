import { existsSync, rmSync, statSync } from "node:fs";

export interface ActionLogInfo {
  readonly path: string;
  readonly exists: boolean;
  readonly sizeBytes: number;
}

/** Reads the action log's location and size without opening and parsing the whole file. */
export function actionLogInfo(path: string): ActionLogInfo {
  try {
    if (!existsSync(path)) return { path, exists: false, sizeBytes: 0 };
    const stat = statSync(path);
    return { path, exists: stat.isFile(), sizeBytes: stat.isFile() ? stat.size : 0 };
  } catch {
    return { path, exists: false, sizeBytes: 0 };
  }
}

/** Deletes the action log file. Ghosthands creates it again on the next logged action. */
export function clearActionLog(path: string): void {
  if (existsSync(path)) rmSync(path, { force: true });
}
