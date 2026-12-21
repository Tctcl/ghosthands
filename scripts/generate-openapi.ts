// Writes docs/api/openapi.yaml from the shared action registry.
// Run with Node's built-in TypeScript support: node scripts/generate-openapi.ts
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Node strips TypeScript types, but .js specifiers in the source point at .ts files.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith(".js") && context.parentURL?.startsWith("file:")) {
      const resolved = fileURLToPath(new URL(specifier, context.parentURL));
      const tsPath = `${resolved.slice(0, -3)}.ts`;
      if (existsSync(tsPath)) return { url: pathToFileURL(tsPath).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const openapiModule: { renderOpenApi: () => string } = await import(
  new URL("../src/shared/actions/openapi.ts", import.meta.url).href
);
const { renderOpenApi } = openapiModule;
const root = join(import.meta.dirname, "..");
const target = join(root, "docs", "api", "openapi.yaml");
const content = renderOpenApi();
await writeFile(target, content, "utf8");
console.error(`Wrote ${target} (${content.length} bytes).`);
