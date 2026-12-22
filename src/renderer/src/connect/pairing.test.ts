import { describe, expect, it } from "vitest";
import { pairFormError, parseIpPort } from "./pairing";

describe("Wi-Fi pairing input", () => {
  it("parses an IP:port address", () => {
    expect(parseIpPort("192.168.1.42:37001")).toEqual({
      ok: true,
      value: { host: "192.168.1.42", port: 37001 },
    });
    expect(parseIpPort("  phone.local:5555 ")).toEqual({
      ok: true,
      value: { host: "phone.local", port: 5555 },
    });
  });

  it("reports what to fix for malformed addresses", () => {
    expect(parseIpPort("")).toMatchObject({ ok: false });
    expect(parseIpPort("192.168.1.42")).toMatchObject({ ok: false });
    expect(parseIpPort("192.168.1.42:")).toMatchObject({ ok: false });
    expect(parseIpPort("192.168.1.42:99999")).toMatchObject({ ok: false });
    expect(parseIpPort("192.168.1.42:abc")).toMatchObject({ ok: false });
    expect(parseIpPort("bad host:1234")).toMatchObject({ ok: false });
  });

  it("validates the four-field pairing form", () => {
    expect(
      pairFormError({ host: "192.168.1.42", pairingPort: 37001, code: "123456", connectPort: 5555 }),
    ).toBeUndefined();
    expect(
      pairFormError({ host: "", pairingPort: 37001, code: "123456", connectPort: 5555 }),
    ).toContain("IP address");
    expect(
      pairFormError({ host: "192.168.1.42", pairingPort: 37001, code: "12345", connectPort: 5555 }),
    ).toContain("6-digit");
    expect(
      pairFormError({ host: "192.168.1.42", pairingPort: 0, code: "123456", connectPort: 5555 }),
    ).toContain("pairing port");
    expect(
      pairFormError({ host: "192.168.1.42", pairingPort: 37001, code: "123456", connectPort: 70000 }),
    ).toContain("connect port");
  });
});
