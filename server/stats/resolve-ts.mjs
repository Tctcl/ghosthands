// Lets Node run the stats server's TypeScript files directly, as in `node server/stats/main.ts`.
// The sources import each other with .js endings (as the desktop app does), and Node does not map
// those to the .ts files. This hook does, only when the .js file is missing. No dependencies.
// Each entry file calls registerHooks({ resolve: resolveTs }) before it loads anything else with
// a dynamic import(). Typed by resolve-ts.d.mts.

export function resolveTs(specifier, context, nextResolve) {
  try {
    return nextResolve(specifier, context);
  } catch (error) {
    const relative = specifier.startsWith("./") || specifier.startsWith("../");
    if (error?.code === "ERR_MODULE_NOT_FOUND" && relative && specifier.endsWith(".js")) {
      return nextResolve(`${specifier.slice(0, -3)}.ts`, context);
    }
    throw error;
  }
}
