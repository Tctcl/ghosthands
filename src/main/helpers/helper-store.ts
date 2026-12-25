import { createHash } from "node:crypto";
import { Script } from "node:vm";
import { z } from "zod";
import { writtenHelperSchema, type HelperChoice, type HelperVersion, type WrittenHelper, type WrittenHelperSource } from "../../shared/written-helpers.js";
import type { GameProfileFiles } from "../games/store.js";

const MAX_APPS = 100;
const versionSchema = z.object({ source: writtenHelperSchema, hash: z.string(), madeBy: z.string().max(100), date: z.string().max(30) });
const fileSchema = z.object({ allowed: versionSchema.optional(), waiting: versionSchema.optional() });

/** Covers everything the user sees before allowing a helper, so nothing of it can change afterwards. */
export function helperHash(source: WrittenHelperSource): string {
  const { package: app, name, about, pictures, code } = source;
  return createHash("sha256").update(JSON.stringify([app, name, about, pictures, code])).digest("hex");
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
      .flatMap((file) => (file.endsWith(".json") ? (this.load(file.slice(0, -5)) ?? []) : []))
      .toSorted((a, b) => a.package.localeCompare(b.package));
  }

  allowed(packageName: string): HelperVersion | undefined {
    return this.load(packageName)?.allowed;
  }

  waitsFor(packageName: string): boolean {
    const known = this.load(packageName);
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
    const source = parsed.data;
    try {
      // Only reads the code for mistakes. Nothing in it runs here.
      new Script(source.code, { filename: "helper.js" });
    } catch (error) {
      const line = /helper\.js:(\d+)/.exec(error instanceof Error ? (error.stack ?? "") : "")?.[1];
      throw new Error(`The code has a mistake${line === undefined ? "" : ` in line ${line}`}: ${error instanceof Error ? error.message : String(error)}`);
    }
    const known = this.load(source.package);
    if (known === undefined && this.files.list().length >= MAX_APPS) throw new Error("There are already 100 helpers. Ask the user to remove some in Settings, Helpers.");
    const helper: HelperVersion = { ...source, hash: helperHash(source), madeBy, date };
    if (known?.allowed?.hash === helper.hash) return { helper: known.allowed, allowed: true };
    this.write({ package: source.package, ...(known?.allowed === undefined ? {} : { allowed: known.allowed }), waiting: helper });
    return { helper, allowed: false };
  }

  /** The hash is the version the user saw. If an agent changed it meanwhile, nothing is allowed. */
  allow({ package: packageName, hash }: HelperChoice): void {
    const waiting = this.load(packageName)?.waiting;
    if (waiting?.hash !== hash) throw new Error("This helper changed meanwhile. Look at the new version first.");
    this.write({ package: packageName, allowed: waiting });
  }

  /** Deletes the version with this hash, waiting or allowed. */
  remove({ package: packageName, hash }: HelperChoice): void {
    const known = this.load(packageName);
    const { allowed, waiting } = known ?? {};
    if (allowed?.hash !== hash && waiting?.hash !== hash) throw new Error("This helper changed meanwhile. Look at the new version first.");
    this.write({
      package: packageName,
      ...(allowed === undefined || allowed.hash === hash ? {} : { allowed }),
      ...(waiting === undefined || waiting.hash === hash ? {} : { waiting }),
    });
  }

  private write({ package: packageName, allowed, waiting }: WrittenHelper): void {
    const name = `${packageName}.json`;
    if (allowed === undefined && waiting === undefined) this.files.remove(name);
    else this.files.write(name, `${JSON.stringify({ allowed: packed(allowed), waiting: packed(waiting) }, undefined, 2)}\n`);
    this.changed();
  }

  private load(packageName: string): WrittenHelper | undefined {
    try {
      const text = this.files.read(`${packageName}.json`);
      if (text === undefined) return undefined;
      const parsed = fileSchema.parse(JSON.parse(text));
      const [allowed, waiting] = [unpacked(parsed.allowed, packageName), unpacked(parsed.waiting, packageName)];
      if (allowed === undefined && waiting === undefined) return undefined;
      return { package: packageName, ...(allowed === undefined ? {} : { allowed }), ...(waiting === undefined ? {} : { waiting }) };
    } catch {
      // A broken file never runs. Saving the helper again replaces it.
      return undefined;
    }
  }
}

function packed(version: HelperVersion | undefined): z.input<typeof versionSchema> | undefined {
  if (version === undefined) return undefined;
  const { hash, madeBy, date, ...source } = version;
  return { source, hash, madeBy, date };
}

/** A version that was edited in its file no longer fits its hash and doesn't count. */
function unpacked(version: z.output<typeof versionSchema> | undefined, packageName: string): HelperVersion | undefined {
  if (version === undefined || version.source.package !== packageName || helperHash(version.source) !== version.hash) return undefined;
  const { source, ...rest } = version;
  return { ...source, ...rest };
}
