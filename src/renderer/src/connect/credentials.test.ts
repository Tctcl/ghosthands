import { describe, expect, it } from "vitest";
import { isSafeQrCredential } from "../../../shared/connect.js";
import { generateQrCredentials } from "./credentials.js";

describe("generateQrCredentials", () => {
  it("builds safe QR credentials from random bytes", () => {
    const credentials = generateQrCredentials((bytes) => bytes.fill(255));
    expect(credentials.name).toBe("gh-ffffffff");
    expect(credentials.password).toHaveLength(12);
    expect(credentials.password).toBe("CCCCCCCCCCCC");
    expect(isSafeQrCredential(credentials.name)).toBe(true);
    expect(isSafeQrCredential(credentials.password)).toBe(true);
  });

  it("uses a gh- prefix and 12-character password", () => {
    const credentials = generateQrCredentials((bytes) => bytes.fill(0));
    expect(credentials.name).toBe("gh-00000000");
    expect(credentials.password).toHaveLength(12);
    expect(credentials.password).toBe("aaaaaaaaaaaa");
  });
});
