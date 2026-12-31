import { describe, expect, it } from "vitest";
import type { MacroRecordingState, MacroStep } from "../../shared/macros.js";
import { MacroTrail, type TrailDevice } from "./trail.js";

const BROWSER: TrailDevice = { kind: "browser", id: "browser-1", scope: "shop.example" };
const PHONE: TrailDevice = { kind: "phone", id: "SERIAL1", scope: "com.example.shop" };
const OPEN_APP = { kind: "launch_app", package: "com.example.shop" };
const DESKTOP: TrailDevice = { kind: "desktop", id: "app-1", scope: "C:\\Apps\\notes.exe" };

describe("MacroTrail", () => {
  it("remembers the last 100 steps per device, oldest first, with choices and scope", () => {
    const trail = new MacroTrail();
    for (let n = 0; n < 105; n += 1) {
      trail.record({ type: "press", device: BROWSER, source: "agent", key: `K${n}` });
    }
    trail.record({ type: "press", device: PHONE, source: "agent", key: "enter" });
    const draft = trail.lastMacroSteps("browser-1");
    expect(draft.steps).toHaveLength(100);
    expect(draft.steps[0]).toEqual({ kind: "press", key: "K5" });
    expect(draft.steps.at(-1)).toEqual({ kind: "press", key: "K104" });
    expect(draft.devices).toEqual([{ id: "browser", kind: "browser", scope: "web:shop.example" }]);
    expect(draft.choices).toEqual([{ slot: "browser", device: "browser-1" }]);
    expect(trail.lastMacroSteps("phone-serial").steps).toEqual([]);
    expect(trail.lastMacroSteps("SERIAL1").steps).toEqual([OPEN_APP, { kind: "press", key: "enter" }]);
  });

  it("remembers what the driver host did and blanks agent text by the field name", () => {
    const trail = new MacroTrail();
    const element = { ref: 2, role: "searchbox", name: "Search your shelf" };
    trail.recordHostAction({ kind: "browser", device: "browser-1", scope: "shop.example", source: "agent", action: { do: "fill", element: 2, text: "blue mugs" }, element });
    trail.recordHostAction({ kind: "browser", device: "browser-1", scope: "shop.example", source: "agent", action: { do: "click", element: 3 }, element: { ref: 3, role: "button", name: "Find" } });
    trail.recordHostAction({ kind: "browser", device: "browser-1", scope: "shop.example", source: "agent", action: { do: "select", element: 4, option: "Medium" }, element: { ref: 4, role: "combobox", name: "Size" } });
    trail.recordHostAction({ kind: "browser", device: "browser-1", scope: "shop.example", source: "agent", action: { do: "press", key: "Enter" }, element: undefined });
    trail.recordHostAction({ kind: "browser", device: "browser-1", scope: "shop.example", source: "agent", action: { do: "scroll", by: { x: 0, y: 600 } }, element: undefined });
    trail.recordHostAction({ kind: "browser", device: "browser-1", scope: "shop.example", source: "agent", action: { do: "goto", address: "https://shop.example/search?q=secret#top" }, element: undefined });
    expect(trail.lastMacroSteps("browser-1").steps).toEqual([
      { kind: "fill", target: { role: "searchbox", name: "Search your shelf" }, text: "{{search_your_shelf}}" },
      { kind: "tap", target: { role: "button", name: "Find" } },
      { kind: "select", target: { role: "combobox", name: "Size" }, option: "Medium" },
      { kind: "press", key: "Enter" },
      { kind: "scroll", direction: "down", amount: 1 },
      { kind: "open", what: "https://shop.example/search" },
    ]);
  });

  it("never keeps secret text and names each secret blank password, password2", () => {
    const trail = new MacroTrail();
    const secret = { ref: 1, role: "textbox", name: "Password", secret: true as const };
    trail.recordHostAction({ kind: "browser", device: "browser-1", source: "agent", action: { do: "fill", element: 1, text: "hunter2" }, element: secret });
    trail.recordHostAction({ kind: "browser", device: "browser-1", source: "agent", action: { do: "fill", element: 2, text: "second" }, element: { ...secret, ref: 2, name: "PIN" } });
    const draft = trail.lastMacroSteps("browser-1");
    expect(draft.steps.map((step) => (step.kind === "fill" ? step.text : ""))).toEqual(["{{password}}", "{{password2}}"]);
    expect(JSON.stringify(draft)).not.toContain("hunter2");
    expect(JSON.stringify(draft)).not.toContain("second");
    expect(draft.notes).toContain("Your password was left out. It is a blank now.");
    trail.startRecording();
    trail.recordHostAction({ kind: "browser", device: "browser-1", source: "user", action: { do: "fill", element: 3, text: "recorded-secret" }, element: { ...secret, ref: 3 } });
    const stopped = trail.stopRecording();
    const step = stopped.draft?.steps[0];
    expect(step?.kind === "fill" ? step.text : "").toBe("{{password}}");
    expect(JSON.stringify(stopped)).not.toContain("recorded-secret");
  });

  it("keeps user text only while recording, and joins keystrokes into one fill or type step", () => {
    const trail = new MacroTrail();
    const field = { role: "textbox", name: "Search" };
    trail.pushUserText({ device: BROWSER, text: "a", known: true, target: field, field: "Search" });
    trail.pushUserText({ device: BROWSER, text: "b", known: true, target: field, field: "Search" });
    expect(trail.lastMacroSteps("browser-1").steps).toEqual([{ kind: "fill", target: field, text: "{{search}}" }]);

    const states: MacroRecordingState[] = [];
    trail.onChange((state) => states.push(state));
    trail.startRecording();
    trail.pushUserText({ device: BROWSER, text: "x", known: true, target: field, field: "Search" });
    trail.pushUserText({ device: BROWSER, text: "y", known: true, target: field, field: "Search" });
    const during = trail.recordingState();
    expect(during.recording).toBe(true);
    expect(during.draft?.steps).toEqual([{ kind: "fill", target: field, text: "xy" }]);
    expect(states.length).toBeGreaterThanOrEqual(3);
    const stopped = trail.stopRecording();
    expect(stopped.recording).toBe(false);
    expect(stopped.draft?.steps).toEqual([{ kind: "fill", target: field, text: "xy" }]);
    expect(trail.lastMacroSteps("browser-1").steps[0]).toMatchObject({ kind: "fill", text: "{{search}}" });
    trail.discardRecording();
    expect(trail.recordingState()).toEqual({ recording: false });
    expect(states.at(-1)).toEqual({ recording: false });
  });

  it("joins phone typing into one type step and blanks it outside recording", () => {
    const trail = new MacroTrail();
    trail.pushUserText({ device: PHONE, text: "a", known: true, field: "Search", secret: false });
    trail.pushUserText({ device: PHONE, text: "b", known: true, field: "Search", secret: false });
    expect(trail.lastMacroSteps("SERIAL1").steps).toEqual([OPEN_APP, { kind: "type", text: "{{search}}" }]);
    trail.startRecording();
    trail.pushUserText({ device: PHONE, text: "a", known: true, field: "Search", secret: false });
    trail.pushUserText({ device: PHONE, text: "b", known: true, field: "Search", secret: false });
    expect(trail.stopRecording().draft?.steps).toEqual([OPEN_APP, { kind: "type", text: "ab" }]);
  });

  it("flushes pending typing before the next action", () => {
    const trail = new MacroTrail();
    const field = { role: "textbox", name: "Search" };
    trail.pushUserText({ device: BROWSER, text: "mugs", known: true, target: field, field: "Search" });
    trail.record({ type: "press", device: BROWSER, source: "user", key: "Enter" });
    expect(trail.lastMacroSteps("browser-1").steps.map((step) => step.kind)).toEqual(["fill", "press"]);
    trail.pushUserText({ device: BROWSER, text: "more", known: true, target: field, field: "Search" });
    trail.removeUserTextChar(BROWSER);
    expect(trail.lastMacroSteps("browser-1").steps.at(-1)).toMatchObject({ kind: "fill", text: "{{search}}" });
  });

  it("leaves out clicks without a name and says why", () => {
    const trail = new MacroTrail();
    trail.recordHostAction({
      kind: "browser",
      device: "browser-1",
      source: "agent",
      action: { do: "click", element: 1 },
      element: { ref: 1, role: "button", name: "" },
    });
    const draft = trail.lastMacroSteps("browser-1");
    expect(draft.steps).toEqual([]);
    expect(draft.notes).toContain("A click on something without a name was left out.");
  });

  it("keeps a query and fragment only in an address the user recorded", () => {
    const trail = new MacroTrail();
    trail.record({ type: "open", device: BROWSER, source: "agent", address: "https://shop.example/a?q=secret#part" });
    expect(trail.lastMacroSteps("browser-1").steps[0]).toEqual({ kind: "open", what: "https://shop.example/a" });
    trail.startRecording();
    trail.record({ type: "open", device: BROWSER, source: "user", address: "https://shop.example/a?q=kept#part" });
    expect(trail.stopRecording().draft?.steps[0]).toEqual({ kind: "open", what: "https://shop.example/a?q=kept#part" });
  });

  it("records all devices in order with one slot per device and a shared scope", () => {
    const trail = new MacroTrail();
    const secondPhone: TrailDevice = { kind: "phone", id: "SERIAL2" };
    trail.startRecording();
    trail.record({ type: "tap", device: PHONE, source: "user", position: { x: 0.5, y: 0.5 }, target: { role: "button", name: "Save" } });
    trail.record({ type: "tap", device: BROWSER, source: "agent", target: { role: "button", name: "Buy" } });
    trail.record({ type: "press", device: DESKTOP, source: "agent", key: "Ctrl+S" });
    trail.record({ type: "tap", device: secondPhone, source: "user", position: { x: 0.2, y: 0.3 } });
    const stopped = trail.stopRecording();
    const draft = stopped.draft;
    expect(draft?.devices.map((device) => device.id)).toEqual(["phone", "browser", "desktop", "phone-2"]);
    expect(draft?.devices[0]).toEqual({ id: "phone", kind: "phone", scope: "android:com.example.shop" });
    expect(draft?.devices[1]).toEqual({ id: "browser", kind: "browser", scope: "web:shop.example" });
    expect(draft?.devices[2]).toEqual({ id: "desktop", kind: "desktop", scope: "desktop:notes.exe" });
    expect(draft?.choices).toEqual([
      { slot: "phone", device: "SERIAL1" },
      { slot: "browser", device: "browser-1" },
      { slot: "desktop", device: "app-1" },
      { slot: "phone-2", device: "SERIAL2" },
    ]);
    expect(draft?.steps).toHaveLength(5);
    expect(draft?.steps[0]).toEqual({ ...OPEN_APP, on: "phone" });
    expect(draft?.steps.every((step) => typeof step.on === "string")).toBe(true);
    expect(draft?.steps[1]).toMatchObject({ kind: "tap", on: "phone", position: { x: 0.5, y: 0.5 }, target: { role: "button", name: "Save" } });
    expect(draft?.steps[1]).not.toHaveProperty("allowPositionFallback");
  });

  it("omits a scope when the steps on a device have different ones", () => {
    const trail = new MacroTrail();
    trail.startRecording();
    trail.record({ type: "press", device: BROWSER, source: "agent", key: "Tab" });
    trail.record({ type: "press", device: { ...BROWSER, scope: "other.example" }, source: "agent", key: "Tab" });
    const slot = trail.stopRecording().draft?.devices[0];
    expect(slot).toEqual({ id: "browser", kind: "browser" });
  });

  it("keeps a draft after stop until it is discarded, and tells every change", () => {
    const trail = new MacroTrail();
    const states: MacroRecordingState[] = [];
    trail.onChange((state) => states.push(state));
    trail.startRecording();
    trail.record({ type: "press", device: BROWSER, source: "user", key: "Tab" });
    trail.leaveOut(BROWSER, "A click was left out.");
    const stopped = trail.stopRecording();
    expect(stopped.recording).toBe(false);
    expect(stopped.draft?.steps).toHaveLength(1);
    expect(stopped.draft?.notes).toContain("A click was left out.");
    expect(trail.recordingState()).toEqual(stopped);
    const before = states.length;
    trail.discardRecording();
    expect(trail.recordingState()).toEqual({ recording: false });
    expect(states.length).toBe(before + 1);
  });

  it("does not keep secret user text even while recording", () => {
    const trail = new MacroTrail();
    trail.startRecording();
    trail.pushUserText({ device: PHONE, text: "1234", known: true, field: "PIN", secret: true });
    const step: MacroStep | undefined = trail.stopRecording().draft?.steps[1];
    expect(step).toEqual({ kind: "type", text: "{{password}}" });
    expect(JSON.stringify(trail.recordingState())).not.toContain("1234");
  });
});

