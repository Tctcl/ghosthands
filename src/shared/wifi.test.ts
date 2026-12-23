import { describe, expect, it } from "vitest";
import type { MdnsService } from "./connect.js";
import { findWifiServiceForSerial, isDeviceSerial, isWifiAddress } from "./wifi.js";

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

describe("isDeviceSerial", () => {
  it("accepts common serials and rejects empty or odd values", () => {
    for (const serial of ["R5CT1234ABCD", "emulator-5554", "19241FDEE00123", "a.b_c-d"]) {
      expect(isDeviceSerial(serial)).toBe(true);
    }
    for (const serial of ["", "has space", "semi;colon", "x".repeat(65)]) {
      expect(isDeviceSerial(serial)).toBe(false);
    }
  });
});

function service(overrides: Partial<MdnsService> = {}): MdnsService {
  return {
    name: "adb-R5CT1234ABCD-AbCdEf",
    type: "_adb-tls-connect._tcp",
    host: "192.168.1.24",
    port: 37055,
    address: "192.168.1.24:37055",
    ...overrides,
  };
}

describe("findWifiServiceForSerial", () => {
  it("finds the connect service whose name starts with adb-<serial>-", () => {
    const services = [service()];
    expect(findWifiServiceForSerial(services, "R5CT1234ABCD")?.address).toBe("192.168.1.24:37055");
    expect(findWifiServiceForSerial(services, "r5ct1234abcd")?.address).toBe("192.168.1.24:37055");
  });

  it("ignores pairing services, other serials and serials that only share a prefix", () => {
    const services = [
      service({ name: "adb-R5CT1234ABCD-AbCdEf", type: "_adb-tls-pairing._tcp" }),
      service({ name: "adb-OTHER123-AbCdEf" }),
      service({ name: "adb-R5CT1234ABCDE-AbCdEf" }),
      service({ name: "R5CT1234ABCD-AbCdEf" }),
    ];
    expect(findWifiServiceForSerial(services, "R5CT1234ABCD")).toBeUndefined();
  });
});
