// Downloads the pinned scrcpy-server (see scrcpy-server.json) into resources/
// and checks its SHA-256. Does nothing when the right file is already there.
// Run with Node's built-in TypeScript support: node scripts/fetch-scrcpy-server.ts
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

interface Pin {
  version: string;
  url: string;
  sha256: string;
}

const root = join(import.meta.dirname, "..");
const pin = JSON.parse(await readFile(join(root, "scrcpy-server.json"), "utf8")) as Pin;
const target = join(root, "resources", "scrcpy-server");

function sha256(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

async function existingMatches(): Promise<boolean> {
  try {
    return sha256(await readFile(target)) === pin.sha256;
  } catch {
    return false;
  }
}

if (await existingMatches()) {
  process.exit(0);
}

console.error(`Downloading scrcpy-server ${pin.version} ...`);
const response = await fetch(pin.url);
if (!response.ok) {
  console.error(`Download failed: HTTP ${response.status} for ${pin.url}`);
  process.exit(1);
}
const data = new Uint8Array(await response.arrayBuffer());
const actual = sha256(data);
if (actual !== pin.sha256) {
  console.error(`SHA-256 mismatch for scrcpy-server ${pin.version}: expected ${pin.sha256}, got ${actual}. Nothing was written.`);
  process.exit(1);
}
await mkdir(dirname(target), { recursive: true });
await writeFile(`${target}.tmp`, data);
await rename(`${target}.tmp`, target);
console.error(`scrcpy-server ${pin.version} is in resources/ (${data.length} bytes, SHA-256 checked).`);
