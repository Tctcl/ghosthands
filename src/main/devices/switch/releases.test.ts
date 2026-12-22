import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SWITCH_ONLINE_BAN_WARNING } from "../../../shared/switch.js";
import { buildZip } from "../../platform-tools/zip-fixture.js";
import {
  MAX_RELEASE_ASSET_BYTES,
  SwitchReleaseError,
  checkSwitchUpdates,
  downloadSwitchAsset,
  parseHbmenuRelease,
  parseSwitchRelease,
  planAtmosphereSdFiles,
  planHekateSdFiles,
  safeSdEntryPath,
  writeSwitchSdFiles,
  type AssetFetcher,
  type JsonFetcher,
} from "./releases.js";

const atmospherePayload = {
  tag_name: "1.8.0",
  published_at: "2026-12-01T00:00:00Z",
  html_url: "https://github.com/Atmosphere-NX/Atmosphere/releases/tag/1.8.0",
  assets: [
    {
      name: "atmosphere-1.8.0-master-abc+hbl-2.4.4+fusee.bin.zip",
      size: 1000,
      browser_download_url:
        "https://github.com/Atmosphere-NX/Atmosphere/releases/download/1.8.0/atmosphere-1.8.0-master-abc%2Bhbl-2.4.4%2Bfusee.bin.zip",
    },
    {
      name: "fusee.bin",
      size: 200,
      browser_download_url: "https://github.com/Atmosphere-NX/Atmosphere/releases/download/1.8.0/fusee.bin",
    },
  ],
};

const hekatePayload = {
  tag_name: "v6.2.2",
  assets: [
    {
      name: "hekate_ctcaer_6.2.2_Nyx_1.6.4.zip",
      size: 2000,
      browser_download_url: "https://github.com/CTCaer/hekate/releases/download/v6.2.2/hekate_ctcaer_6.2.2_Nyx_1.6.4.zip",
    },
    {
      name: "hekate_ctcaer_6.2.2.bin",
      size: 300,
      browser_download_url: "https://github.com/CTCaer/hekate/releases/download/v6.2.2/hekate_ctcaer_6.2.2.bin",
    },
  ],
};

const doubleReleaseFetcher: JsonFetcher = async (url) => {
  if (url.includes("Atmosphere-NX")) return atmospherePayload;
  return hekatePayload;
};

const wrongLengthFetch: AssetFetcher = async () =>
  new Response(Buffer.alloc(999), { status: 200, headers: { "content-length": "999" } });

const shortBodyFetch: AssetFetcher = async () =>
  new Response(Buffer.alloc(999), { status: 200, headers: { "content-length": "1000" } });

describe("Switch release parsing", () => {
  it("parses Atmosphere and Hekate releases with file names and sizes", () => {
    const atmosphere = parseSwitchRelease("atmosphere", atmospherePayload);
    expect(atmosphere.version).toBe("1.8.0");
    expect(atmosphere.repository).toBe("Atmosphere-NX/Atmosphere");
    expect(atmosphere.archive.name).toContain("atmosphere-1.8.0");
    expect(atmosphere.archive.size).toBe(1000);
    expect(atmosphere.payload?.name).toBe("fusee.bin");

    const hekate = parseSwitchRelease("hekate", hekatePayload);
    expect(hekate.version).toBe("6.2.2");
    expect(hekate.repository).toBe("CTCaer/hekate");
    expect(hekate.archive.name).toBe("hekate_ctcaer_6.2.2_Nyx_1.6.4.zip");
    expect(hekate.payload?.size).toBe(300);
  });

  it("rejects missing, unsafe, oversized or non-GitHub assets", () => {
    expect(() => parseSwitchRelease("atmosphere", { tag_name: "1.0.0", assets: [] })).toThrow(/did not include/);
    expect(() =>
      parseSwitchRelease("atmosphere", {
        tag_name: "1.0.0",
        assets: [
          {
            name: "../evil.zip",
            size: 10,
            browser_download_url: "https://github.com/a/b/releases/download/v1/evil.zip",
          },
        ],
      }),
    ).toThrow(/unsafe file name/);
    expect(() =>
      parseSwitchRelease("atmosphere", {
        tag_name: "1.0.0",
        assets: [
          {
            name: "atmosphere-1.0.0.zip",
            size: 0,
            browser_download_url: "https://github.com/a/b/releases/download/v1/atmosphere-1.0.0.zip",
          },
        ],
      }),
    ).toThrow(/invalid size/);
    expect(() =>
      parseSwitchRelease("atmosphere", {
        tag_name: "1.0.0",
        assets: [
          {
            name: "atmosphere-1.0.0.zip",
            size: MAX_RELEASE_ASSET_BYTES + 1,
            browser_download_url: "https://github.com/a/b/releases/download/v1/atmosphere-1.0.0.zip",
          },
        ],
      }),
    ).toThrow(/larger than/);
    expect(() =>
      parseSwitchRelease("atmosphere", {
        tag_name: "1.0.0",
        assets: [
          {
            name: "atmosphere-1.0.0.zip",
            size: 10,
            browser_download_url: "http://example.com/atmosphere-1.0.0.zip",
          },
        ],
      }),
    ).toThrow(/GitHub download address/);
  });

  it("checks updates against the installed version", async () => {
    const fetchJson = doubleReleaseFetcher;
    const check = await checkSwitchUpdates({
      fetchJson,
      installed: { atmosphereVersion: "1.7.1" },
      now: () => new Date("2026-12-22T00:00:00Z"),
    });
    expect(check.checkedAt).toBe("2026-12-22T00:00:00.000Z");
    expect(check.atmosphere?.version).toBe("1.8.0");
    expect(check.hekate?.version).toBe("6.2.2");
    expect(check.updates).toEqual({ atmosphere: "available", hekate: "unknown" });
    expect(check.errors).toEqual([]);
    expect(check.warning).toBe(SWITCH_ONLINE_BAN_WARNING);
    expect(check.patchWarning).toContain("sigpatches");

    const current = await checkSwitchUpdates({ fetchJson, installed: { atmosphereVersion: "1.8.0" } });
    expect(current.updates.atmosphere).toBe("current");
    expect(current.patchWarning).toBeUndefined();

    const mismatch = await checkSwitchUpdates({
      fetchJson,
      installed: {
        atmosphereVersion: "1.8.0",
        firmwareVersion: "19.0.0",
        sigpatchAtmosphereVersion: "1.7.1",
        sigpatchFirmwareVersion: "18.0.0",
      },
    });
    expect(mismatch.patchWarning).toContain("sigpatch package targets Atmosphere 1.7.1");
    expect(mismatch.patchWarning).toContain("sigpatch package targets firmware 18.0.0");

    const hbmenu = parseHbmenuRelease({
      tag_name: "v2.4.4",
      assets: [
        {
          name: "hbmenu.nro",
          size: 4,
          browser_download_url: "https://github.com/switchbrew/nx-hbmenu/releases/download/v2.4.4/hbmenu.nro",
        },
      ],
    });
    expect(hbmenu).toMatchObject({ version: "2.4.4", asset: { name: "hbmenu.nro", size: 4 } });

    const failing = await checkSwitchUpdates({
      fetchJson: async (url) => {
        if (url.includes("Atmosphere-NX")) throw new SwitchReleaseError("GitHub timed out.");
        return hekatePayload;
      },
    });
    expect(failing.atmosphere).toBeUndefined();
    expect(failing.hekate?.version).toBe("6.2.2");
    expect(failing.errors).toEqual(["GitHub timed out."]);
  });

  it("downloads an asset only when its size matches", async () => {
    const release = parseSwitchRelease("atmosphere", atmospherePayload);
    const body = Buffer.alloc(1000, 7);
    const fetch: AssetFetcher = async () =>
      new Response(body, { status: 200, headers: { "content-length": "1000" } });
    const downloaded = await downloadSwitchAsset(release.archive, { fetch });
    expect(downloaded.length).toBe(1000);

    await expect(downloadSwitchAsset(release.archive, { fetch: wrongLengthFetch })).rejects.toThrow(/GitHub said 1000/);
    await expect(downloadSwitchAsset(release.archive, { fetch: shortBodyFetch })).rejects.toThrow(/expected 1000/);
  });
});