describe("MacroTrail privacy and attribution", () => {
  it("never keeps user typing when the focused field is unknown, even while recording", () => {
    const trail = new MacroTrail();
    trail.startRecording();
    trail.pushUserText({ device: PHONE, text: "hunter2", known: false });
    const stopped = trail.stopRecording();
    expect(stopped.draft?.steps).toEqual([OPEN_APP, { kind: "type", text: "{{password}}" }]);
    expect(JSON.stringify(stopped)).not.toContain("hunter2");
    expect(stopped.draft?.notes).toContain("Typing in an unknown field was left out. It is a blank now.");
    expect(trail.lastMacroSteps("SERIAL1").notes).toContain("Typing in an unknown field was left out. It is a blank now.");
  });

  it("does not treat a typing run with an unknown target as the same as a known one", () => {
    const trail = new MacroTrail();
    trail.pushUserText({ device: PHONE, text: "a", known: true, field: "Search", secret: false });
    trail.pushUserText({ device: PHONE, text: "b", known: false });
    expect(trail.lastMacroSteps("SERIAL1").steps).toEqual([
      OPEN_APP,
      { kind: "type", text: "{{search}}" },
      { kind: "type", text: "{{password}}" },
    ]);
  });

  it("keeps waiting for a text, but not when it holds something that was typed", () => {
    const trail = new MacroTrail();
    const base = { kind: "desktop", device: "app-1", source: "agent", agentId: "anna" } as const;
    trail.recordHostAction({ ...base, action: { do: "wait_for", text: "Ready", timeoutMs: 5_000 } });
    trail.recordHostAction({ ...base, action: { do: "fill", element: 2, text: "Momo" }, element: { ref: 2, role: "edit", name: "Your name" } });
    trail.recordHostAction({ ...base, action: { do: "wait_for", text: "Hello momo", timeoutMs: 5_000 } });
    const draft = trail.lastMacroSteps("app-1", { agentId: "anna" });
    expect(draft.steps).toEqual([
      { kind: "assert", text: "Ready", timeoutMs: 5_000 },
      { kind: "fill", target: { role: "edit", name: "Your name" }, text: "{{your_name}}" },
    ]);
    expect(draft.notes).toEqual(["Waiting for a text was left out because it holds something that was typed."]);
  });

  it("leaves out a single-letter or digit press from an agent with a note", () => {
    const trail = new MacroTrail();
    trail.recordHostAction({ kind: "browser", device: "browser-1", source: "agent", agentId: "anna", action: { do: "press", key: "p" } });
    trail.recordHostAction({ kind: "browser", device: "browser-1", source: "agent", agentId: "anna", action: { do: "press", key: "7" } });
    const draft = trail.lastMacroSteps("browser-1", { agentId: "anna" });
    expect(draft.steps).toEqual([]);
    expect(draft.notes).toEqual(["A single-letter key press was left out because it could spell a password."]);
    trail.recordHostAction({ kind: "browser", device: "browser-1", source: "agent", agentId: "anna", action: { do: "press", key: "Enter" } });
    expect(trail.lastMacroSteps("browser-1", { agentId: "anna" }).steps).toEqual([{ kind: "press", key: "Enter" }]);
  });

  it("leaves a note once for each action a macro cannot do", () => {
    const trail = new MacroTrail();
    const upload = { kind: "browser" as const, device: "browser-1", source: "agent" as const, agentId: "anna", action: { do: "upload" as const, element: 1, files: ["/x"] } };
    trail.recordHostAction(upload);
    trail.recordHostAction(upload);
    trail.recordHostAction({ ...upload, action: { do: "answer", dialog: "d1", accept: true } });
    trail.recordHostAction({ ...upload, action: { do: "answer", dialog: "d1", accept: false } });
    trail.recordHostAction({ ...upload, action: { do: "back" } });
    trail.recordHostAction({ ...upload, action: { do: "tab", tab: 2 } });
    const draft = trail.lastMacroSteps("browser-1", { agentId: "anna" });
    expect(draft.steps).toEqual([]);
    expect(draft.notes).toHaveLength(4);
    expect(draft.notes[0]).toContain("upload");
    expect(draft.notes[1]).toContain("dialog answer");
    expect(draft.notes[2]).toContain("back");
    expect(draft.notes[3]).toContain("tabs");
  });

  it("keeps who did each step and filters last steps by agent", () => {
    const trail = new MacroTrail();
    trail.recordHostAction({ kind: "browser", device: "browser-1", source: "agent", agentId: "anna", action: { do: "click", element: 1 }, element: { ref: 1, role: "button", name: "Save" } });
    trail.recordHostAction({ kind: "browser", device: "browser-1", source: "agent", agentId: "ben", action: { do: "click", element: 1 }, element: { ref: 1, role: "button", name: "" } });
    trail.recordHostAction({ kind: "browser", device: "browser-1", source: "agent", agentId: "anna", action: { do: "click", element: 1 }, element: { ref: 1, role: "button", name: "" } });
    trail.pushUserText({ device: BROWSER, text: "mine", known: true, target: { role: "textbox", name: "Search" }, field: "Search" });
    trail.flushText();
    const all = trail.lastMacroSteps("browser-1");
    expect(all.steps.map((step) => step.kind)).toEqual(["tap", "fill"]);
    expect(all.notes).toHaveLength(2);
    const anna = trail.lastMacroSteps("browser-1", { agentId: "anna" });
    expect(anna.steps).toEqual([{ kind: "tap", target: { role: "button", name: "Save" } }]);
    expect(anna.notes).toEqual(["A click on something without a name was left out."]);
    const ben = trail.lastMacroSteps("browser-1", { agentId: "ben" });
    expect(ben.steps).toEqual([]);
    expect(ben.notes).toEqual(["A click on something without a name was left out."]);
    trail.forgetDevice("browser", "browser-1");
    expect(trail.lastMacroSteps("browser-1").steps).toEqual([]);
  });
});

