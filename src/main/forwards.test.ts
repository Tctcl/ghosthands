import { describe, expect, it, vi } from "vitest";
import type { AdbRunner } from "./adb.js";
import { ForwardStore, parseForwards, type ForwardFile } from "./forwards.js";

function memoryFile(initial?: string): ForwardFile & { data: string | undefined } {
  const file = {
    data: initial,
    read: () => file.data,
    write: (text: string) => {
      file.data = text;
    },
  };
  return file;
}

describe("parseForwards", () => {
  it("reads remembered serials and ports", () => {
    const raw = JSON.stringify([
      { serial: "SERIAL1", port: 27183 },
      { serial: "192.168.1.5:5555", port: 40000 },
    ]);
    expect(parseForwards(raw)).toEqual([
      { serial: "SERIAL1", port: 27183 },
      { serial: "192.168.1.5:5555", port: 40000 },
    ]);
  });

  it("ignores missing or broken files and malformed entries", () => {
    expect(parseForwards(undefined)).toEqual([]);
    expect(parseForwards("{not json")).toEqual([]);
    expect(parseForwards('{"serial":"SERIAL1","port":27183}')).toEqual([]);
    expect(
      parseForwards(
        JSON.stringify([
          null,
          "SERIAL1",
          { serial: "SERIAL1" },
          { serial: "SERIAL1", port: "27183" },
          { serial: "SERIAL1", port: 0 },
          { serial: "SERIAL1", port: 70000 },
          { serial: "SERIAL1", port: 27183.5 },
          { serial: "bad serial", port: 27183 },
          { serial: "SERIAL1", port: 27183 },
        ]),
      ),
    ).toEqual([{ serial: "SERIAL1", port: 27183 }]);
  });
});

describe("ForwardStore", () => {
  it("records forwards, persists them and removes them by serial and port", () => {
    const file = memoryFile();
    const store = new ForwardStore(file);
    store.add("SERIAL1", 27183);
    store.add("SERIAL1", 27183);
    store.add("SERIAL2", 27184);
    expect(parseForwards(file.data)).toEqual([
      { serial: "SERIAL1", port: 27183 },
      { serial: "SERIAL2", port: 27184 },
    ]);

    const reloaded = new ForwardStore(file);
    reloaded.remove("SERIAL1", 27183);
    expect(parseForwards(file.data)).toEqual([{ serial: "SERIAL2", port: 27184 }]);
    reloaded.remove("SERIAL1", 27183);
    expect(parseForwards(file.data)).toEqual([{ serial: "SERIAL2", port: 27184 }]);
  });

  it("removes leftover forwards on startup, ignores errors and empties the file", async () => {
    const file = memoryFile(
      JSON.stringify([
        { serial: "SERIAL1", port: 27183 },
        { serial: "SERIAL2", port: 27184 },
      ]),
    );
    const store = new ForwardStore(file);
    const calls: string[][] = [];
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      calls.push([...args]);
      if (args[1] === "SERIAL1") throw new Error("device offline");
      return Buffer.from("");
    });

    await expect(store.cleanup(runAdb)).resolves.toBeUndefined();
    expect(calls).toEqual([
      ["-s", "SERIAL1", "forward", "--remove", "tcp:27183"],
      ["-s", "SERIAL2", "forward", "--remove", "tcp:27184"],
    ]);
    expect(file.data).toBe("[]");
    expect(new ForwardStore(file)).toBeInstanceOf(ForwardStore);

    calls.length = 0;
    await store.cleanup(runAdb);
    expect(calls).toEqual([]);
  });

  it("starts empty when the file is missing", async () => {
    const file = memoryFile();
    const store = new ForwardStore(file);
    const runAdb = vi.fn<AdbRunner>();
    await store.cleanup(runAdb);
    expect(runAdb).not.toHaveBeenCalled();
    expect(file.data).toBe("[]");
  });
});
