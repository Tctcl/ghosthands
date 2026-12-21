import { describe, expect, it } from "vitest";
import { deviceSizeOf, extractDumpXml, formatUiTree, formatUiTreeListing, isInteresting, parseUiDump } from "./ui-tree.js";

const dump = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,0][1080,2400]">
<node index="0" text="Sign in" resource-id="com.example:id/login" class="android.widget.Button" package="com.example" content-desc="" checkable="false" checked="false" clickable="true" enabled="true" focusable="true" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[100,1100][980,1300]" />
<node index="1" text="" resource-id="" class="android.widget.ImageButton" package="com.example" content-desc="Settings &amp; privacy" checkable="false" checked="false" clickable="true" enabled="true" focusable="true" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[960,80][1060,180]" />
<node index="2" text="Remember me" resource-id="" class="android.widget.CheckBox" package="com.example" content-desc="" checkable="true" checked="true" clickable="true" enabled="false" focusable="true" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[100,1400][600,1480]" />
<node index="3" text="" resource-id="" class="android.view.View" package="com.example" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,0][0,0]" />
</node></hierarchy>`;

describe("parseUiDump", () => {
  it("reads nodes, attributes, entities and bounds", () => {
    const nodes = parseUiDump(dump);
    expect(nodes).toHaveLength(5);
    expect(nodes[1]).toMatchObject({ text: "Sign in", resourceId: "com.example:id/login", clickable: true });
    expect(nodes[2]?.description).toBe("Settings & privacy");
    expect(nodes[3]).toMatchObject({ checked: true, enabled: false });
    expect(deviceSizeOf(nodes)).toEqual({ width: 1080, height: 2400 });
  });
});

describe("formatUiTree", () => {
  it("lists interesting elements with their centre in screenshot coordinates", () => {
    const nodes = parseUiDump(dump);
    const text = formatUiTree(nodes, { width: 1080, height: 2400 }, { width: 540, height: 1200 });
    expect(text.split("\n")).toEqual([
      '1. Button "Sign in" id=login at (270, 600) [clickable]',
      '2. ImageButton desc="Settings & privacy" at (505, 65) [clickable]',
      '3. CheckBox "Remember me" at (175, 720) [clickable, checked, disabled]',
    ]);
  });

  it("returns the centre point for each numbered element", () => {
    const nodes = parseUiDump(dump);
    const listing = formatUiTreeListing(nodes, { width: 1080, height: 2400 }, { width: 540, height: 1200 });
    expect(listing.centres).toEqual([
      { x: 270, y: 600 },
      { x: 505, y: 65 },
      { x: 175, y: 720 },
    ]);
    expect(listing.text).toBe(formatUiTree(nodes, { width: 1080, height: 2400 }, { width: 540, height: 1200 }));
  });

  it("keeps centres in line with the numbering when the list is cut", () => {
    const nodes = parseUiDump(dump);
    const listing = formatUiTreeListing(nodes, { width: 1080, height: 2400 }, { width: 540, height: 1200 }, 2);
    expect(listing.centres).toHaveLength(2);
    expect(listing.text.split("\n")).toEqual([
      '1. Button "Sign in" id=login at (270, 600) [clickable]',
      '2. ImageButton desc="Settings & privacy" at (505, 65) [clickable]',
      "(cut at 2 elements)",
    ]);
  });

  it("says so when nothing useful is on screen", () => {
    expect(formatUiTree([], { width: 1, height: 1 }, { width: 1, height: 1 })).toMatch(/No elements found/);
  });

  it("drops nodes the user cannot see, such as hidden or off-screen ones", () => {
    const nodes = parseUiDump(`<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="Visible" resource-id="" class="android.widget.TextView" package="com.example" content-desc="" visible-to-user="true" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[100,100][400,200]" />
<node index="1" text="Hidden" resource-id="" class="android.widget.TextView" package="com.example" content-desc="" visible-to-user="false" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,300][400,400]" />
<node index="2" text="Off right" resource-id="" class="android.widget.TextView" package="com.example" content-desc="" visible-to-user="true" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[1080,300][1200,400]" />
<node index="3" text="Off left" resource-id="" class="android.widget.TextView" package="com.example" content-desc="" visible-to-user="true" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[-200,300][0,400]" />
<node index="4" text="Off bottom" resource-id="" class="android.widget.TextView" package="com.example" content-desc="" visible-to-user="true" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,2400][400,2500]" />
</hierarchy>`);
    const hidden = nodes.find((node) => node.text === "Hidden");
    const offRight = nodes.find((node) => node.text === "Off right");
    const offLeft = nodes.find((node) => node.text === "Off left");
    const offBottom = nodes.find((node) => node.text === "Off bottom");
    expect(hidden !== undefined && isInteresting(hidden, { width: 1080, height: 2400 })).toBe(false);
    expect(offRight !== undefined && isInteresting(offRight, { width: 1080, height: 2400 })).toBe(false);
    expect(offLeft !== undefined && isInteresting(offLeft, { width: 1080, height: 2400 })).toBe(false);
    expect(offBottom !== undefined && isInteresting(offBottom, { width: 1080, height: 2400 })).toBe(false);
    const text = formatUiTree(nodes, { width: 1080, height: 2400 }, { width: 540, height: 1200 });
    expect(text.split("\n")).toEqual(['1. TextView "Visible" at (125, 75)']);
  });
});

describe("extractDumpXml", () => {
  it("strips the status line uiautomator prints", () => {
    expect(extractDumpXml(`${dump}UI hierchary dumped to: /dev/tty\n`)).toBe(dump);
    expect(extractDumpXml("ERROR: could not get idle state.")).toBeUndefined();
  });
});
