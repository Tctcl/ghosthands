import { describe, expect, it } from "vitest";
import {
  deviceJoin,
  deviceParent,
  fileBaseName,
  fileExtension,
  fileTypeLabel,
  imageMimeType,
  isSafeAndroidPath,
  previewFileKind,
} from "./files.js";

describe("isSafeAndroidPath", () => {
  it("accepts well-formed /sdcard paths", () => {
    expect(isSafeAndroidPath("/sdcard")).toBe(true);
    expect(isSafeAndroidPath("/sdcard/DCIM/Camera")).toBe(true);
  });

  it("rejects paths outside /sdcard, with .. segments or control characters", () => {
    expect(isSafeAndroidPath("/data/local")).toBe(false);
    expect(isSafeAndroidPath("/sdcard/../data")).toBe(false);
    expect(isSafeAndroidPath("/sdcard/a\nb")).toBe(false);
    expect(isSafeAndroidPath("/sdcard/a\\b")).toBe(false);
    expect(isSafeAndroidPath("/sdcard/")).toBe(false);
    expect(isSafeAndroidPath("")).toBe(false);
  });
});

describe("deviceParent", () => {
  it("walks up one level and never above the root", () => {
    expect(deviceParent("/sdcard/DCIM/Camera")).toBe("/sdcard/DCIM");
    expect(deviceParent("/sdcard/DCIM")).toBe("/sdcard");
    expect(deviceParent("/sdcard")).toBe("/sdcard");
    expect(deviceParent("/data/local")).toBe("/sdcard");
  });
});

describe("deviceJoin and fileBaseName", () => {
  it("joins names and reads the base name", () => {
    expect(deviceJoin("/sdcard", "DCIM")).toBe("/sdcard/DCIM");
    expect(deviceJoin("/sdcard/", "DCIM")).toBe("/sdcard/DCIM");
    expect(fileBaseName("/sdcard/DCIM/a.jpg")).toBe("a.jpg");
    expect(fileBaseName("C:\\Users\\me\\a.txt")).toBe("a.txt");
  });
});

describe("fileExtension", () => {
  it("reads the lower-case extension, or undefined", () => {
    expect(fileExtension("photo.JPG")).toBe("jpg");
    expect(fileExtension("/sdcard/a/b.tar.gz")).toBe("gz");
    expect(fileExtension("README")).toBeUndefined();
    expect(fileExtension(".gitignore")).toBeUndefined();
  });
});

describe("fileTypeLabel", () => {
  it("labels folders, extensions and extensionless files", () => {
    expect(fileTypeLabel({ kind: "directory", name: "DCIM" })).toBe("Folder");
    expect(fileTypeLabel({ kind: "file", name: "note.txt" })).toBe("TXT");
    expect(fileTypeLabel({ kind: "file", name: "photo.JPG" })).toBe("JPG");
    expect(fileTypeLabel({ kind: "file", name: "LICENSE" })).toBe("File");
  });
});

describe("previewFileKind and imageMimeType", () => {
  it("classifies images, text and everything else", () => {
    expect(previewFileKind("a.png")).toBe("image");
    expect(previewFileKind("a.JPEG")).toBe("image");
    expect(previewFileKind("notes.md")).toBe("text");
    expect(previewFileKind("app.svg")).toBe("text");
    expect(previewFileKind("clip.mp4")).toBe("other");
    expect(previewFileKind("LICENSE")).toBe("other");
  });

  it("maps image names to a MIME type", () => {
    expect(imageMimeType("a.png")).toBe("image/png");
    expect(imageMimeType("a.webp")).toBe("image/webp");
    expect(imageMimeType("a.jpg")).toBe("image/jpeg");
    expect(imageMimeType("a.unknown")).toBe("image/jpeg");
  });
});
