import { describe, expect, it } from "vitest";
import {
  BRAND_GUIDES,
  brandForVendorId,
  brandGuide,
  isKnownAndroidVendor,
  isSafeQrCredential,
  wifiQrPayload,
} from "./connect.js";

describe("connect brand mapping", () => {
  it("maps common Android USB vendor ids to brands", () => {
    expect(brandForVendorId("18D1")).toBe("google");
    expect(brandForVendorId("04e8")).toBe("samsung");
    expect(brandForVendorId("2717")).toBe("xiaomi");
    expect(brandForVendorId("2a70")).toBe("oneplus");
    expect(brandForVendorId("22d9")).toBe("oneplus");
    expect(brandForVendorId("22b8")).toBe("motorola");
    expect(brandForVendorId("0fce")).toBe("sony");
    expect(brandForVendorId("12d1")).toBe("huawei");
    expect(brandForVendorId("2e04")).toBe("nothing");
    expect(brandForVendorId("ffff")).toBe("generic");
  });

  it("knows which vendors are Android phones and has guides for every brand", () => {
    expect(isKnownAndroidVendor("18d1")).toBe(true);
    expect(isKnownAndroidVendor("046d")).toBe(false);
    expect(BRAND_GUIDES.map((guide) => guide.id)).toEqual([
      "google",
      "samsung",
      "xiaomi",
      "oneplus",
      "motorola",
      "sony",
      "huawei",
      "nothing",
      "generic",
    ]);
    for (const guide of BRAND_GUIDES) {
      expect(guide.steps.length).toBeGreaterThanOrEqual(4);
      expect(guide.steps.join(" ").toLowerCase()).toContain("usb debugging");
      expect(guide.driverUrl).toMatch(/^https:\/\//);
      expect(brandGuide(guide.id)).toBe(guide);
    }
  });
});

describe("wifi QR payload", () => {
  it("builds the Android ADB pairing payload", () => {
    expect(wifiQrPayload("gh-a1b2c3d4", "secret123456")).toBe("WIFI:T:ADB;S:gh-a1b2c3d4;P:secret123456;;");
  });

  it("rejects QR credentials with delimiters or spaces", () => {
    expect(isSafeQrCredential("gh-a1b2c3d4")).toBe(true);
    expect(isSafeQrCredential("has space")).toBe(false);
    expect(isSafeQrCredential("semi;colon")).toBe(false);
    expect(isSafeQrCredential("")).toBe(false);
  });
});