describe("Switch SD card layout", () => {
  it("extracts Atmosphere and Hekate archives with expected payload paths", () => {
    const archive = buildZip([
      { name: "atmosphere/", data: "" },
      { name: "atmosphere/package3", data: "package3" },
      { name: "switch/hb.nro", data: "nro" },
    ]);
    const atmosphere = planAtmosphereSdFiles(archive, Buffer.from("fusee"));
    expect(atmosphere.map((file) => file.path)).toContain("atmosphere/package3");
    const fusee = atmosphere.find((file) => file.path === "bootloader/payloads/fusee.bin");
    expect(fusee?.data.toString("utf8")).toBe("fusee");

    const hekateArchive = buildZip([{ name: "bootloader/hekate_ipl.ini", data: "cfg" }]);
    const hekate = planHekateSdFiles(hekateArchive, Buffer.from("hekate"));
    expect(hekate.find((file) => file.path === "bootloader/update.bin")?.data.toString("utf8")).toBe("hekate");
    expect(hekate.find((file) => file.path === "bootloader/payloads/hekate.bin")?.data.toString("utf8")).toBe("hekate");
  });

  it("rejects traversal and absolute archive entry names", () => {
    expect(safeSdEntryPath("atmosphere/file.txt", false)).toBe("atmosphere/file.txt");
    expect(() => safeSdEntryPath("../evil.txt", false)).toThrow(/escape/);
    expect(() => safeSdEntryPath("/etc/passwd", false)).toThrow(/absolute/);
    expect(() => safeSdEntryPath("C:\\Windows\\evil", false)).toThrow(/absolute/);
    const badZip = buildZip([{ name: "../evil.txt", data: "bad" }]);
    expect(() => planAtmosphereSdFiles(badZip)).toThrow(/escape/);
  });

  it("writes SD files only inside the chosen folder", () => {
    const root = mkdtempSync(join(tmpdir(), "gh-switch-sd-"));
    try {
      const written = writeSwitchSdFiles(root, [
        { path: "atmosphere/package3", data: Buffer.from("one") },
        { path: "bootloader/payloads/fusee.bin", data: Buffer.from("two") },
      ]);
      expect(written).toEqual(["atmosphere/package3", "bootloader/payloads/fusee.bin"]);
      expect(readFileSync(join(root, "atmosphere", "package3"), "utf8")).toBe("one");
      expect(readFileSync(join(root, "bootloader", "payloads", "fusee.bin"), "utf8")).toBe("two");
      expect(() => writeSwitchSdFiles(root, [{ path: "../outside.txt", data: Buffer.from("x") }])).toThrow(/escape/);
      expect(existsSync(join(root, "..", "outside.txt"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
