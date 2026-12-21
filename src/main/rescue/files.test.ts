import { describe, expect, it } from "vitest";
import { formatBytes, localFolderName, parseAdbPullOutput, parseSdcardFolders } from "./files.js";

describe("parseSdcardFolders", () => {
  it("lists directories ending with a slash, presets first and other folders after", () => {
    const output = [
      "Android/",
      "DCIM/",
      "Documents/",
      "Download/",
      "Movies/",
      "Music/",
      "Pictures/",
      "Ringtones/",
      "some-file.txt",
      "Alarms/",
    ].join("\n");
    expect(parseSdcardFolders(output, true)).toEqual([
      { name: "DCIM", path: "/sdcard/DCIM", label: "Photos and videos (DCIM)" },
      { name: "Pictures", path: "/sdcard/Pictures", label: "Pictures" },
      { name: "Download", path: "/sdcard/Download", label: "Download" },
      { name: "Documents", path: "/sdcard/Documents", label: "Documents" },
      {
        name: "Android/media/com.whatsapp/WhatsApp/Media",
        path: "/sdcard/Android/media/com.whatsapp/WhatsApp/Media",
        label: "WhatsApp media",
      },
      { name: "Alarms", path: "/sdcard/Alarms", label: "Alarms" },
      { name: "Android", path: "/sdcard/Android", label: "Android" },
      { name: "Movies", path: "/sdcard/Movies", label: "Movies" },
      { name: "Music", path: "/sdcard/Music", label: "Music" },
      { name: "Ringtones", path: "/sdcard/Ringtones", label: "Ringtones" },
    ]);
  });

  it("ignores error lines and odd names and omits WhatsApp media when it is absent", () => {
    expect(parseSdcardFolders("ls: /sdcard: Permission denied\n../\nbad\u0000name/\nDCIM/\n", false)).toEqual([
      { name: "DCIM", path: "/sdcard/DCIM", label: "Photos and videos (DCIM)" },
    ]);
  });

  it("falls back to plain directory names when ls has no -p trailing slash", () => {
    expect(parseSdcardFolders("DCIM\nDownload\nnotes.txt\n", false)).toEqual([
      { name: "DCIM", path: "/sdcard/DCIM", label: "Photos and videos (DCIM)" },
      { name: "Download", path: "/sdcard/Download", label: "Download" },
      { name: "notes.txt", path: "/sdcard/notes.txt", label: "notes.txt" },
    ]);
  });
});

describe("parseAdbPullOutput", () => {
  it("reads file counts and bytes from a folder pull summary", () => {
    const output =
      "/sdcard/DCIM/: 3 files pulled, 0 skipped. 5.2 MB/s (123456 bytes in 0.024s)\n";
    expect(parseAdbPullOutput(output)).toEqual({ filesPulled: 3, filesSkipped: 0, bytes: 123456 });
  });

  it("reads singular and older formats", () => {
    expect(parseAdbPullOutput("/sdcard/Download/: 1 file pulled, 2 files skipped.")).toEqual({
      filesPulled: 1,
      filesSkipped: 2,
    });
    expect(parseAdbPullOutput("0 files pulled. 0 files skipped.")).toEqual({
      filesPulled: 0,
      filesSkipped: 0,
    });
  });

  it("returns zeros when adb prints no summary", () => {
    expect(parseAdbPullOutput("")).toEqual({ filesPulled: 0, filesSkipped: 0 });
  });
});

describe("file helpers", () => {
  it("names the local folder from the last path segment", () => {
    expect(localFolderName("DCIM")).toBe("DCIM");
    expect(localFolderName("Android/media/com.whatsapp/WhatsApp/Media")).toBe("Media");
  });

  it("formats sizes for the summary", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(formatBytes(2 * 1024 * 1024 * 1024)).toBe("2.00 GB");
  });
});