describe("where a macro starts", () => {
  const page = (place: string): TrailDevice => ({ ...BROWSER, place });
  const save = { type: "tap", target: { role: "button", name: "Save" } } as const;
  const tap = { kind: "tap", target: { role: "button", name: "Save" } };

  it("opens the page the recording began on, once, and without keys that sign someone in", () => {
    const trail = new MacroTrail();
    trail.startRecording();
    trail.record({ ...save, device: page("https://shop.example/list?keywords=lamp&access_token=abc#top"), source: "user" });
    trail.record({ ...save, device: page("https://shop.example/other"), source: "user" });
    expect(trail.stopRecording().draft?.steps).toEqual([{ kind: "open", what: "https://shop.example/list?keywords=lamp#top" }, tap, tap]);
  });

  it("shows the page before typing that isn't finished yet", () => {
    const trail = new MacroTrail();
    trail.startRecording();
    trail.pushUserText({ device: page("https://shop.example/"), text: "a", known: true, target: { role: "textbox", name: "Search" }, field: "Search" });
    const steps = [{ kind: "open", what: "https://shop.example/" }, { kind: "fill", target: { role: "textbox", name: "Search" }, text: "a" }];
    expect(trail.recordingState().draft?.steps).toEqual(steps);
    expect(trail.stopRecording().draft?.steps).toEqual(steps);
  });

  it("gives an agent's last steps their page without its query, and adds nothing before a step that goes somewhere", () => {
    const trail = new MacroTrail();
    const host = { kind: "browser", device: "browser-1", source: "agent", agentId: "a", place: "https://shop.example/list?q=me" } as const;
    trail.recordHostAction({ ...host, action: { do: "click", element: 1 }, element: { ref: 1, role: "button", name: "Save" } });
    expect(trail.lastMacroSteps("browser-1", { agentId: "a" }).steps).toEqual([{ kind: "open", what: "https://shop.example/list" }, tap]);
    trail.forgetDevice("browser", "browser-1");
    trail.recordHostAction({ ...host, action: { do: "goto", address: "https://shop.example/cart" } });
    expect(trail.lastMacroSteps("browser-1").steps).toEqual([{ kind: "open", what: "https://shop.example/cart" }]);
  });

  it("starts on a phone's home screen with the home key, and guesses nothing for an empty page or the system", () => {
    const first = (device: TrailDevice): unknown => {
      const trail = new MacroTrail();
      trail.startRecording();
      trail.record({ ...save, device, source: "user" });
      return trail.stopRecording().draft?.steps[0];
    };
    expect(first({ ...PHONE, scope: "com.google.android.apps.nexuslauncher" })).toEqual({ kind: "press", key: "home" });
    expect(first({ ...PHONE, scope: "com.android.systemui" })).toMatchObject({ kind: "tap" });
    expect(first(page("about:blank"))).toMatchObject({ kind: "tap" });
    expect(first(DESKTOP)).toMatchObject({ kind: "tap" });
  });
});
