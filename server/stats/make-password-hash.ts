// Asks for a password and prints its scrypt hash for DASHBOARD_PASSWORD_HASH.
// The password is never echoed or written anywhere else.
//
//   node server/stats/make-password-hash.ts
//
// Or from a pipe:
//
//   printf '%s' 'your password' | node server/stats/make-password-hash.ts
import { registerHooks } from "node:module";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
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

/** One line from the terminal, ended by Enter. Nothing typed or pasted is shown. */
function askHidden(): Promise<string> {
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const lines = createInterface({ input: process.stdin, output: silent, terminal: true });
  process.stderr.write("Paste or type the password, then press Enter. It stays hidden: ");
  return new Promise((resolve) => {
    let answer = "";
    lines.once("line", (line) => {
      answer = line;
      lines.close();
    });
    lines.once("close", () => {
      process.stderr.write("\n");
      resolve(answer);
    });
  });
}

const password = process.stdin.isTTY ? await askHidden() : (await readAll()).replace(/\r?\n$/, "");
if (password.length === 0) {
  process.stderr.write("No password was entered.\n");
  process.exitCode = 1;
} else {
  try {
    process.stdout.write(`${await hashPassword(password)}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : "The password could not be hashed."}\n`);
    process.exitCode = 1;
  }
}
