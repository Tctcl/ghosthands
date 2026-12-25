import { describe, expect, it } from "vitest";
import {
  buildLogcatArgs,
  describeFoundElement,
  describeSelector,
  findElementsInNodes,
  hasSelector,
  nodeMatchesSelector,
  parseInstallOutput,
  parseLogcatLines,
  parsePidofOutput,
  parsePmClearOutput,
  pathBasename,
  validateApkPath,
} from "./qa.js";
import { parseUiDump } from "./ui-tree.js";

const DUMP = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[0,0][1080,2400]">
  <node index="0" text="Sign in" resource-id="com.example:id/login" class="android.widget.Button" package="com.example" content-desc="Login button" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1100][980,1300]" />
  <node index="1" text="" resource-id="com.example:id/logo" class="android.widget.ImageView" package="com.example" content-desc="Logo" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[400,200][680,400]" />
  <node index="2" text="Hidden" resource-id="" class="android.widget.TextView" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" visible-to-user="false" bounds="[10,10][50,50]" />
</node></hierarchy>`;

const device = { width: 1080, height: 2400 };
const shot = { width: 576, height: 1280 };

describe("element selectors", () => {
  const nodes = parseUiDump(DUMP);

  it("matches text, resource id, content description and class", () => {
    const button = nodes.find((node) => node.text === "Sign in");
    if (button === undefined) throw new Error("missing fixture node");
    expect(nodeMatchesSelector(button, { text: "Sign in" })).toBe(true);
    expect(nodeMatchesSelector(button, { text: "Sign out" })).toBe(false);
    expect(nodeMatchesSelector(button, { text: "Login button" })).toBe(false);
    expect(nodeMatchesSelector({ ...button, text: "", description: "7" }, { text: "7" })).toBe(true);
    expect(nodeMatchesSelector(button, { resourceId: "com.example:id/login" })).toBe(true);
    expect(nodeMatchesSelector(button, { resourceId: "login" })).toBe(true);
    expect(nodeMatchesSelector(button, { resourceId: "other" })).toBe(false);
    expect(nodeMatchesSelector(button, { description: "Login button" })).toBe(true);
    expect(nodeMatchesSelector(button, { className: "android.widget.Button" })).toBe(true);
    expect(nodeMatchesSelector(button, { className: "Button" })).toBe(true);
    expect(nodeMatchesSelector(button, { text: "Sign in", className: "android.widget.ImageView" })).toBe(false);
    expect(hasSelector({})).toBe(false);
    expect(hasSelector({ text: "" })).toBe(false);
    expect(hasSelector({ text: "Sign in" })).toBe(true);
    expect(describeSelector({ text: "Sign in", resourceId: "login" })).toBe(
      'text "Sign in", resource id "login"',
    );
  });

  it("finds visible matches with bounds in screenshot pixels and skips hidden nodes", () => {
    const found = findElementsInNodes(nodes, { className: "TextView" }, device, shot);
    expect(found).toEqual([]);
    const button = findElementsInNodes(nodes, { text: "Sign in" }, device, shot);
    expect(button).toHaveLength(1);
    expect(button[0]).toMatchObject({
      text: "Sign in",
      id: "com.example:id/login",
      class: "android.widget.Button",
      bounds: { left: 53, top: 587, right: 523, bottom: 693 },
      center: { x: 288, y: 640 },
      flags: ["clickable"],
    });
    expect(describeFoundElement(button[0] ?? { text: "", desc: "", id: "", class: "", bounds: { left: 0, top: 0, right: 0, bottom: 0 }, center: { x: 0, y: 0 }, flags: [] })).toContain(
      "bounds (53, 587)-(523, 693)",
    );
    const image = findElementsInNodes(nodes, { className: "ImageView" }, device, shot);
    expect(image).toHaveLength(1);
    expect(image[0]?.desc).toBe("Logo");
  });
});

describe("APK path validation", () => {
  it("accepts absolute Windows and POSIX .apk paths", () => {
    expect(validateApkPath("C:\\Users\\you\\Downloads\\app.apk")).toEqual({
      ok: true,
      path: "C:\\Users\\you\\Downloads\\app.apk",
    });
    expect(validateApkPath("/home/you/app.APK")).toEqual({ ok: true, path: "/home/you/app.APK" });
    expect(validateApkPath("\\\\server\\share\\app.apk").ok).toBe(true);
    expect(pathBasename("C:\\Users\\you\\Downloads\\app.apk")).toBe("app.apk");
    expect(pathBasename("/home/you/app.apk")).toBe("app.apk");
  });

  it("rejects empty, relative, non-apk and control-character paths", () => {
    expect(validateApkPath("")).toMatchObject({ ok: false });
    expect(validateApkPath("downloads/app.apk")).toMatchObject({ ok: false });
    expect(validateApkPath("C:\\Users\\you\\app.zip")).toMatchObject({ ok: false, error: expect.stringContaining(".apk") });
    expect(validateApkPath("C:\\Users\\you\\app.apk\0").ok).toBe(false);
    expect(validateApkPath("x".repeat(4100)).ok).toBe(false);
  });
});

describe("adb output parsers", () => {
  it("reads install results", () => {
    expect(parseInstallOutput("Performing Streamed Install\nSuccess\n")).toEqual({ ok: true });
    expect(parseInstallOutput("Failure [INSTALL_FAILED_VERSION_DOWNGRADE]")).toEqual({
      ok: false,
      reason: "failed version downgrade",
    });
    expect(parseInstallOutput("")).toMatchObject({ ok: false });
  });

  it("reads pm clear results and pidof output", () => {
    expect(parsePmClearOutput("Success\n")).toEqual({ ok: true });
    expect(parsePmClearOutput("Failed\n")).toMatchObject({ ok: false });
    expect(parsePmClearOutput("")).toMatchObject({ ok: false });
    expect(parsePidofOutput("123 456\n")).toEqual(["123", "456"]);
    expect(parsePidofOutput("not a pid\n")).toEqual([]);
  });

  it("builds bounded logcat commands and parses lines", () => {
    expect(buildLogcatArgs("SERIAL1", { lines: 50 })).toEqual({
      ok: true,
      args: ["-s", "SERIAL1", "shell", "logcat", "-d", "-t", "50"],
    });
    expect(buildLogcatArgs("SERIAL1", { lines: 50, tag: "My.Tag", pids: ["12", "34"] })).toEqual({
      ok: true,
      args: ["-s", "SERIAL1", "shell", "logcat", "-d", "-t", "50", "-s", "My.Tag:V", "--pid=12,34"],
    });
    expect(buildLogcatArgs("SERIAL1", { lines: 0 }).ok).toBe(false);
    expect(buildLogcatArgs("SERIAL1", { lines: 5001 }).ok).toBe(false);
    expect(buildLogcatArgs("SERIAL1", { lines: 10, tag: "bad tag" }).ok).toBe(false);
    expect(parseLogcatLines("one\r\ntwo\n\n")).toEqual(["one", "two", ""]);
    expect(parseLogcatLines("one\ntwo\nthree\n", 2)).toEqual(["two", "three"]);
    expect(parseLogcatLines("")).toEqual([]);
  });
});
