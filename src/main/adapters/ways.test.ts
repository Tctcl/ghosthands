import { describe, expect, it } from "vitest";
import type { GameProfileFiles } from "../games/store.js";
import type { UiNode } from "../ui-tree.js";
import {
  MAX_REPLAY_STEPS,
  WaysRecorder,
  WaysStore,
  doneHolds,
  enterIsRisky,
  fieldOf,
  findWayTarget,
  focusedEditField,
  goalKey,
  tapAtPoint,
  typingPassword,
  type Way,
  type WayField,
} from "./ways.js";

const APP = "com.example.settings";
const DONE = { text: "Dark mode is on" };

interface NodeOptions {
  readonly text?: string;
  readonly description?: string;
  readonly id?: string;
  readonly className?: string;
  readonly clickable?: boolean;
  readonly checked?: boolean;
  readonly password?: boolean;
  readonly focused?: boolean;
  readonly top?: number;
  readonly left?: number;
  readonly right?: number;
  readonly bottom?: number;
  readonly packageName?: string;
}

function node(options: NodeOptions = {}): UiNode {
  const top = options.top ?? 100;
  return {
    text: options.text ?? "",
    description: options.description ?? "",
    resourceId: options.id === undefined ? "" : `${options.packageName ?? APP}:id/${options.id}`,
    className: `android.widget.${options.className ?? "TextView"}`,
    packageName: options.packageName ?? APP,
    clickable: options.clickable ?? false,
    scrollable: false,
    focused: options.focused ?? false,
    checked: options.checked,
    ...(options.password === true ? { password: true } : {}),
    enabled: true,
    visibleToUser: true,
    bounds: {
      left: options.left ?? 0,
      top,
      right: options.right ?? 1000,
      bottom: options.bottom ?? top + 60,
    },
  };
}

function setup() {
  const files = new Map<string, string>();
  const store = new WaysStore({
    list: () => [...files.keys()],
    read: (name) => files.get(name),
    write: (name, content) => void files.set(name, content),
    remove: (name) => void files.delete(name),
  } satisfies GameProfileFiles);
  let time = 0;
  const recorder = new WaysRecorder(store, () => ++time);
  return { files, store, recorder };
}

function storedWay(store: WaysStore, key: string): Way {
  const way = store.get(key);
  if (way === undefined) throw new Error("expected a stored way");
  return way;
}

