/**
 * What a helper, adapter, map or saved knowledge belongs to: an Android app, a website or a desktop
 * program. A scope is written `kind:target`, such as `web:example.com`.
 */
export const SCOPE_KINDS = ["android", "web", "desktop"] as const;
export type ScopeKind = (typeof SCOPE_KINDS)[number];

export interface Scope {
  readonly kind: ScopeKind;
  /** The package, the website's host or the program's file name. */
  readonly target: string;
}

const ANDROID_PACKAGE = /^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/;
const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DESKTOP_NAME = /^[^\p{Cc}\\:*?"<>|]{1,100}$/u;

/**
 * Second-level names that are public suffixes, where anyone can register a name under them.
 * A helper for `web:co.uk` must never cover every UK website.
 */
const PUBLIC_SUFFIXES: ReadonlySet<string> = new Set([
  // United Kingdom
  "co.uk", "org.uk", "me.uk", "net.uk", "ac.uk", "gov.uk", "ltd.uk", "plc.uk", "sch.uk",
  // Australia, New Zealand, Canada
  "com.au", "net.au", "org.au", "edu.au", "gov.au", "asn.au", "id.au",
  "co.nz", "net.nz", "org.nz", "govt.nz", "ac.nz", "school.nz", "geek.nz",
  "co.ca", "gc.ca",
  // Japan, Korea, China, Taiwan, Hong Kong, Singapore, India
  "co.jp", "ne.jp", "or.jp", "ac.jp", "go.jp", "ed.jp", "gr.jp",
  "co.kr", "ne.kr", "or.kr", "go.kr", "ac.kr", "re.kr",
  "com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn", "ac.cn",
  "com.tw", "net.tw", "org.tw", "gov.tw", "edu.tw", "idv.tw",
  "com.hk", "org.hk", "edu.hk", "gov.hk", "net.hk", "idv.hk",
  "com.sg", "net.sg", "org.sg", "edu.sg", "gov.sg",
  "co.in", "net.in", "org.in", "gov.in", "ac.in", "edu.in", "res.in", "firm.in",
  "com.pk", "net.pk", "org.pk", "gov.pk", "edu.pk",
  // Europe
  "com.de", "net.de", "org.de", "co.at", "or.at", "ac.at", "gv.at",
  "co.at", "com.pl", "net.pl", "org.pl", "gov.pl", "edu.pl",
  "com.ua", "net.ua", "org.ua", "gov.ua", "edu.ua", "kiev.ua",
  "com.ru", "net.ru", "org.ru", "gov.ru", "edu.ru", "msk.ru", "spb.ru",
  "co.fr", "com.fr", "asso.fr", "nom.fr", "prd.fr", "tm.fr",
  "co.es", "com.es", "nom.es", "org.es", "gob.es", "edu.es",
  "com.pt", "org.pt", "edu.pt", "gov.pt",
  "com.gr", "net.gr", "org.gr", "edu.gr", "gov.gr",
  "com.tr", "net.tr", "org.tr", "gov.tr", "edu.tr", "bel.tr",
  "com.ro", "org.ro", "gov.ro", "edu.ro",
  "co.hu", "com.hu", "org.hu", "gov.hu", "edu.hu",
  "com.cz", "net.cz", "org.cz", "gov.cz", "edu.cz",
  "com.se", "org.se", "gov.se", "edu.se",
  "co.no", "com.no", "org.no", "gov.no", "edu.no",
  "com.dk", "org.dk", "gov.dk", "edu.dk",
  "com.fi", "org.fi", "gov.fi", "edu.fi",
  "com.ch", "org.ch", "gov.ch", "edu.ch",
  "co.be", "com.be", "org.be", "gov.be", "edu.be",
  "co.nl", "com.nl", "org.nl", "gov.nl", "edu.nl",
  "com.ie", "org.ie", "gov.ie", "edu.ie",
  "com.it", "org.it", "gov.it", "edu.it",
  // Americas, Africa, Middle East, Asia
  "com.br", "net.br", "org.br", "gov.br", "edu.br", "ind.br", "blog.br",
  "com.mx", "org.mx", "gob.mx", "edu.mx", "net.mx",
  "com.ar", "org.ar", "gov.ar", "edu.ar", "net.ar",
  "com.co", "org.co", "gov.co", "edu.co", "net.co",
  "com.pe", "org.pe", "gob.pe", "edu.pe", "net.pe",
  "com.ve", "org.ve", "gob.ve", "edu.ve", "net.ve",
  "com.cl", "org.cl", "gob.cl", "edu.cl", "net.cl",
  "com.uy", "org.uy", "gub.uy", "edu.uy", "net.uy",
  "co.za", "org.za", "gov.za", "edu.za", "net.za", "ac.za",
  "com.eg", "org.eg", "gov.eg", "edu.eg", "net.eg",
  "co.ke", "or.ke", "go.ke", "ac.ke",
  "com.ng", "org.ng", "gov.ng", "edu.ng", "net.ng",
  "com.ma", "org.ma", "gov.ma", "ac.ma", "net.ma",
  "com.sa", "net.sa", "org.sa", "gov.sa", "edu.sa",
  "co.il", "org.il", "ac.il", "gov.il", "muni.il",
  "com.ae", "net.ae", "org.ae", "gov.ae", "ac.ae",
  "com.my", "net.my", "org.my", "gov.my", "edu.my",
  "co.th", "or.th", "ac.th", "go.th", "in.th",
  "com.vn", "net.vn", "org.vn", "gov.vn", "edu.vn",
  "co.id", "or.id", "ac.id", "go.id", "web.id",
  "com.ph", "net.ph", "org.ph", "gov.ph", "edu.ph",
  // Shared hosting domains where anyone gets a name.
  "github.io", "pages.dev", "vercel.app", "netlify.app", "herokuapp.com", "appspot.com",
  "blogspot.com", "wordpress.com", "azurewebsites.net", "cloudfront.net", "web.app",
  "firebaseapp.com", "onrender.com", "fly.dev", "railway.app", "glitch.me",
]);

/** Whether a host is a public suffix, so nobody may claim it as one website. */
export function isPublicSuffix(host: string): boolean {
  const name = host.replace(/\.$/, "").toLowerCase();
  if (name === "" || name.includes(":") || /^\d+\.\d+\.\d+\.\d+$/.test(name)) return false;
  if (!name.includes(".")) return name !== "localhost";
  return PUBLIC_SUFFIXES.has(name);
}

function parseHost(target: string): string | undefined {
  const host = target.replace(/\.$/, "").toLowerCase();
  if (host === "" || host.length > 253) return undefined;
  if (host.includes("/") || host.includes("@") || host.includes("?") || host.includes("#")) return undefined;
  if (host.includes(":")) return undefined;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const parts = host.split(".").map(Number);
    if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return undefined;
    return host;
  }
  if (!host.split(".").every((label) => HOST_LABEL.test(label))) return undefined;
  if (host.split(".").length === 1 && host !== "localhost") return undefined;
  if (isPublicSuffix(host)) return undefined;
  return host;
}

