import { createHash } from "node:crypto";
import { Script } from "node:vm";
import { z } from "zod";
import { canonicalScope, compareScopes, formatScope, parseScope, scopeOfPackage } from "../../shared/scope.js";
import {
  helperChoiceScope,
  helperSourceScope,
  writtenHelperSchema,
  type HelperChoice,
  type HelperVersion,
  type WrittenHelper,
  type WrittenHelperSource,
} from "../../shared/written-helpers.js";
import type { GameProfileFiles } from "../games/store.js";

const MAX_APPS = 100;
const versionSchema = z.object({
  source: writtenHelperSchema,
  hash: z.string(),
  madeBy: z.string().max(100),
  date: z.string().max(30),
  allowedBy: z.literal("yolo").optional(),
});
const fileSchema = z.object({ allowed: versionSchema.optional(), waiting: versionSchema.optional() });

/** Covers everything the user sees before allowing a helper, so nothing of it can change afterwards. */
export function helperHash(source: WrittenHelperSource): string {
  const { scope, package: legacyPackage, name, about, pictures, code } = source;
  const app = scope ?? legacyPackage;
  return createHash("sha256").update(JSON.stringify([app, name, about, pictures, code])).digest("hex");
}

/** A scope from a user choice, an existing helper or a package name. */
export function helperKey(input: string): string | undefined {
  const direct = canonicalScope(input);
  if (direct !== undefined) return direct;
  const legacy = scopeOfPackage(input);
  return legacy === undefined ? undefined : formatScope(legacy);
}

/** Old files use the package as their name. New scopes get a safe prefix, because `:` is not allowed in Windows file names. */
function fileNameOf(scope: string): string | undefined {
  const parsed = parseScope(scope);
  if (parsed === undefined) return undefined;
  if (parsed.kind === "android") return `${parsed.target}.json`;
  return `${parsed.kind}-${parsed.target}.json`;
}

function scopeOfFileName(base: string): string | undefined {
  if (base.startsWith("web-")) return canonicalScope(`web:${base.slice(4)}`);
  if (base.startsWith("desktop-")) return canonicalScope(`desktop:${base.slice(8)}`);
  return canonicalScope(`android:${base}`);
}

/** Helpers that agents wrote. Only the version the user allowed ever runs. */
export class HelperStore {
  constructor(
    private readonly files: GameProfileFiles,
    private readonly changed: () => void = () => undefined,
  ) {}

  list(): WrittenHelper[] {
    return this.files
      .list()
      .flatMap((file) => {
        if (!file.endsWith(".json")) return [];
        const helper = this.loadFile(file.slice(0, -5));
        return helper === undefined ? [] : [helper];
      })
      .toSorted((a, b) => compareScopes(a.scope, b.scope));
  }

  allowed(scopeOrPackage: string): HelperVersion | undefined {
    return this.load(scopeOrPackage)?.allowed;
  }

  waitsFor(scopeOrPackage: string): boolean {
    const known = this.load(scopeOrPackage);
    return known?.waiting !== undefined && known.allowed === undefined;
  }

  waiting(): number {
    return this.list().filter(({ waiting }) => waiting !== undefined).length;
  }

