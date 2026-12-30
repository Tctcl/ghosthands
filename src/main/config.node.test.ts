import { execFile } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { expect, it } from "vitest";

// The native build scripts import config.ts without a bundler, so a ".js" import in it breaks the installers.
it("loads in plain Node", async () => {
  const url = pathToFileURL(join(import.meta.dirname, "config.ts")).href;
  const code = `const m = await import(${JSON.stringify(url)}); console.log(typeof m.parseConfig);`;
  const { stdout } = await promisify(execFile)(process.execPath, ["--input-type=module", "-e", code]);
  expect(stdout.trim()).toBe("function");
}, 20_000);
