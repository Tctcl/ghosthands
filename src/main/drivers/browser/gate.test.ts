import { connect, createServer, type AddressInfo, type Server } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Gate, type TestAllowance } from "./gate.js";

describe("the gate between a browser and the network", () => {
  let server: Server;
  let port = 0;
  let visits = 0;
  let gate: Gate;

  beforeEach(async () => {
    visits = 0;
    server = createServer((socket) => {
      visits += 1;
      socket.on("error", () => undefined);
      socket.on("data", (data) => socket.write(`echo ${String(data)}`));
    });
    await new Promise<void>((resolve) => void server.listen(0, resolve));
    ({ port } = server.address() as AddressInfo);
  });
  afterEach(() => {
    gate.close();
    server.close();
  });

  /** What a browser does. Sends everything in tiny pieces, and "hi" once it is connected. */
  async function ask(allowance: TestAllowance, host: string | readonly number[], to = port, allowed?: string): Promise<string> {
    gate = await Gate.open(allowance);
    if (allowed !== undefined) gate.allow(allowed);
    const where = typeof host === "string" ? [3, host.length, ...Buffer.from(host)] : [host.length === 4 ? 1 : 4, ...host];
    const socket = connect(gate.port, "127.0.0.1");
    let got: Buffer = Buffer.alloc(0);
    return new Promise((resolve) => {
      socket.on("error", () => undefined);
      socket.on("close", () => resolve("refused"));
      socket.on("data", (data: Buffer) => {
        got = Buffer.concat([got, data]);
        if (got.length === 12 && got[3] === 0) socket.write("hi");
        if (got.length > 12) {
          resolve(got.subarray(12).toString());
          socket.destroy();
        }
      });
      for (const byte of [5, 1, 0, 5, 1, 0, ...where, to >> 8, to & 255]) socket.write(Buffer.from([byte]));
    });
  }

  it("passes everything on to an address it allows", async () => {
    expect(await ask({ thisComputer: true }, "127.0.0.1")).toBe("echo hi");
    gate.close();
    expect(await ask({ thisComputer: true }, [127, 0, 0, 1])).toBe("echo hi");
    expect(visits).toBe(2);
  });

  it.each([
    ["a name for this computer", { names: { "rebind.test": ["127.0.0.1"] } }, "rebind.test"],
    ["the same in IPv6", { names: { "rebind.test": ["::1"] } }, "REBIND.test."],
    ["a name with one good address", { names: { "rebind.test": ["93.184.215.14", "127.0.0.1"] } }, "rebind.test"],
    ["a name for cloud metadata", { names: { "rebind.test": ["169.254.169.254"] } }, "rebind.test"],
    ["localhost", {}, "localhost"],
    ["an address of this computer", {}, [127, 0, 0, 1]],
    ["one in IPv6", {}, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]],
    ["an IPv4 address inside an IPv6 one", {}, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 127, 0, 0, 1]],
  ] as const)("refuses %s before anything is sent", async (_what, allowance, host) => {
    expect(await ask(allowance, host)).toBe("refused");
    expect(gate.problemSince(0)).toContain("leads to this computer");
    expect(visits).toBe(0);
  });

  it("opens the home network only at the address the user allowed", async () => {
    const names = { "nas.test": ["192.168.77.1"] };
    expect(await ask({ names }, "nas.test")).toBe("refused");
    expect(gate.problemSince(0)).toContain("user's own network");
    gate.close();
    await ask({ names }, "nas.test", port, `http://nas.test:${port + 1}/`);
    expect(gate.problemSince(0)).toContain("user's own network");
  });

  it("closes the door on anything that isn't a browser's request", async () => {
    gate = await Gate.open();
    const socket = connect(gate.port, "127.0.0.1");
    const closed = new Promise<void>((resolve) => void socket.once("close", () => resolve()));
    socket.on("error", () => undefined);
    socket.write("GET / HTTP/1.1\r\nHost: x\r\n\r\n");
    await closed;
    expect(visits).toBe(0);
  });
});