  /** Keeps a new version for the user to look at. It doesn't run. */
  propose(raw: unknown, madeBy: string, date: string): { readonly helper: HelperVersion; readonly allowed: boolean } {
    const parsed = writtenHelperSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`The helper has a problem: ${parsed.error.issues.slice(0, 3).map(({ path, message }) => `${path.join(".") || "helper"}: ${message}`).join("; ")}`);
    }
    const found = helperSourceScope(parsed.data);
    if (found === undefined) throw new Error("The helper needs a scope such as web:example.com.");
    const scope = formatScope(found);
    // Store scopes in their canonical form; old package-only helpers keep their package so their hash stays valid.
    const source: WrittenHelperSource = parsed.data.scope === undefined ? parsed.data : { ...parsed.data, scope };
    try {
      // Only reads the code for mistakes. Nothing in it runs here.
      const compiled = new Script(source.code, { filename: "helper.js" });
      void compiled;
    } catch (error) {
      const line = /helper\.js:(\d+)/.exec(error instanceof Error ? (error.stack ?? "") : "")?.[1];
      throw new Error(`The code has a mistake${line === undefined ? "" : ` in line ${line}`}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
    const known = this.loadByScope(scope);
    if (known === undefined && this.files.list().length >= MAX_APPS) throw new Error("There are already 100 helpers. Ask the user to remove some in Settings, Apps.");
    const helper: HelperVersion = { ...source, hash: helperHash(source), madeBy, date };
    if (known?.allowed?.hash === helper.hash) return { helper: known.allowed, allowed: true };
    // A waiting version someone else saved stays theirs; another agent can't claim it or let YOLO allow it.
    if (known?.waiting?.hash === helper.hash && known.waiting.madeBy !== madeBy) return { helper: known.waiting, allowed: false };
    this.write(scope, known?.allowed, helper);
    return { helper, allowed: false };
  }

  /** The hash is the version the user saw. If an agent changed it meanwhile, nothing is allowed. */
  allow(choice: HelperChoice): void {
    const scope = helperChoiceScope(choice);
    if (scope === undefined) throw new Error("That isn't a helper scope.");
    const waiting = this.loadByScope(scope)?.waiting;
    if (waiting?.hash !== choice.hash) throw new Error("This helper changed meanwhile. Look at the new version first.");
    this.write(scope, withoutYolo(waiting), undefined);
  }

  /**
   * Allows a waiting version because its saving agent is in YOLO and the user turned that on.
   * Only the version that agent itself saved can be allowed this way.
   */
  allowByYolo(choice: HelperChoice, madeBy: string): void {
    const scope = helperChoiceScope(choice);
    if (scope === undefined) throw new Error("That isn't a helper scope.");
    const waiting = this.loadByScope(scope)?.waiting;
    if (waiting?.hash !== choice.hash) throw new Error("This helper changed meanwhile. Look at the new version first.");
    if (waiting.madeBy !== madeBy) throw new Error("This version was saved by someone else, so YOLO can't allow it.");
    this.write(scope, { ...waiting, allowedBy: "yolo" }, undefined);
  }

  /** Turning the YOLO helper setting off puts every version it allowed back to waiting. Returns their scopes. */
  releaseYolo(): string[] {
    const released: string[] = [];
    for (const item of this.list()) {
      if (item.allowed?.allowedBy !== "yolo") continue;
      this.write(item.scope, undefined, item.waiting ?? withoutYolo(item.allowed));
      released.push(item.scope);
    }
    return released;
  }

  /** Deletes the version with this hash, waiting or allowed. */
  remove(choice: HelperChoice): void {
    const scope = helperChoiceScope(choice);
    if (scope === undefined) throw new Error("That isn't a helper scope.");
    const known = this.loadByScope(scope);
    const { allowed, waiting } = known ?? {};
    if (allowed?.hash !== choice.hash && waiting?.hash !== choice.hash) throw new Error("This helper changed meanwhile. Look at the new version first.");
    this.write(
      scope,
      allowed === undefined || allowed.hash === choice.hash ? undefined : allowed,
      waiting === undefined || waiting.hash === choice.hash ? undefined : waiting,
    );
  }

  private write(scope: string, allowed: HelperVersion | undefined, waiting: HelperVersion | undefined): void {
    const name = fileNameOf(scope);
    if (name === undefined) throw new Error("That isn't a helper scope.");
    if (allowed === undefined && waiting === undefined) this.files.remove(name);
    else this.files.write(name, `${JSON.stringify({ allowed: packed(allowed), waiting: packed(waiting) }, undefined, 2)}\n`);
    this.changed();
  }

  private load(scopeOrPackage: string): WrittenHelper | undefined {
    const scope = helperKey(scopeOrPackage);
    return scope === undefined ? undefined : this.loadByScope(scope);
  }

  private loadByScope(scope: string): WrittenHelper | undefined {
    const name = fileNameOf(scope);
    if (name === undefined) return undefined;
    return this.loadFile(name.slice(0, -5));
  }

  private loadFile(base: string): WrittenHelper | undefined {
    try {
      const text = this.files.read(`${base}.json`);
      if (text === undefined) return undefined;
      const expected = scopeOfFileName(base);
      if (expected === undefined) return undefined;
      const parsed = fileSchema.parse(JSON.parse(text));
      const allowed = unpacked(parsed.allowed, expected);
      const waiting = unpacked(parsed.waiting, expected);
      if (allowed === undefined && waiting === undefined) return undefined;
      const target = parseScope(expected);
      return {
        scope: expected,
        ...(target?.kind === "android" ? { package: target.target } : {}),
        ...(allowed === undefined ? {} : { allowed }),
        ...(waiting === undefined ? {} : { waiting }),
      };
    } catch {
      // A broken file never runs. Saving the helper again replaces it.
      return undefined;
    }
  }
}

function withoutYolo(version: HelperVersion): HelperVersion {
  if (version.allowedBy === undefined) return version;
  const { allowedBy: _allowedBy, ...rest } = version;
  return rest;
}

function packed(version: HelperVersion | undefined): z.input<typeof versionSchema> | undefined {
  if (version === undefined) return undefined;
  const { hash, madeBy, date, allowedBy, ...source } = version;
  return { source, hash, madeBy, date, ...(allowedBy === "yolo" ? { allowedBy: "yolo" as const } : {}) };
}

/** A version that was edited in its file no longer fits its hash and doesn't count. */
function unpacked(version: z.output<typeof versionSchema> | undefined, expectedScope: string): HelperVersion | undefined {
  if (version === undefined) return undefined;
  const found = helperSourceScope(version.source);
  if (found === undefined) return undefined;
  const scope = formatScope(found);
  if (scope !== expectedScope || helperHash(version.source) !== version.hash) return undefined;
  const { source, allowedBy, ...rest } = version;
  return { ...source, ...rest, ...(allowedBy === "yolo" ? { allowedBy: "yolo" as const } : {}) };
}
