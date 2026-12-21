import { describe, expect, it } from "vitest";
import { isWifiAddress } from "./wifi.js";

describe("isWifiAddress", () => {
  it("accepts ip:port and host:port addresses", () => {
    for (const address of ["192.168.1.20:5555", "phone.local:37099", "10.0.0.5:1", "my-phone.local:65535"]) {
      expect(isWifiAddress(address)).toBe(true);
    }
  });

  it("rejects malformed addresses and bad ports", () => {
    for (const address of [
      "",
      "192.168.1.20",
      ":5555",
      "192.168.1.20:",
      "192.168.1.20:0",
      "192.168.1.20:65536",
      "192.168.1.20:abc",
      "host name:5555",
      "host:5555:5556",
      "192.168.1.20;reboot:5555",
    ]) {
      expect(isWifiAddress(address)).toBe(false);
    }
  });
});
