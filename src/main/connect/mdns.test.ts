import { describe, expect, it, vi } from "vitest";
import type { AdbRunner } from "../adb.js";
import { findConnectService, findMdnsService, listMdnsServices, parseMdnsServices } from "./mdns.js";

const MDNS_OUTPUT = [
  "List of discovered mdns services",
  "adb-R5CT1234ABCD-gh-a1b2c3d4\t_adb-tls-pairing._tcp\t192.168.1.24:41023",
  "adb-R5CT1234ABCD-gh-a1b2c3d4\t_adb-tls-connect._tcp.\t192.168.1.24:37055",
  "adb-R5CT1234ABCD-other\t_adb-tls-connect._tcp\t192.168.1.24:37056",
  "adb-R5CT1234ABCD-old\t_adb._tcp\t192.168.1.24:5555",
  "broken line",
  "",
].join("\r\n");

describe("parseMdnsServices", () => {
  it("reads realistic adb mdns services output with tabs and trailing dots", () => {
    const services = parseMdnsServices(MDNS_OUTPUT);
    expect(services).toEqual([
      {
        name: "adb-R5CT1234ABCD-gh-a1b2c3d4",
        type: "_adb-tls-pairing._tcp",
        host: "192.168.1.24",
        port: 41023,
        address: "192.168.1.24:41023",
      },
      {
        name: "adb-R5CT1234ABCD-gh-a1b2c3d4",
        type: "_adb-tls-connect._tcp",
        host: "192.168.1.24",
        port: 37055,
        address: "192.168.1.24:37055",
      },
      {
        name: "adb-R5CT1234ABCD-other",
        type: "_adb-tls-connect._tcp",
        host: "192.168.1.24",
        port: 37056,
        address: "192.168.1.24:37056",
      },
      {
        name: "adb-R5CT1234ABCD-old",
        type: "_adb._tcp",
        host: "192.168.1.24",
        port: 5555,
        address: "192.168.1.24:5555",
      },
    ]);
  });

  it("handles spaces instead of tabs and skips malformed rows", () => {
    const services = parseMdnsServices(
      ["List of discovered mdns services", "my-phone  _adb-tls-pairing._tcp  10.0.0.8:37099", "bad\ttype\tnot-an-address"].join(
        "\n",
      ),
    );
    expect(services).toEqual([
      {
        name: "my-phone",
        type: "_adb-tls-pairing._tcp",
        host: "10.0.0.8",
        port: 37099,
        address: "10.0.0.8:37099",
      },
    ]);
  });
});

describe("find services", () => {
  it("finds the pairing service for a generated QR name and the matching connect service", () => {
    const services = parseMdnsServices(MDNS_OUTPUT);
    const pairing = findMdnsService(services, "_adb-tls-pairing._tcp", "adb-R5CT1234ABCD-gh-a1b2c3d4");
    expect(pairing?.address).toBe("192.168.1.24:41023");
    expect(findMdnsService(services, "_adb-tls-pairing._tcp", "other")).toBeUndefined();
    const connect = findConnectService(services, "adb-R5CT1234ABCD-gh-a1b2c3d4", "192.168.1.24");
    expect(connect?.address).toBe("192.168.1.24:37055");
  });
});

describe("listMdnsServices", () => {
  it("runs adb mdns services with a timeout and reports errors as data", async () => {
    const run = vi.fn<AdbRunner>(async () => Buffer.from(MDNS_OUTPUT));
    const result = await listMdnsServices(run);
    expect(run).toHaveBeenCalledWith(["mdns", "services"], { timeoutMs: 5000 });
    expect(result.ok && result.services.length).toBe(4);

    const failing = vi.fn<AdbRunner>(async () => {
      throw new Error("adb mdns services failed with code 1.");
    });
    expect(await listMdnsServices(failing)).toEqual({
      ok: false,
      error: "adb mdns services failed with code 1.",
      raw: "",
    });
  });
});
