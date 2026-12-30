import { describe, expect, it, vi } from "vitest";
import type { AgentSession } from "../agents/identity.js";
import type { Browsers } from "../core/browsers.js";
import type { Desktops } from "../core/desktops.js";
import type { Action, Observation } from "../drivers/contract.js";
import type { HostActResult, ObserveResult } from "../drivers/host.js";
import { MacroStepError, type MacroActor } from "./device.js";
import { openSessionDevice } from "./session-device.js";

const USER: MacroActor = { kind: "user", name: "user", riskAllowed: false };
const ANNA: AgentSession = { id: "anna-1", nickname: "anna", slot: 2 };
const AGENT_ACTOR: MacroActor = { kind: "agent", name: "anna", riskAllowed: false };

function observation(text = '1 textbox "Name"\n2 button "Go"'): Observation {
  return {
    stateId: "state-1",
    elements: [
      { ref: 1, role: "textbox", name: "Name" },
      { ref: 2, role: "button", name: "Go" },
    ],
    text,
  };
}

function browserFakes(options: { readonly observe?: ObserveResult; readonly act?: HostActResult } = {}) {
  let next = 2;
  const actions: Action[] = [];
  const opens: { readonly actor: MacroActor; readonly session: AgentSession; readonly sessionName: string | undefined }[] = [];
  const releases: { readonly id: string; readonly closeOpened: boolean }[] = [];
  const helpers: unknown[] = [];
  let observeResult: ObserveResult = options.observe ?? { ok: true, observation: observation() };
  let actResult: HostActResult =
    options.act ?? { steps: [{ outcome: "done" }], notRun: 0, observation: observation() };
  const macroCheck = vi.fn<() => void>();
  const browsers = {
    list: () => [{ id: "browser-1", name: "Browser 1" }],
    macroOpen: vi.fn<(actor: MacroActor, session: AgentSession, sessionName: string | undefined) => Promise<{ id: string; name: string }>>(async (actor, session, sessionName) => {
      opens.push({ actor, session, sessionName });
      const id = `browser-${next++}`;
      return { id, name: "Browser 2" };
    }),
    macroHold: vi.fn<() => Promise<void>>(async () => undefined),
    macroObserve: vi.fn<() => Promise<ObserveResult>>(async () => observeResult),
    macroAct: vi.fn<(actor: MacroActor, session: AgentSession, id: string, state: string, list: readonly Action[]) => Promise<HostActResult>>(async (_actor, _session, _id, _state, list) => {
      actions.push(...list);
      return actResult;
    }),
    macroCheck,
    macroRelease: vi.fn<(actor: MacroActor, session: AgentSession, id: string, closeOpened: boolean) => Promise<void>>(async (_actor, _session, id, closeOpened) => {
      releases.push({ id, closeOpened });
    }),
    macroHelper: vi.fn<(...args: unknown[]) => Promise<void>>(async (...args) => void helpers.push(args)),
  };
  return {
    browsers: browsers as unknown as Browsers,
    raw: browsers,
    actions,
    opens,
    releases,
    helpers,
    macroCheck,
    setObserve: (value: ObserveResult) => void (observeResult = value),
    setAct: (value: HostActResult) => void (actResult = value),
  };
}

function desktopFakes() {
  const actions: Action[] = [];
  let observeResult: ObserveResult = { ok: true, observation: observation() };
  let actResult: HostActResult = { steps: [{ outcome: "done" }], notRun: 0, observation: observation() };
  const macroCheck = vi.fn<() => void>();
  const desktops = {
    list: () => [{ id: "app-1", name: "notes", title: "Notes", agentName: "anna", slot: 2 }],
    macroObserve: vi.fn<() => Promise<ObserveResult>>(async () => observeResult),
    macroAct: vi.fn<(actor: MacroActor, session: AgentSession, id: string, state: string, list: readonly Action[]) => Promise<HostActResult>>(async (_actor, _session, _id, _state, list) => {
      actions.push(...list);
      return actResult;
    }),
    macroScope: vi.fn<() => Promise<string>>(async () => "C:\\Apps\\notes.exe"),
    macroActivate: vi.fn<(actor: MacroActor, session: AgentSession, what: string) => Promise<{ id: string; name: string }>>(async (_actor, _session, what) => ({ id: "app-1", name: what === "notes" ? "notes" : "notes" })),
    macroCheck,
    macroHelper: vi.fn<() => Promise<void>>(async () => undefined),
  };
  return {
    desktops: desktops as unknown as Desktops,
    raw: desktops,
    actions,
    macroCheck,
    setObserve: (value: ObserveResult) => void (observeResult = value),
    setAct: (value: HostActResult) => void (actResult = value),
  };
}