/** Parses `android:com.example`, `web:example.com` or `desktop:example.exe`. Undefined when it isn't one. */
export function parseScope(text: string): Scope | undefined {
  if (typeof text !== "string") return undefined;
  const at = text.indexOf(":");
  if (at <= 0) return undefined;
  const kind = text.slice(0, at).trim().toLowerCase();
  const raw = text.slice(at + 1).trim();
  if (raw === "") return undefined;
  if (kind === "android") {
    return ANDROID_PACKAGE.test(raw) ? { kind, target: raw } : undefined;
  }
  if (kind === "web") {
    const host = parseHost(raw);
    return host === undefined ? undefined : { kind, target: host };
  }
  if (kind === "desktop") {
    const name = raw.split(/[\\/]/).at(-1) ?? "";
    if (!DESKTOP_NAME.test(name) || name === "." || name === "..") return undefined;
    return { kind, target: name.toLowerCase() };
  }
  return undefined;
}

/** The scope for a kind and its target, such as `("web", "example.com")`. */
export function scopeOf(kind: ScopeKind, target: string): Scope | undefined {
  return parseScope(`${kind}:${target}`);
}

/** The scope an Android package belongs to. */
export function scopeOfPackage(packageName: string): Scope | undefined {
  return scopeOf("android", packageName);
}

/** The canonical text of a scope. */
export function formatScope(scope: Scope | string): string {
  const text = typeof scope === "string" ? scope : `${scope.kind}:${scope.target}`;
  const parsed = parseScope(text);
  if (parsed === undefined) throw new Error(`Not a valid scope: ${text}`);
  return `${parsed.kind}:${parsed.target}`;
}

/** A scope in canonical text form, or undefined when the text isn't a scope. */
export function canonicalScope(text: string): string | undefined {
  const parsed = parseScope(text);
  return parsed === undefined ? undefined : `${parsed.kind}:${parsed.target}`;
}

/** What a website address belongs to, without the query or the port. */
export function scopeOfAddress(address: string): Scope | undefined {
  if (!URL.canParse(address)) return undefined;
  const url = new URL(address);
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  return scopeOf("web", host);
}

