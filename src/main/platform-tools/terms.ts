import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PlatformToolsError } from "./errors.js";
import { TERMS_FILE_NAME } from "./paths.js";

/** Whether the user already accepted Google's terms for Android SDK Platform-Tools. */
export function hasAcceptedTerms(userDataDir: string): boolean {
  const file = join(userDataDir, TERMS_FILE_NAME);
  if (!existsSync(file)) return false;
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return typeof parsed === "object" && parsed !== null && "accepted" in parsed && parsed.accepted === true;
  } catch {
    return false;
  }
}

/** Remembers that the user accepted Google's terms, so the dialog isn't shown again. */
export function rememberTermsAcceptance(userDataDir: string): void {
  try {
    mkdirSync(userDataDir, { recursive: true });
    writeFileSync(
      join(userDataDir, TERMS_FILE_NAME),
      `${JSON.stringify({ accepted: true, acceptedAt: new Date().toISOString() }, null, 2)}\n`,
      "utf8",
    );
  } catch (error) {
    throw new PlatformToolsError(
      "Could not save that you accepted Google's terms. Check that Ghosthands can write to its data folder.",
      { cause: error },
    );
  }
}
