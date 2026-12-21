import { describe, expect, it, vi } from "vitest";
import type { MdnsService } from "../../shared/connect.js";
import type { AdbRunner } from "../adb.js";
import { pairWithQr } from "./pair-qr.js";

const NAME = "adb-R5CT1234ABCD-gh-a1b2c3d4";
const PASSWORD = "k7m2p9qx4t";
const PAIRING: MdnsService = {
  name: NAME,
  type: "_adb-tls-pairing._tcp",
  host: "192.168.1.24",
  port: 41023,
  address: "192.168.1.24:41023",
};
const CONNECT: MdnsService = {
  name: NAME,
  type: "_adb-tls-connect._tcp",
  host: "192.168.1.24",
  port: 37055,
  address: "192.168.1.24:37055",
};

describe("pairWithQr", () => {
  it("waits until the phone's pairing service appears", async () => {
    const run = vi.fn<AdbRunner>();
    const result = await pairWithQr(
      run,
      { name: NAME, password: PASSWORD },
      { listServices: async () => ({ ok: true, services: [], raw: "List of discovered mdns services\n" }) },
    );
    expect(result).toMatchObject({ status: "waiting" });
    expect(run).not.toHaveBeenCalled();
  });

  it("pairs with the QR password, connects to the connect service and remembers it", async () => {
    const calls: string[][] = [];
    const run = vi.fn<AdbRunner>(async (args) => {
      calls.push([...args]);
      return Buffer.from(
        args[0] === "pair"
          ? `Successfully paired to ${PAIRING.address} [guid=adb-R5CT1234ABCD]\n`
          : `connected to ${CONNECT.address}\n`,
      );
    });
    const lists = [
      { ok: true as const, services: [PAIRING], raw: "pairing\n" },
      { ok: true as const, services: [PAIRING, CONNECT], raw: "connect\n" },
    ];
    let listIndex = 0;
    const remember = vi.fn<(address: string) => void>();
    const result = await pairWithQr(
      run,
      { name: NAME, password: PASSWORD },
      {
        listServices: async () => lists[Math.min(listIndex++, lists.length - 1)] ?? { ok: true, services: [], raw: "" },
        wait: async () => undefined,
        remember,
      },
    );
    expect(result).toMatchObject({
      status: "paired",
      serial: "192.168.1.24:37055",
      message: expect.stringContaining("Paired and connected to 192.168.1.24:37055."),
    });
    expect(calls).toEqual([
      ["pair", "192.168.1.24:41023", PASSWORD],
      ["connect", "192.168.1.24:37055"],
    ]);
    expect(remember).toHaveBeenCalledWith("192.168.1.24:37055");
  });

  it("reports a wrong QR password without trying to connect", async () => {
    const run = vi.fn<AdbRunner>(async () => Buffer.from("Failed: Wrong password or connection was dropped.\n"));
    const result = await pairWithQr(
      run,
      { name: NAME, password: PASSWORD },
      { listServices: async () => ({ ok: true, services: [PAIRING], raw: "" }) },
    );
    expect(result).toMatchObject({
      status: "error",
      error: expect.stringContaining("Pairing failed: Failed: Wrong password or connection was dropped."),
    });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("reports paired when no connect service appears after polling", async () => {
    const run = vi.fn<AdbRunner>(async () => Buffer.from(`Successfully paired to ${PAIRING.address}\n`));
    const result = await pairWithQr(
      run,
      { name: NAME, password: PASSWORD },
      {
        listServices: async () => ({ ok: true, services: [PAIRING], raw: "" }),
        wait: async () => undefined,
        connectPollAttempts: 2,
      },
    );
    expect(result).toMatchObject({
      status: "error",
      error: expect.stringContaining("Paired, but the phone's connect service didn't appear."),
    });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("surfaces adb pair timeouts and connect failures", async () => {
    const timeout = await pairWithQr(
      vi.fn<AdbRunner>(async () => {
        throw new Error("adb pair timed out after 30000 ms.");
      }),
      { name: NAME, password: PASSWORD },
      { listServices: async () => ({ ok: true, services: [PAIRING], raw: "" }) },
    );
    expect(timeout).toMatchObject({ status: "error", error: expect.stringContaining("adb pair timed out") });

    const refused = await pairWithQr(
      vi.fn<AdbRunner>(async (args) =>
        Buffer.from(args[0] === "pair" ? `Successfully paired to ${PAIRING.address}` : "failed to connect to '192.168.1.24:37055': Connection refused"),
      ),
      { name: NAME, password: PASSWORD },
      { listServices: async () => ({ ok: true, services: [PAIRING, CONNECT], raw: "" }) },
    );
    expect(refused).toMatchObject({
      status: "error",
      error: expect.stringContaining("Paired, but connecting failed: failed to connect"),
    });
  });
});
