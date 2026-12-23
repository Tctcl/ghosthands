import type { ResolveHookSync } from "node:module";

/** Resolves ./x.js to ./x.ts when only the TypeScript file exists. See resolve-ts.mjs. */
export declare const resolveTs: ResolveHookSync;