describe("remembered ways", () => {
  it("keeps the same goal key only for the same goal, package, done_when and value keys", () => {
    const salt = "0".repeat(32);
    const first = goalKey(
      { goal: "Turn on dark mode", package: APP, doneWhen: DONE, values: { search_text: "x", note: "y" } },
      salt,
    );
    const reordered = goalKey(
      {
        goal: " turn on  dark mode ",
        package: APP,
        doneWhen: { text: " dark mode is on " },
        values: { note: "other", search_text: "z" },
      },
      salt,
    );
    expect(first).toBe(reordered);
    expect(goalKey({ goal: "Turn on light mode", package: APP, doneWhen: DONE }, salt)).not.toBe(first);
    expect(goalKey({ goal: "Turn on dark mode", package: "com.other.app", doneWhen: DONE }, salt)).not.toBe(first);
    expect(goalKey({ goal: "Turn on dark mode", package: APP, doneWhen: { ...DONE, checked: true } }, salt)).not.toBe(first);
    expect(
      goalKey({ goal: "Turn on dark mode", package: APP, doneWhen: DONE, values: { note: "y" } }, salt),
    ).not.toBe(first);
  });

  it("checks done_when against the front app and checked rows", () => {
    const screen = [
      node({ text: "Dark theme", top: 400 }),
      node({ className: "Switch", id: "switch_dark", checked: true, clickable: true, top: 420, left: 800, right: 950, bottom: 480 }),
      node({ description: " Notifications ", top: 700 }),
    ];
    expect(doneHolds(screen, APP, { text: "dark theme" })).toBe(true);
    expect(doneHolds(screen, APP, { text: "Dark theme", checked: true })).toBe(true);
    expect(doneHolds(screen, APP, { text: "Dark theme", checked: false })).toBe(false);
    expect(doneHolds(screen, APP, { text: "notifications" })).toBe(true);
    expect(doneHolds(screen, APP, { text: "Bluetooth" })).toBe(false);
    expect(doneHolds(screen, "com.other.app", { text: "Dark theme" })).toBe(false);
  });

  it("records a tap target with its checked state, and treats dialog buttons and risky labels as hands back", () => {
    const salt = "1".repeat(32);
    const row = [
      node({ text: "Dark theme", top: 400, bottom: 480 }),
      node({ className: "Switch", id: "switch_dark", checked: false, clickable: true, top: 420, right: 950, bottom: 480 }),
    ];
    const tap = tapAtPoint(row, { x: 500, y: 440 }, salt);
    expect(tap).toMatchObject({ kind: "step", step: { kind: "tap", checked: false } });
    if (tap.kind !== "step") throw new Error("expected a tap step");
    const found = findWayTarget(row, tap.step.target, salt);
    expect(found.kind).toBe("found");
    if (found.kind !== "found") throw new Error("expected a found target");
    expect(found.point).toEqual({ x: 475, y: 450 });
    expect(findWayTarget([], tap.step.target, salt)).toEqual({ kind: "missing" });
    expect(findWayTarget([...row, row[1] ?? node()], tap.step.target, salt).kind).toBe("ambiguous");

    expect(tapAtPoint([node({ text: "Send", clickable: true })], { x: 500, y: 100 }, salt)).toEqual({ kind: "handsBack" });
    expect(
      tapAtPoint([node({ text: "OK", id: "android:id/button1", clickable: true, packageName: "android" })], { x: 500, y: 100 }, salt),
    ).toEqual({ kind: "handsBack" });
    expect(
      tapAtPoint([node({ text: "Open", id: "open", clickable: true })], { x: 500, y: 100 }, salt),
    ).toMatchObject({ kind: "step" });
  });

  it("taps the switch that was tapped, not its row or the switch of another row", () => {
    const salt = "1".repeat(32);
    const line = (label: string, top: number, own = true): UiNode[] => [
      node({ id: "row", className: "LinearLayout", clickable: true, top, bottom: top + 100 }),
      node({ text: label, top: top + 20, right: 600, bottom: top + 80 }),
      node({ id: "switch_widget", className: "Switch", checked: false, clickable: own, top: top + 20, left: 800, bottom: top + 80 }),
    ];
    const screen = [...line("Wi-Fi", 200), ...line("Bluetooth", 400)];
    const learned = tapAtPoint(screen, { x: 900, y: 450 }, salt);
    if (learned.kind !== "step") throw new Error("expected a tap step");
    expect(findWayTarget(screen, learned.step.target, salt)).toMatchObject({ kind: "found", point: { x: 900, y: 450 } });
    expect(findWayTarget(line("Wi-Fi", 200), learned.step.target, salt).kind).toBe("missing");
    const row = tapAtPoint(screen, { x: 100, y: 450 }, salt);
    if (row.kind !== "step") throw new Error("expected a tap step");
    expect(findWayTarget(screen, row.step.target, salt)).toMatchObject({ kind: "found", point: { x: 500, y: 450 } });
    // A switch that can't be tapped by itself is worked through its row.
    const plain = line("Bluetooth", 400, false);
    const through = tapAtPoint(plain, { x: 900, y: 450 }, salt);
    if (through.kind !== "step") throw new Error("expected a tap step");
    expect(findWayTarget(plain, through.step.target, salt)).toMatchObject({ kind: "found", point: { x: 500, y: 450 } });
    expect(tapAtPoint(line("Reset network", 200), { x: 900, y: 250 }, salt)).toEqual({ kind: "handsBack" });
  });

  it("treats Enter in a field and password typing as unsafe", () => {
    const field = node({ className: "EditText", id: "message", focused: true });
    expect(enterIsRisky([field])).toBe(true);
    expect(enterIsRisky([node({ text: "Open", clickable: true, focused: true })])).toBe(false);
    expect(typingPassword([node({ className: "EditText", id: "password_field", focused: true, password: true })])).toBe(true);
    expect(typingPassword([node({ className: "EditText", id: "note", focused: true })])).toBe(false);
    expect(focusedEditField([node({ className: "EditText", id: "note" })])).toBeUndefined();
    expect(focusedEditField([node({ className: "EditText", id: "note", focused: true })])?.field).toEqual({
      id: `${APP}:id/note`,
      kind: "android.widget.EditText",
    });
  });

  it("records tap, type, back and enter, saves only fingerprints, and replays with value keys", () => {
    const all = setup();
    const key = goalKey(
      { goal: "write a private note", package: APP, doneWhen: { text: "Note ready" }, values: { note: "top secret text" } },
      all.store.salt,
    );
    all.recorder.begin("agent-1", "S1", { goalKey: key, packageName: APP, values: { note: "top secret text" } });
    const screen = [
      node({ text: "Open note", id: "open", clickable: true }),
      node({ className: "Switch", id: "switch_dark", checked: false, clickable: true, top: 300 }),
    ];
    const fieldNode = node({ className: "EditText", id: "note_field", focused: true, top: 500 });
    const field: WayField = fieldOf(fieldNode);
    all.recorder.recordTap("agent-1", "S1", screen, { x: 500, y: 130 });
    all.recorder.recordType("agent-1", "S1", "top secret text", { password: false, field });
    all.recorder.recordBack("agent-1", "S1");
    all.recorder.recordEnter("agent-1", "S1", false);
    const finished = all.recorder.finish("agent-1", "S1", key);
    expect(finished).toEqual({ learned: true, steps: 4 });
    const way = storedWay(all.store, key);
    expect(way.steps.map((step) => step.kind)).toEqual(["tap", "type", "back", "enter"]);
    expect(way.steps[1]).toEqual({
      kind: "type",
      value: "note",
      field: { id: `${APP}:id/note_field`, kind: "android.widget.EditText" },
    });
    const saved = [...all.files.values()].join("");
    expect(saved).not.toContain("write a private note");
    expect(saved).not.toContain("Note ready");
    expect(saved).not.toContain("Open note");
    expect(saved).not.toContain("top secret text");
    expect(saved).toContain(key);
  });

  it("does not save unknown typed text, missing focus, password typing or a way after the user acted", () => {
    const field: WayField = { id: `${APP}:id/note_field`, kind: "android.widget.EditText" };
    const unknown = setup();
    const key = goalKey({ goal: "g", package: APP, doneWhen: DONE, values: { note: "allowed" } }, unknown.store.salt);
    unknown.recorder.begin("a", "S1", { goalKey: key, packageName: APP, values: { note: "allowed" } });
    unknown.recorder.recordType("a", "S1", "something else", { password: false, field });
    const failed = unknown.recorder.finish("a", "S1", key);
    expect(failed.learned).toBe(false);
    expect(failed.reason).toMatch(/isn't one of the values/);
    expect(unknown.store.list()).toEqual([]);

    const unfocused = setup();
    const unfocusedKey = goalKey({ goal: "g", package: APP, doneWhen: DONE, values: { note: "allowed" } }, unfocused.store.salt);
    unfocused.recorder.begin("a", "S1", { goalKey: unfocusedKey, packageName: APP, values: { note: "allowed" } });
    unfocused.recorder.recordType("a", "S1", "allowed", { password: false, field: undefined });
    expect(unfocused.recorder.finish("a", "S1", unfocusedKey).reason).toMatch(/No focused text field/);
    expect(unfocused.store.list()).toEqual([]);

    const password = setup();
    const passKey = goalKey({ goal: "sign in", package: APP, doneWhen: DONE }, password.store.salt);
    password.recorder.begin("a", "S1", { goalKey: passKey, packageName: APP, values: {} });
    password.recorder.recordTap("a", "S1", [node({ text: "Open", id: "open", clickable: true })], { x: 500, y: 130 });
    password.recorder.recordType("a", "S1", "secret", { password: true, field });
    expect(password.recorder.finish("a", "S1", passKey)).toMatchObject({ learned: true, steps: 1 });
    expect(storedWay(password.store, passKey)).toMatchObject({ handsBack: true });
    expect(storedWay(password.store, passKey).steps).toHaveLength(1);

    const multiline = setup();
    const multilineKey = goalKey({ goal: "g", package: APP, doneWhen: DONE, values: { note: "a\nb" } }, multiline.store.salt);
    multiline.recorder.begin("a", "S1", { goalKey: multilineKey, packageName: APP, values: { note: "a\nb" } });
    multiline.recorder.recordType("a", "S1", "a\nb", { password: false, field });
    expect(multiline.recorder.finish("a", "S1", multilineKey)).toMatchObject({ learned: true, steps: 0 });
    expect(storedWay(multiline.store, multilineKey)).toMatchObject({ handsBack: true, steps: [] });

    const acted = setup();
    const actedKey = goalKey({ goal: "g", package: APP, doneWhen: DONE }, acted.store.salt);
    acted.recorder.begin("a", "S1", { goalKey: actedKey, packageName: APP, values: {} });
    acted.recorder.userActed("S1");
    const unsaved = acted.recorder.finish("a", "S1", actedKey);
    expect(unsaved.learned).toBe(false);
    expect(unsaved.reason).toMatch(/user used the device/);
    expect(acted.store.list()).toEqual([]);
  });

  it("stops before a Send or dialog step and keeps handsBack", () => {
    const all = setup();
    const key = goalKey({ goal: "post a message", package: APP, doneWhen: DONE }, all.store.salt);
    all.recorder.begin("a", "S1", { goalKey: key, packageName: APP, values: {} });
    all.recorder.recordTap("a", "S1", [node({ text: "Open chat", id: "open", clickable: true })], { x: 500, y: 130 });
    all.recorder.recordTap("a", "S1", [node({ text: "Send", id: "send", clickable: true })], { x: 500, y: 130 });
    all.recorder.recordBack("a", "S1");
    expect(all.recorder.finish("a", "S1", key)).toEqual({ learned: true, steps: 1 });
    const way = storedWay(all.store, key);
    expect(way.handsBack).toBe(true);
    expect(way.steps).toHaveLength(1);
  });

  it("does not record more than MAX_REPLAY_STEPS", () => {
    const all = setup();
    const key = goalKey({ goal: "g", package: APP, doneWhen: DONE }, all.store.salt);
    all.recorder.begin("a", "S1", { goalKey: key, packageName: APP, values: {} });
    for (let index = 0; index < MAX_REPLAY_STEPS; index++) all.recorder.recordBack("a", "S1");
    all.recorder.recordBack("a", "S1");
    const finished = all.recorder.finish("a", "S1", key);
    expect(finished.learned).toBe(false);
    expect(finished.reason).toMatch(/more than 12 steps/);
    expect(all.store.list()).toEqual([]);
  });

  it("seeds a recording, switches app on launch, and deletes ways with their app", () => {
    const all = setup();
    const key = goalKey({ goal: "g", package: APP, doneWhen: DONE }, all.store.salt);
    all.recorder.begin("a", "S1", { goalKey: key, packageName: APP, values: {}, steps: [{ kind: "back" }] });
    all.recorder.recordTap("a", "S1", [node({ text: "Open", id: "open", clickable: true })], { x: 500, y: 130 });
    expect(all.recorder.finish("a", "S1", key)).toEqual({ learned: true, steps: 2 });
    expect(storedWay(all.store, key).steps.map((step) => step.kind)).toEqual(["back", "tap"]);

    const launchedKey = goalKey({ goal: "other", package: APP, doneWhen: DONE }, all.store.salt);
    all.recorder.begin("a", "S1", { goalKey: launchedKey, packageName: "com.android.launcher", values: {} });
    all.recorder.recordBack("a", "S1");
    all.recorder.launchedApp("a", "S1", APP);
    all.recorder.recordTap("a", "S1", [node({ text: "Open", id: "open", clickable: true })], { x: 500, y: 130 });
    expect(all.recorder.finish("a", "S1", launchedKey)).toEqual({ learned: true, steps: 1 });
    expect(storedWay(all.store, launchedKey).package).toBe(APP);

    expect(all.store.deletePackage(APP)).toBe(true);
    expect(all.store.list()).toEqual([]);
  });

  it("stores one file per store with limits, survives reloads, and ignores broken files", () => {
    const all = setup();
    const key = goalKey({ goal: "g", package: APP, doneWhen: DONE }, all.store.salt);
    all.recorder.begin("a", "S1", { goalKey: key, packageName: APP, values: {} });
    all.recorder.recordTap("a", "S1", [node({ text: "Open", id: "open", clickable: true })], { x: 500, y: 130 });
    all.recorder.finish("a", "S1", key);
    const again = new WaysStore({
      list: () => [...all.files.keys()],
      read: (name) => all.files.get(name),
      write: (name, content) => void all.files.set(name, content),
      remove: (name) => void all.files.delete(name),
    });
    expect(again.salt).toBe(all.store.salt);
    expect(again.get(key)?.package).toBe(APP);
    all.files.set("ways.json", "{broken");
    expect(new WaysStore({
      list: () => [...all.files.keys()],
      read: (name) => all.files.get(name),
      write: (name, content) => void all.files.set(name, content),
      remove: (name) => void all.files.delete(name),
    }).list()).toEqual([]);
  });
});