/**
 * Turns what a driver reports as its scope into our scope. Drivers may say a package, a host or a program
 * path, with or without the `kind:` prefix. The device kind decides what a bare value means.
 */
export function scopeFromDriver(raw: string | undefined, deviceKind?: string, fallbackKind: ScopeKind = "android"): Scope | undefined {
  if (raw === undefined) return undefined;
  const text = raw.trim();
  if (text === "") return undefined;
  const direct = parseScope(text);
  if (direct !== undefined) return direct;
  if (text.includes("://")) return scopeOfAddress(text);
  const kind: ScopeKind = deviceKind === "browser" ? "web" : deviceKind === "desktop" ? "desktop" : deviceKind === "android" ? "android" : fallbackKind;
  if (kind === "web") {
    const withoutPath = text.split(/[/?#]/)[0] ?? text;
    const withoutUser = withoutPath.includes("@") ? withoutPath.slice(withoutPath.lastIndexOf("@") + 1) : withoutPath;
    const host = withoutUser.replace(/:\d+$/, "");
    return scopeOf("web", host);
  }
  if (kind === "desktop") {
    const base = text.split(/[\\/]/).at(-1) ?? text;
    return scopeOf("desktop", base);
  }
  return scopeOf("android", text);
}

/** Same kind and same target. */
export function sameScope(a: Scope | string, b: Scope | string): boolean {
  const first = typeof a === "string" ? parseScope(a) : a;
  const second = typeof b === "string" ? parseScope(b) : b;
  return first !== undefined && second !== undefined && first.kind === second.kind && first.target === second.target;
}

/** -1, 0 or 1, for sorting scopes by kind and then target. */
export function compareScopes(a: Scope | string, b: Scope | string): number {
  const first = typeof a === "string" ? parseScope(a) : a;
  const second = typeof b === "string" ? parseScope(b) : b;
  if (first === undefined || second === undefined) {
    const left = typeof a === "string" ? a : `${a.kind}:${a.target}`;
    const right = typeof b === "string" ? b : `${b.kind}:${b.target}`;
    return left.localeCompare(right);
  }
  if (first.kind !== second.kind) return first.kind.localeCompare(second.kind);
  return first.target.localeCompare(second.target);
}

/**
 * Whether everything in the inner scope belongs to the outer one. A website covers its subdomains,
 * a package or program only itself. A public suffix never covers anything.
 */
export function scopeCovers(outer: Scope | string, inner: Scope | string): boolean {
  const outside = typeof outer === "string" ? parseScope(outer) : outer;
  const inside = typeof inner === "string" ? parseScope(inner) : inner;
  if (outside === undefined || inside === undefined || outside.kind !== inside.kind) return false;
  if (outside.target === inside.target) return true;
  if (outside.kind !== "web" || isPublicSuffix(outside.target)) return false;
  // IP addresses have no subdomains.
  if (/^\d+\.\d+\.\d+\.\d+$/.test(outside.target) || /^\d+\.\d+\.\d+\.\d+$/.test(inside.target)) return false;
  return inside.target.endsWith(`.${outside.target}`);
}

/** What a scope is called for people: the package, the website or the program. */
export function scopeLabel(scope: Scope | string): string {
  const parsed = typeof scope === "string" ? parseScope(scope) : scope;
  if (parsed === undefined) return typeof scope === "string" ? scope : `${scope.kind}:${scope.target}`;
  return parsed.target;
}

/**
 * An address as a helper may see it: no user name, password or fragment, and every query value
 * replaced by `…`, because queries often carry a key, a search or a private value.
 */
function redactQuery(search: string): string {
  return search
    .split("&")
    .map((part) => {
      if (part === "") return part;
      const at = part.indexOf("=");
      return at < 0 ? `${part}=…` : `${part.slice(0, at + 1)}…`;
    })
    .join("&");
}

export function safeAddress(address: string, base?: string): string {
  let parsed: URL | undefined;
  try {
    parsed = base === undefined ? new URL(address) : new URL(address, base);
  } catch {
    parsed = undefined;
  }
  if (parsed !== undefined) {
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return parsed.protocol;
    const search = parsed.search;
    parsed.username = "";
    parsed.password = "";
    parsed.hash = "";
    parsed.search = "";
    return `${parsed.href}${search === "" ? "" : `?${redactQuery(search.slice(1))}`}`;
  }
  const noFragment = address.replace(/#.*$/s, "");
  const at = noFragment.indexOf("?");
  const withoutUser = (at < 0 ? noFragment : noFragment.slice(0, at)).replace(/\/\/[^/@]*@/, "//");
  return at < 0 ? withoutUser : `${withoutUser}?${redactQuery(noFragment.slice(at + 1))}`;
}