async function failure(promise: Promise<unknown>): Promise<MacroStepError> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(MacroStepError);
  if (caught instanceof MacroStepError) return caught;
  throw new Error("Expected the step to fail.");
}

describe("session macro devices", () => {
  it("maps browser actions through one host batch and the last state", async () => {
    const fake = browserFakes();
    const device = await openSessionDevice({ kind: "browser", device: "browser-1", actor: USER, browsers: fake.browsers });
    const seen = await device.look(new AbortController().signal);
    expect(seen).toMatchObject({ state: "state-1", text: '1 textbox "Name"\n2 button "Go"' });
    expect(seen.elements[0]).toEqual({ ref: 1, role: "textbox", name: "Name" });
    const signal = new AbortController().signal;
    const element = seen.elements[0];
    if (element === undefined) throw new Error("No element.");
    await device.fill(seen, element, "Ada", signal);
    await device.click(seen, element, undefined, signal);
    await device.select(seen, element, "Medium", signal);
    await device.press("Enter", signal);
    await device.scroll("down", 1, signal);
    await device.open("example.com/search?q=secret#top", signal);
    expect(fake.actions).toEqual([
      { do: "fill", element: 1, text: "Ada" },
      { do: "click", element: 1 },
      { do: "select", element: 1, option: "Medium" },
      { do: "press", key: "Enter" },
      { do: "scroll", by: { x: 0, y: 600 } },
      { do: "goto", address: "https://example.com/search?q=secret#top" },
    ]);
    expect(fake.raw.macroAct.mock.calls.every((call) => call[3] === "state-1" || call[3] === "state-1")).toBe(true);
    expect(fake.raw.macroHold).toHaveBeenCalledWith(USER, expect.objectContaining({ id: "user" }), "browser-1");
    await device.close();
    expect(fake.releases).toEqual([{ id: "browser-1", closeOpened: false }]);
  });

  it("opens new and saved browsers for a macro and closes only what it opened", async () => {
    const fake = browserFakes();
    const fresh = await openSessionDevice({ kind: "browser", device: "new", actor: USER, browsers: fake.browsers });
    expect(fresh.name).toBe("Browser 2");
    expect(fake.opens[0]).toMatchObject({ actor: USER, session: { id: "user", nickname: "you" }, sessionName: undefined });
    await fresh.close();
    expect(fake.releases.at(-1)).toEqual({ id: "browser-2", closeOpened: true });

    const saved = await openSessionDevice({ kind: "browser", choice: { slot: "shop", device: "saved:work" }, actor: AGENT_ACTOR, agent: ANNA, browsers: fake.browsers });
    expect(saved.name).toBe("Browser 2");
    expect(fake.opens.at(-1)).toMatchObject({ actor: AGENT_ACTOR, session: ANNA, sessionName: "work" });
    await saved.close();
    expect(fake.releases.at(-1)).toEqual({ id: "browser-3", closeOpened: true });
  });

  it("turns every outcome into a MacroStepError the runner can trust", async () => {
    const cases: readonly [HostActResult["steps"][number]["outcome"], boolean | "maybe", boolean][] = [
      ["stale", false, false],
      ["refused", false, false],
      ["failed", false, false],
      ["held", false, true],
      ["unknown", "maybe", false],
    ];
    for (const [outcome, sent, stops] of cases) {
      const fake = browserFakes({ act: { steps: [{ outcome, message: `outcome ${outcome}` }], notRun: 0 } });
      const device = await openSessionDevice({ kind: "browser", device: "browser-1", actor: USER, browsers: fake.browsers });
      const seen = await device.look(new AbortController().signal);
      const element = seen.elements[0];
      if (element === undefined) throw new Error("No element.");
      const error = await failure(device.click(seen, element, undefined, new AbortController().signal));
      expect(error.sent).toBe(sent);
      expect(error.stops).toBe(stops);
      expect(error.message).toBe(`outcome ${outcome}`);
    }
  });

  it("stops when the user declined a risk question", async () => {
    const fake = browserFakes({
      act: { steps: [{ outcome: "refused", message: "The user did not allow this: it spends money." }], notRun: 0, stopped: { reason: "permission", message: "The user did not allow this: it spends money." } },
    });
    const device = await openSessionDevice({ kind: "browser", device: "browser-1", actor: USER, browsers: fake.browsers });
    const seen = await device.look(new AbortController().signal);
    const element = seen.elements[0];
    if (element === undefined) throw new Error("No element.");
    const error = await failure(device.click(seen, element, undefined, new AbortController().signal));
    expect(error.sent).toBe(false);
    expect(error.stops).toBe(true);
  });

  it("maps held and refused look results too", async () => {
    const fake = browserFakes({ observe: { ok: false, outcome: "held", reason: "paused", message: "The user paused agents." } });
    const device = await openSessionDevice({ kind: "browser", device: "browser-1", actor: USER, browsers: fake.browsers });
    const error = await failure(device.look(new AbortController().signal));
    expect(error.stops).toBe(true);
    expect(error.sent).toBe(false);
  });

  it("uses the shared helper path and refuses other special steps with stepProblem's words", async () => {
    const fake = browserFakes();
    const device = await openSessionDevice({ kind: "browser", device: "browser-1", actor: USER, browsers: fake.browsers });
    await device.special({ kind: "helper", do: "search" }, new AbortController().signal);
    expect(fake.raw.macroHelper).toHaveBeenCalledWith(USER, expect.anything(), "browser-1", expect.objectContaining({ do: "search" }));
    const error = await failure(device.special({ kind: "goal", goal: "buy", doneWhen: "done" }, new AbortController().signal));
    expect(error.message).toBe("The step goal works on phones, not on browsers.");
    expect(error.sent).toBe(false);
  });

  it("checks before a step and reports a stop", async () => {
    const fake = browserFakes();
    fake.macroCheck.mockImplementation(() => {
      throw new MacroStepError("The user paused agents in Ghosthands.", false, true);
    });
    const device = await openSessionDevice({ kind: "browser", device: "browser-1", actor: USER, browsers: fake.browsers });
    const error = await failure(Promise.resolve().then(() => device.check()));
    expect(error.stops).toBe(true);
  });

  it("opens and drives programs through the desktop host", async () => {
    const fake = desktopFakes();
    const device = await openSessionDevice({ kind: "desktop", device: "app-1", actor: USER, desktops: fake.desktops });
    expect(device.kind).toBe("desktop");
    expect(device.name).toBe("notes");
    const seen = await device.look(new AbortController().signal);
    const target = seen.elements[0];
    if (target === undefined) throw new Error("No element.");
    await device.fill(seen, target, "Milk", new AbortController().signal);
    await device.press("Ctrl+S", new AbortController().signal);
    await device.scroll("up", 0.5, new AbortController().signal);
    await device.open("notes", new AbortController().signal);
    expect(fake.actions.slice(0, 4)).toEqual([
      { do: "fill", element: 1, text: "Milk" },
      { do: "press", key: "Ctrl+S" },
      { do: "scroll", by: { x: 0, y: -300 } },
    ]);
    expect(fake.raw.macroActivate).toHaveBeenCalledWith(USER, expect.anything(), "notes");
    await device.close();
  });

  it("fails a program open with a clear sentence when Desktops cannot bring it forward", async () => {
    const fake = desktopFakes();
    fake.raw.macroActivate.mockRejectedValueOnce(new MacroStepError("That program isn't open in Ghosthands. Open it yourself, then try again.", false, false));
    const device = await openSessionDevice({ kind: "desktop", device: "app-1", actor: USER, desktops: fake.desktops });
    const error = await failure(device.open("Notepad", new AbortController().signal));
    expect(error.message).toBe("That program isn't open in Ghosthands. Open it yourself, then try again.");
  });

  it("fails clearly when browsers or programs are turned off", async () => {
    const noBrowsers = await failure(openSessionDevice({ kind: "browser", device: "new", actor: USER }));
    expect(noBrowsers.message).toMatch(/Browsers aren't turned on/);
    const noDesktops = await failure(openSessionDevice({ kind: "desktop", device: "app-1", actor: USER }));
    expect(noDesktops.message).toMatch(/aren't turned on/);
  });
});
