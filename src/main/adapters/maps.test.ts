import { describe, expect, it } from "vitest";
import type { GameProfileFiles } from "../games/store.js";
import type { UiNode } from "../ui-tree.js";
import { MapRecorder, MapStore, findTarget, placesFor, recognise, printOf, route, targetAtPoint } from "./maps.js";

const APP = "com.example.settings";

function node(text: string, id: string, className: string, top: number, clickable = false, packageName = APP): UiNode {
  return {
    text,
    description: "",
    resourceId: id === "" ? "" : `${packageName}:id/${id}`,
    className: `android.widget.${className}`,
    packageName,
    clickable,
    scrollable: false,
    focused: false,
    checked: undefined,
    enabled: true,
    visibleToUser: true,
    bounds: { left: 0, top, right: 1000, bottom: top + 100 },
  };
}

/** A page with a heading and rows, each a clickable layout with a title in it. */
function page(heading: string, rows: readonly string[]): UiNode[] {
  return [
    node(heading, "toolbar_title", "TextView", 50),
    ...rows.flatMap((row, index) => [node("", "row", "LinearLayout", 1000 + index * 100, true), node(row, "title", "TextView", 1000 + index * 100)]),
    node("", "list", "RecyclerView", 3000),
  ];
}
const rowAt = (index: number) => ({ x: 500, y: 1050 + index * 100 });

const HOME = page("Settings", ["Network", "Display", "Delete all"]);
const NETWORK = page("Network", ["Internet", "Hotspot"]);
const INTERNET = [...page("Internet", ["Home Wi-Fi of Anna"]), node("", "wifi_switch", "Switch", 600, true)];

function setup() {
  const files = new Map<string, string>();
  const store = new MapStore({
    list: () => [...files.keys()],
    read: (name) => files.get(name),
    write: (name, content) => void files.set(name, content),
    remove: (name) => void files.delete(name),
  } satisfies GameProfileFiles);
  let time = 0;
  return { files, store, recorder: new MapRecorder(store, () => ++time) };
}

function learned() {
  const all = setup();
  all.recorder.before("S", HOME, rowAt(0));
  all.recorder.before("S", NETWORK, rowAt(0));
  all.recorder.saw("S", INTERNET);
  return all;
}

describe("maps that draw themselves", () => {
  it("learns ways while an agent works, and finds the walk again", () => {
    const map = learned().store.get(APP);
    expect(map.screens).toHaveLength(3);
    const home = recognise(map, printOf(HOME, map.salt) ?? { package: "", heading: undefined, titled: false, parts: [] });
    const walk = route(map, home?.id ?? -1, placesFor(map, " internet "));
    expect(walk).toHaveLength(2);
    const first = walk?.[0]?.by;
    expect(first === undefined || first === "back" ? undefined : findTarget(HOME, first, map.salt)).toEqual(rowAt(0));
    expect(placesFor(map, "Bluetooth").size).toBe(0);
  });

  it("stores no text from the screen", () => {
    const text = [...learned().files.values()].join("");
    for (const word of ["Settings", "Network", "Internet", "Anna", "Hotspot"]) expect(text.toLowerCase()).not.toContain(`"${word.toLowerCase()}`);
    expect(text).not.toMatch(/anna|hotspot|wi-fi/i);
  });

  it("never learns buttons that change or send something", () => {
    const { store, recorder } = setup();
    expect(targetAtPoint(HOME, rowAt(2), "0")).toBeUndefined();
    expect(targetAtPoint(INTERNET, { x: 10, y: 650 }, "0")).toBeUndefined();
    const german = page("Chat", ["Löschen", "Jetzt kaufen", "Nachricht senden"]);
    for (const index of [0, 1, 2]) expect(targetAtPoint(german, rowAt(index), "0")).toBeUndefined();
    recorder.before("S", HOME, rowAt(2));
    recorder.saw("S", NETWORK);
    expect(store.get(APP).ways).toEqual([]);
  });

  it("waits until a tap took effect, and forgets it when something else happened", () => {
    const { store, recorder } = setup();
    recorder.before("S", HOME, rowAt(0));
    recorder.saw("S", HOME);
    recorder.saw("S", NETWORK);
    expect(store.get(APP).ways).toHaveLength(1);
    recorder.before("S", NETWORK, rowAt(0));
    recorder.interrupt("S");
    recorder.saw("S", INTERNET);
    expect(store.get(APP).ways).toHaveLength(1);
  });

  it("knows a list without a title is the same screen after scrolling it", () => {
    const { store, recorder } = setup();
    // The topmost text stands in for a title here, and it changes with every scroll.
    const list = (rows: readonly string[]): UiNode[] => page("", rows).filter((item) => item.resourceId !== `${APP}:id/toolbar_title`);
    const top = [node("Account", "title", "TextView", 200), ...list(["Network", "Sound"])];
    const further = [node("Modes", "title", "TextView", 200), ...list(["Sound", "Display"])];
    recorder.saw("S", top);
    recorder.scrolled("S");
    recorder.before("S", further, rowAt(1));
    recorder.saw("S", page("Display", ["Dark theme"]));
    const map = store.get(APP);
    expect(map.screens).toHaveLength(2);
    const start = printOf(top, map.salt);
    const from = start === undefined ? undefined : recognise(map, start)?.id;
    expect(route(map, from ?? -1, placesFor(map, "Display"))).toHaveLength(1);
  });

  it("keeps a page with its own title apart, even right after a scroll", () => {
    const { store, recorder } = setup();
    recorder.saw("S", HOME);
    recorder.scrolled("S");
    recorder.saw("S", NETWORK);
    expect(store.get(APP).screens).toHaveLength(2);
  });

  it("replaces a way that leads somewhere else after an update", () => {
    const { store, recorder } = learned();
    const moved = page("Connections", ["Internet"]);
    recorder.before("S", HOME, rowAt(0));
    recorder.saw("S", moved);
    const map = store.get(APP);
    expect(map.ways).toHaveLength(2);
    expect(placesFor(map, "Connections")).toEqual(new Set([3]));
  });

  it("doesn't guess between two equal entries", () => {
    const { store } = learned();
    const map = store.get(APP);
    const by = map.ways.find((way) => way.from === 0)?.by;
    const twice = page("Settings", ["Network", "Network"]);
    expect(by === undefined || by === "back" ? "missing" : findTarget(twice, by, map.salt)).toBeUndefined();
  });

  it("survives a restart, skips broken files and can be forgotten", () => {
    const { files, store } = learned();
    const again = new MapStore({
      list: () => [...files.keys()],
      read: (name) => files.get(name),
      write: () => undefined,
      remove: (name) => void files.delete(name),
    });
    files.set("com.broken.app.json", "{");
    expect(again.list()).toEqual([{ package: APP, screens: 3, ways: 2 }]);
    expect(store.delete(APP)).toBe(true);
    expect(store.get(APP).screens).toEqual([]);
  });
});
