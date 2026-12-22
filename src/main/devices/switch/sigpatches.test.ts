import { describe, expect, it } from "vitest";
import { buildZip } from "../../platform-tools/zip-fixture.js";
import {
  checkSigpatchTargets,
  parseSigpatchMetadata,
  planSigpatchSdFiles,
} from "./sigpatches.js";
import { readZip } from "../../platform-tools/unzip.js";

const ARCHIVE = buildZip([
  { name: "manifest.json", data: JSON.stringify({ atmosphere: "1.8.0", firmware: "19.0.0" }) },
  { name: "atmosphere/exefs_patches/ACID/1.8.0.nip", data: "patch" },
  { name: "atmosphere/kip_patches/loader.nip", data: "kip" },
  { name: "bootloader/hekate_ipl.ini", data: "ignored" },
  { name: "README.txt", data: "Target Atmosphere: 1.8.0\nFirmware: 19.0.0\n" },
]);

describe("Switch sigpatch packages", () => {
  it("extracts only atmosphere/ paths and reads declared targets", () => {
    const plan = planSigpatchSdFiles(ARCHIVE);
    expect(plan.files.map((file) => file.path)).toEqual([
      "atmosphere/exefs_patches/ACID/1.8.0.nip",
      "atmosphere/kip_patches/loader.nip",
    ]);
    expect(plan.skipped).toBe(3);
    expect(plan.metadata).toEqual({ atmosphereVersion: "1.8.0", firmwareVersion: "19.0.0" });
  });

  it("reads metadata from a readme text file when there is no JSON manifest", () => {
    const archive = buildZip([
      { name: "atmosphere/exefs_patches/a.nip", data: "patch" },
      { name: "README.txt", data: "Targets Atmosphere 1.7.1 and firmware 18.1.0.\n" },
    ]);
    const entries = readZip(archive);
    expect(parseSigpatchMetadata(entries)).toEqual({ atmosphereVersion: "1.7.1", firmwareVersion: "18.1.0" });
  });

  it("rejects a zip with no atmosphere/ files", () => {
    const archive = buildZip([{ name: "bootloader/update.bin", data: "x" }]);
    expect(() => planSigpatchSdFiles(archive)).toThrow(/no atmosphere\/ files/);
  });

  it("checks declared targets against the installed versions", () => {
    const metadata = { atmosphereVersion: "1.8.0", firmwareVersion: "19.0.0" };
    expect(checkSigpatchTargets(metadata, { atmosphereVersion: "1.8.0", firmwareVersion: "19.0.0" })).toBeUndefined();
    expect(checkSigpatchTargets(metadata, { atmosphereVersion: "1.7.1", firmwareVersion: "19.0.0" })).toContain(
      "targets Atmosphere 1.8.0",
    );
    expect(checkSigpatchTargets(metadata, { firmwareVersion: "19.0.0" })).toContain("could not read the installed Atmosphere");
    expect(checkSigpatchTargets({ firmwareVersion: "19.0.0" }, {})).toContain("could not read the installed firmware");
    expect(checkSigpatchTargets({ atmosphereVersion: "1.8.0" }, { atmosphereVersion: "1.8.0", firmwareVersion: "18.0.0" })).toBeUndefined();
  });
});
