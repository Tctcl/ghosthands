import { describe, expect, it } from "vitest";
import { DevicePinStore, type PinFile, type SecretCipher } from "./device-pins.js";

function memoryFile(initial?: string): PinFile & { readonly writes: string[]; content: string | undefined } {
  const writes: string[] = [];
  let content = initial;
  return {
    writes,
    get content() {
      return content;
    },
    read: () => content,
    write: (text) => {
      content = text;
      writes.push(text);
    },
  };
}

/** Reversible fake cipher. The encrypted bytes never contain the plaintext. */
function fakeCipher(): SecretCipher {
  const key = 0x5a;
  return {
    encrypt: (text) => {
      const bytes = Buffer.from(text, "utf8");
      const out = Buffer.alloc(bytes.length);
      for (let i = 0; i < bytes.length; i++) out[i] = (bytes[i] ?? 0) ^ key;
      return out;
    },
    decrypt: (data) => {
      const out = Buffer.alloc(data.length);
      for (let i = 0; i < data.length; i++) out[i] = (data[i] ?? 0) ^ key;
      return out.toString("utf8");
    },
  };
}

describe("DevicePinStore", () => {
  it("stores ciphertext only, reads the PIN back for unlock and clears it", () => {
    const file = memoryFile();
    const store = new DevicePinStore(file, fakeCipher());
    expect(store.available()).toBe(true);
    expect(store.has("SERIAL1")).toBe(false);

    store.set("SERIAL1", "123456");
    store.set("192.168.1.20:5555", "9876");

    expect(file.content).toBeDefined();
    expect(file.content).not.toContain("123456");
    expect(file.content).not.toContain("9876");
    expect(file.content).toContain("schemaVersion");
    expect(store.has("SERIAL1")).toBe(true);
    expect(store.get("SERIAL1")).toBe("123456");
    expect(store.get("192.168.1.20:5555")).toBe("9876");
    expect(store.serials()).toEqual(["192.168.1.20:5555", "SERIAL1"]);

    const reloaded = new DevicePinStore(file, fakeCipher());
    expect(reloaded.get("SERIAL1")).toBe("123456");

    expect(store.clear("SERIAL1")).toBe(true);
    expect(store.clear("SERIAL1")).toBe(false);
    expect(store.has("SERIAL1")).toBe(false);
    expect(file.content).not.toContain("SERIAL1");
    expect(store.get("192.168.1.20:5555")).toBe("9876");
  });

  it("refuses to save or decrypt without secure storage and never writes plaintext", () => {
    const file = memoryFile();
    const store = new DevicePinStore(file, undefined);
    expect(store.available()).toBe(false);
    expect(() => store.set("SERIAL1", "1234")).toThrow(/Secure storage isn't available/);
    expect(file.writes).toHaveLength(0);
    expect(store.get("SERIAL1")).toBeUndefined();
  });

  it("validates PIN format without writing or echoing the value", () => {
    const file = memoryFile();
    const store = new DevicePinStore(file, fakeCipher());
    for (const bad of ["", "123", "1234567890123", "12ab", " 1234"]) {
      expect(() => store.set("SERIAL1", bad)).toThrow("Use a PIN of 4 to 12 digits.");
    }
    expect(file.writes).toHaveLength(0);
  });

  it("does not leak a PIN when encryption fails", () => {
    const file = memoryFile();
    const store = new DevicePinStore(
      file,
      {
        encrypt: () => {
          throw new Error("keyring locked");
        },
        decrypt: () => "",
      },
    );
    let message = "";
    try {
      store.set("SERIAL1", "123456");
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain("couldn't encrypt the PIN");
    expect(message).not.toContain("123456");
    expect(file.writes).toHaveLength(0);
  });

  it("tolerates corrupt stored JSON and undecryptable entries", () => {
    expect(new DevicePinStore(memoryFile("{ broken"), fakeCipher()).serials()).toEqual([]);
    expect(new DevicePinStore(memoryFile('{"pins":{"SERIAL1":42}}'), fakeCipher()).serials()).toEqual([]);
    const bad = new DevicePinStore(memoryFile('{"schemaVersion":1,"pins":{"SERIAL1":"AAAA"}}'), {
      encrypt: (text) => Buffer.from(text),
      decrypt: () => {
        throw new Error("wrong key");
      },
    });
    expect(bad.has("SERIAL1")).toBe(true);
    expect(bad.get("SERIAL1")).toBeUndefined();
  });
});
