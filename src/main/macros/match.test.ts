import { describe, expect, it } from "vitest";
import { parseUiDump } from "../ui-tree.js";
import { findTarget, targetAt, targetCenter, targetFromNode, targetMatches } from "./match.js";

const DUMP = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[0,0][1080,2400]">
<node index="0" text="Sign in" resource-id="com.example:id/login" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1100][980,1300]" />
<node index="1" text="" resource-id="" class="android.widget.ImageButton" package="com.example" content-desc="Settings" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[960,80][1060,180]" />
<node index="2" text="Hidden" resource-id="com.example:id/hidden" class="android.widget.Button" package="com.example" content-desc="" visible-to-user="false" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,100][900,200]" />
<node index="3" text="Off screen" resource-id="com.example:id/off" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,2400][900,2500]" />
<node index="4" text="" resource-id="" class="android.widget.FrameLayout" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[0,0][500,500]" />
</node></hierarchy>`;

const DEVICE = { width: 1080, height: 2400 };

describe("target matching", () => {
  const nodes = parseUiDump(DUMP);

  it("matches every field present on a target", () => {
    const node = nodes[1];
    expect(node).toBeDefined();
    if (node === undefined) return;
    expect(targetMatches({ text: "Sign in" }, node)).toBe(true);
    expect(targetMatches({ text: "Sign in", className: "android.widget.Button" }, node)).toBe(true);
    expect(targetMatches({ resourceId: "com.example:id/login", text: "Sign in" }, node)).toBe(true);
    expect(targetMatches({ text: "Sign in", className: "android.widget.TextView" }, node)).toBe(false);
    expect(targetMatches({ text: "sign in" }, node)).toBe(false);
    expect(targetMatches({ text: "Other" }, node)).toBe(false);
    expect(targetMatches({}, node)).toBe(false);
  });

  it("finds the first visible on-screen match", () => {
    const hidden = findTarget({ resourceId: "com.example:id/hidden" }, nodes, DEVICE);
    expect(hidden).toBeUndefined();
    const off = findTarget({ resourceId: "com.example:id/off" }, nodes, DEVICE);
    expect(off).toBeUndefined();
    const login = findTarget({ resourceId: "com.example:id/login" }, nodes, DEVICE);
    expect(login?.text).toBe("Sign in");
  });

  it("returns the matched element's centre as a screen fraction", () => {
    expect(targetCenter({ text: "Sign in" }, nodes, DEVICE)).toEqual({ x: 0.5, y: 0.5 });
    expect(targetCenter({ desc: "Settings" }, nodes, DEVICE)).toEqual({ x: 1010 / 1080, y: 130 / 2400 });
    expect(targetCenter({ text: "Missing" }, nodes, DEVICE)).toBeUndefined();
  });

  it("builds a selector from the element under a recorded point", () => {
    expect(targetAt(nodes, DEVICE, { x: 0.5, y: 0.5 })).toEqual({ resourceId: "com.example:id/login" });
    expect(targetAt(nodes, DEVICE, { x: 0.94, y: 0.05 })).toEqual({ desc: "Settings" });
    expect(targetAt(nodes, DEVICE, { x: 0.05, y: 0.05 })).toEqual({ className: "android.widget.FrameLayout" });
    expect(targetAt(nodes, DEVICE, { x: 0.99, y: 0.99 })).toEqual({ className: "android.widget.FrameLayout" });
    expect(targetAt([], DEVICE, { x: 0.5, y: 0.5 })).toBeUndefined();
  });

  it("prefers the smallest clickable element containing a point", () => {
    const cardNodes = parseUiDump(`<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="Card" resource-id="com.example:id/card" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[0,0][1000,1000]" />
<node index="1" text="Buy" resource-id="com.example:id/buy" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[400,400][600,600]" />
</hierarchy>`);
    expect(targetAt(cardNodes, DEVICE, { x: 0.46, y: 0.2 })).toEqual({ resourceId: "com.example:id/buy" });
  });

  it("prefers resource id, then description, text and class", () => {
    const parsed = parseUiDump(DUMP);
    const frame = parsed[5];
    const settings = parsed[2];
    expect(frame !== undefined && targetFromNode(frame)).toEqual({ className: "android.widget.FrameLayout" });
    expect(settings !== undefined && targetFromNode(settings)).toEqual({ desc: "Settings" });
  });
});
