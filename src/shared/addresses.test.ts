import { describe, expect, it } from "vitest";
import { placeOf } from "./addresses.js";

describe("placeOf", () => {
  it.each([
    ["this-computer", ["localhost", "LOCALHOST.", "app.localhost", "127.0.0.1", "127.8.9.1", "0.0.0.0", "0x7f.1", "2130706433", "[::1]", "::1", "::ffff:127.0.0.1", "[::ffff:7f00:1]"]],
    ["link-local", ["169.254.169.254", "fe80::1", "[febf::1]", "::ffff:169.254.169.254"]],
    ["home-network", ["10.0.0.1", "172.16.0.1", "172.31.255.1", "192.168.178.1", "100.64.0.1", "100.127.9.9", "fd00::1", "fritz.local", "nas"]],
    ["elsewhere", ["shop.example", "8.8.8.8", "172.32.0.1", "100.63.0.1", "100.128.0.1", "169.253.1.1", "2001:db8::1", "localhost.example", "127.example", ""]],
  ])("%s", (place, hosts) => {
    for (const host of hosts) expect([host, placeOf(host)]).toEqual([host, place]);
  });
});
