import { describe, expect, it } from "vitest";
import {
  compareScopes,
  formatScope,
  isPublicSuffix,
  parseScope,
  safeAddress,
  sameScope,
  scopeCovers,
  scopeFromDriver,
  scopeLabel,
  scopeOfAddress,
} from "./scope.js";

describe("scopes", () => {
  it("parses, formats and compares android, web and desktop scopes", () => {
    expect(parseScope("android:com.example")).toEqual({ kind: "android", target: "com.example" });
    expect(parseScope("web:Example.COM.")).toEqual({ kind: "web", target: "example.com" });
    expect(parseScope("desktop:C:\\Program Files\\Example.EXE")).toEqual({ kind: "desktop", target: "example.exe" });
    const web = parseScope("web:example.com");
    if (web === undefined) throw new Error("No scope.");
    expect(formatScope(web)).toBe("web:example.com");
    expect(formatScope({ kind: "android", target: "com.example" })).toBe("android:com.example");
    expect(scopeLabel(web)).toBe("example.com");
    expect(scopeLabel("desktop:example.exe")).toBe("example.exe");
    expect(scopeLabel("android:com.example")).toBe("com.example");
    expect(sameScope("web:EXAMPLE.com", "web:example.com")).toBe(true);
    expect(sameScope("desktop:A.EXE", "desktop:a.exe")).toBe(true);
    expect(sameScope("android:com.example", "web:example.com")).toBe(false);
    expect([ "web:z.example", "android:com.example", "desktop:a.exe"].toSorted(compareScopes)).toEqual([
      "android:com.example",
      "desktop:a.exe",
      "web:z.example",
    ]);
  });

  it("refuses missing kinds, bad names and public suffixes", () => {
    for (const value of ["", "example.com", "web:", "web:co.uk", "web:com", "web:uk", "web:github.io", "web:a..com", "android:example", "desktop:", "other:example.com"]) {
      expect(parseScope(value)).toBeUndefined();
    }
    expect(isPublicSuffix("co.uk")).toBe(true);
    expect(isPublicSuffix("com.au")).toBe(true);
    expect(isPublicSuffix("example.co.uk")).toBe(false);
    expect(isPublicSuffix("localhost")).toBe(false);
  });

  it("covers a website's subdomains but never another site or a public suffix", () => {
    expect(scopeCovers("web:example.com", "web:example.com")).toBe(true);
    expect(scopeCovers("web:example.com", "web:shop.example.com")).toBe(true);
    expect(scopeCovers("web:example.com", "web:a.b.example.com")).toBe(true);
    expect(scopeCovers("web:example.com", "web:evil-example.com")).toBe(false);
    expect(scopeCovers("web:example.com", "web:example.com.evil.com")).toBe(false);
    expect(scopeCovers("web:example.com", "web:evil.com")).toBe(false);
    expect(scopeCovers("web:co.uk", "web:shop.co.uk")).toBe(false);
    expect(scopeCovers("web:example.co.uk", "web:shop.example.co.uk")).toBe(true);
    expect(scopeCovers("web:example.co.uk", "web:other.co.uk")).toBe(false);
    expect(scopeCovers("android:com.example", "android:com.example")).toBe(true);
    expect(scopeCovers("android:com.example", "android:com.example.extra")).toBe(false);
    expect(scopeCovers("desktop:example.exe", "desktop:Example.EXE")).toBe(true);
    expect(scopeCovers("desktop:example.exe", "desktop:other.exe")).toBe(false);
    expect(scopeCovers("web:127.0.0.1", "web:127.0.0.1")).toBe(true);
    expect(scopeCovers("web:127.0.0.1", "web:1.127.0.0.1")).toBe(false);
  });

  it("takes the website scope from an address without its port or query", () => {
    expect(formatScope(scopeOfAddress("https://Shop.Example.com:8443/a/b?q=secret#part") ?? { kind: "android", target: "x" })).toBe("web:shop.example.com");
    expect(scopeOfAddress("javascript:alert(1)")).toBeUndefined();
    expect(scopeOfAddress("https://co.uk/x")).toBeUndefined();
  });

  it("reads a driver's bare scope according to the device", () => {
    expect(scopeFromDriver("example.com", "browser")).toEqual({ kind: "web", target: "example.com" });
    expect(scopeFromDriver("localhost:3000", "browser")).toEqual({ kind: "web", target: "localhost" });
    expect(scopeFromDriver("C:\\Apps\\Thing.EXE", "desktop")).toEqual({ kind: "desktop", target: "thing.exe" });
    expect(scopeFromDriver("com.example.app", "android")).toEqual({ kind: "android", target: "com.example.app" });
    expect(scopeFromDriver("web:shop.example.com", "browser")).toEqual({ kind: "web", target: "shop.example.com" });
    expect(scopeFromDriver(undefined, "browser")).toBeUndefined();
  });

  it("hides query values and user info in addresses helpers see", () => {
    expect(safeAddress("https://user:pass@example.com/path?q=private&x=1#top")).toBe("https://example.com/path?q=…&x=…");
    expect(safeAddress("/item?id=42", "https://example.com/list")).toBe("https://example.com/item?id=…");
    expect(safeAddress("data:text/plain,secret")).toBe("data:");
  });
});
