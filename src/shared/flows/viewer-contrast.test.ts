import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

type Theme = Readonly<Record<string, string>>;

function parseBlock(css: string, marker: string): Theme {
  const start = css.indexOf(marker);
  if (start < 0) throw new Error(`Missing token block: ${marker}`);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  const body = css.slice(open + 1, close);
  const tokens: Record<string, string> = {};
  for (const match of body.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    const name = match[1];
    const value = match[2]?.trim();
    if (name !== undefined && value !== undefined) tokens[name] = value;
  }
  return tokens;
}

function channel(value: number): number {
  const srgb = value / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (match?.[1] === undefined) throw new Error(`Not a hex colour: ${hex}`);
  const value = Number.parseInt(match[1], 16);
  const red = channel((value >> 16) & 255);
  const green = channel((value >> 8) & 255);
  const blue = channel(value & 255);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(foreground: string, background: string): number {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

const tokensCss = readFileSync(fileURLToPath(new URL("../../renderer/src/styles/tokens.css", import.meta.url)), "utf8");
const themes: readonly { readonly name: string; readonly tokens: Theme }[] = [
  { name: "dark", tokens: parseBlock(tokensCss, ':root, [data-theme="dark"]') },
  { name: "light", tokens: parseBlock(tokensCss, '[data-theme="light"]') },
];

const PAIRS: readonly (readonly [string, string])[] = [
  ["ink", "ground"],
  ["ink", "surface"],
  ["ink", "raised"],
  ["muted", "ground"],
  ["muted", "surface"],
  ["muted", "raised"],
  ["on-agent", "agent-1"],
  ["on-agent", "agent-2"],
  ["on-agent", "agent-3"],
  ["on-agent", "agent-4"],
  ["on-agent", "agent-5"],
  ["on-agent", "agent-6"],
  ["on-ecto", "ecto"],
  ["on-lantern", "lantern"],
  ["ecto", "ground"],
  ["ecto", "surface"],
  ["lantern", "ground"],
  ["lantern", "surface"],
  ["live", "ground"],
  ["live", "surface"],
];

describe("viewer token contrast", () => {
  for (const theme of themes) {
    it(`meets 4.5:1 for all viewer text and bar pairs in ${theme.name}`, () => {
      for (const [foreground, background] of PAIRS) {
        const fg = theme.tokens[foreground];
        const bg = theme.tokens[background];
        expect(fg, `${theme.name} --${foreground}`).toBeDefined();
        expect(bg, `${theme.name} --${background}`).toBeDefined();
        if (fg === undefined || bg === undefined) continue;
        expect(contrast(fg, bg), `${theme.name}: ${foreground} on ${background}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});
