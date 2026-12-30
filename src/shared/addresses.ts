/** Where a host is, going only by how it is written. A name can still lead anywhere. */
export type Place = "this-computer" | "link-local" | "home-network" | "elsewhere";

function placeOfNumbers(a: number, b: number): Place {
  if (a === 127 || a === 0) return "this-computer";
  if (a === 169 && b === 254) return "link-local";
  // 100.64 to 100.127 are private networks such as Tailscale's.
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return "home-network";
  return "elsewhere";
}

/** Takes the host of an address, or an IP address as the browser reports it. */
export function placeOf(host: string): Place {
  const bare = host.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  const address = `http://${bare.includes(":") ? `[${bare}]` : bare}/`;
  if (!URL.canParse(address)) return "elsewhere";
  // The URL parser turns every way to write an IP address into one: 0x7f.1 and 2130706433 are 127.0.0.1.
  const name = new URL(address).hostname.replace(/^\[|\]$/g, "");
  const v4 = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(name);
  if (v4 !== null) return placeOfNumbers(Number(v4[1]), Number(v4[2]));
  if (name.includes(":")) {
    if (name === "::1" || name === "::") return "this-computer";
    if (/^fe[89ab]/.test(name)) return "link-local";
    if (/^f[cd]/.test(name)) return "home-network";
    // An IPv4 address inside an IPv6 one.
    const mapped = /^::ffff:([0-9a-f]+):[0-9a-f]+$/.exec(name);
    const high = Number.parseInt(mapped?.[1] ?? "", 16);
    return mapped === null ? "elsewhere" : placeOfNumbers(high >> 8, high & 255);
  }
  if (name === "localhost" || name.endsWith(".localhost")) return "this-computer";
  return !name.includes(".") || name.endsWith(".local") ? "home-network" : "elsewhere";
}
