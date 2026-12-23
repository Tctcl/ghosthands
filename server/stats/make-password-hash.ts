// Reads one password from stdin and prints its scrypt hash for DASHBOARD_PASSWORD_HASH.
// The password is never echoed or written anywhere else.
//
//   printf '%s' 'your password' | node server/stats/make-password-hash.ts
import { registerHooks } from "node:module";
import { resolveTs } from "./resolve-ts.mjs";

registerHooks({ resolve: resolveTs });

const { hashPassword } = await import("./password.js");

async function readAll(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

if (process.stdin.isTTY) {
  process.stderr.write("Type the password, then press Ctrl+D (Linux or macOS) or Ctrl+Z and Enter (Windows).\n");
}
const password = (await readAll()).replace(/\r?\n$/, "");
if (password.length === 0) {
  process.stderr.write("No password was read from stdin.\n");
  process.exitCode = 1;
} else {
  try {
    process.stdout.write(`${await hashPassword(password)}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : "The password could not be hashed."}\n`);
    process.exitCode = 1;
  }
}
