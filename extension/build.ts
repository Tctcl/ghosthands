// Bundles the browser extension for Chrome/Edge and Firefox with esbuild.
// Run with: pnpm build:extension
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";

const root = join(import.meta.dirname, "..");
const extension = join(root, "extension");
const dist = join(extension, "dist");

type Target = "chrome" | "firefox";

const targets: readonly { readonly name: Target; readonly esbuildTarget: string; readonly manifest: string; readonly page: boolean }[] = [
  { name: "chrome", esbuildTarget: "chrome125", manifest: "manifest.chrome.json", page: false },
  { name: "firefox", esbuildTarget: "firefox140", manifest: "manifest.firefox.json", page: true },
];

const packageJson = JSON.parse(await readFile(join(root, "package.json"), "utf8")) as { version?: unknown };
const version = typeof packageJson.version === "string" ? packageJson.version.split("-")[0] ?? "0.0.0" : "0.0.0";

const icons: readonly { readonly source: string; readonly name: string }[] = [
  { source: "16x16.png", name: "16.png" },
  { source: "32x32.png", name: "32.png" },
  { source: "48x48.png", name: "48.png" },
  { source: "128x128.png", name: "128.png" },
];

for (const target of targets) {
  const output = join(dist, target.name);
  await rm(output, { recursive: true, force: true });
  await mkdir(join(output, "icons"), { recursive: true });

  const common = {
    bundle: true,
    format: "iife" as const,
    platform: "browser" as const,
    target: target.esbuildTarget,
    sourcemap: false,
    minify: false,
    legalComments: "none" as const,
    logLevel: "info" as const,
  };

  await build({
    ...common,
    entryPoints: [join(extension, "src", "background", "index.ts")],
    outfile: join(output, "background.js"),
  });
  await build({
    ...common,
    entryPoints: [join(extension, "src", "popup", "index.ts")],
    outfile: join(output, "popup.js"),
  });
  await build({
    ...common,
    entryPoints: [join(extension, "src", "content", "index.ts")],
    outfile: join(output, "content.js"),
  });
  if (target.page) {
    await build({
      ...common,
      entryPoints: [join(extension, "src", "page", "entry.ts")],
      outfile: join(output, "page.js"),
    });
  }

  const manifestText = await readFile(join(extension, target.manifest), "utf8");
  const manifest = JSON.parse(manifestText) as Record<string, unknown>;
  manifest.version = version;
  await writeFile(join(output, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

  await cp(join(extension, "src", "popup", "index.html"), join(output, "popup.html"));
  await cp(join(extension, "src", "popup", "popup.css"), join(output, "popup.css"));

  for (const icon of icons) {
    await cp(join(root, "build", "icons", icon.source), join(output, "icons", icon.name));
  }
}

console.log("Extension builds written to extension/dist/chrome and extension/dist/firefox.");
