import { describe, expect, it } from "vitest";
import {
  Ghosthands,
  GhosthandsError,
  type FetchLike,
  type Macro,
  type MacroStep,
  type RunMacroRequest,
  type SaveMacroRequest,
  type UpdateMacroRequest,
} from "./index.js";

interface RecordedCall {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly body: string | undefined;
}

function recordingFetch(respond: (call: RecordedCall) => Response): {
  readonly calls: RecordedCall[];
  readonly fetch: FetchLike;
} {
  const calls: RecordedCall[] = [];
  const fetch: FetchLike = async (input, init) => {
    const call: RecordedCall = {
      url: input,
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: typeof init?.body === "string" ? init.body : undefined,
    };
    calls.push(call);
    return respond(call);
  };
  return { calls, fetch };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

const DEVICE = { serial: "SERIAL1", state: "device", model: "Pixel_8" };

const refusedFetch: FetchLike = async () => {
  throw new TypeError("fetch failed");
};

function withEnvToken<T>(value: string | undefined, run: () => T): T {
  const previous = process.env["GHOSTHANDS_TOKEN"];
  if (value === undefined) delete process.env["GHOSTHANDS_TOKEN"];
  else process.env["GHOSTHANDS_TOKEN"] = value;
  try {
    return run();
  } finally {
    if (previous === undefined) delete process.env["GHOSTHANDS_TOKEN"];
    else process.env["GHOSTHANDS_TOKEN"] = previous;
  }
}

async function rejected(promise: Promise<unknown>): Promise<GhosthandsError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof GhosthandsError) return error;
    throw error;
  }
  throw new Error("Expected the SDK call to reject.");
}

describe("Ghosthands TypeScript SDK", () => {
  it("lists devices with the bearer token and caller header", async () => {
    const fake = recordingFetch(() => jsonResponse({ devices: [DEVICE] }));
    const gh = new Ghosthands({ token: "gh_test", agent: "nightly-check", fetch: fake.fetch });

    const result = await gh.listDevices();

    expect(result).toEqual({ devices: [DEVICE] });
    expect(fake.calls).toHaveLength(1);
    const call = fake.calls[0];
    expect(call?.url).toBe("http://127.0.0.1:47110/api/v1/devices");
    expect(call?.method).toBe("GET");
    expect(call?.headers.get("authorization")).toBe("Bearer gh_test");
    expect(call?.headers.get("x-ghosthands-agent")).toBe("nightly-check");
    expect(call?.headers.get("accept")).toBe("application/json");
  });

  it("reads GHOSTHANDS_TOKEN and defaults the caller and base URL", async () => {
    const fake = recordingFetch(() => jsonResponse({ devices: [] }));
    const gh = withEnvToken("gh_env", () => new Ghosthands({ baseUrl: "http://127.0.0.1:47111/", fetch: fake.fetch }));

    await gh.listDevices();

    const call = fake.calls[0];
    expect(call?.url).toBe("http://127.0.0.1:47111/api/v1/devices");
    expect(call?.headers.get("authorization")).toBe("Bearer gh_env");
    expect(call?.headers.get("x-ghosthands-agent")).toBe("script");
  });

  it("explains a missing token", () => {
    const missing = withEnvToken(undefined, () => {
      try {
        return new Ghosthands({ fetch: recordingFetch(() => jsonResponse({})).fetch });
      } catch (error) {
        return error;
      }
    });
    expect(missing).toBeInstanceOf(GhosthandsError);
    expect(missing).toMatchObject({ code: "missing_token" });
    expect(String(missing)).toContain("GHOSTHANDS_TOKEN");
  });

  it("returns screenshot bytes, size and warning from headers", async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const fake = recordingFetch(
      () =>
        new Response(bytes, {
          status: 200,
          headers: {
            "content-type": "image/jpeg",
            "X-Screen-Width": "576",
            "X-Screen-Height": "1280",
            "X-Ghosthands-Warning": "The focused app blocks screenshots.",
          },
        }),
    );
    const gh = new Ghosthands({ token: "gh_test", fetch: fake.fetch });

    const shot = await gh.screenshot({ serial: "SERIAL1" });

    expect(fake.calls[0]?.url).toBe("http://127.0.0.1:47110/api/v1/screenshot?serial=SERIAL1");
    expect(fake.calls[0]?.headers.get("accept")).toBe("image/jpeg");
    expect(Array.from(shot.data)).toEqual([0xff, 0xd8, 0xff, 0xd9]);
    expect(shot.width).toBe(576);
    expect(shot.height).toBe(1280);
    expect(shot.warning).toBe("The focused app blocks screenshots.");
  });

  it("omits the screenshot warning when the header is absent", async () => {
    const fake = recordingFetch(
      () =>
        new Response(new Uint8Array([1, 2]), {
          status: 200,
          headers: { "content-type": "image/jpeg", "X-Screen-Width": "100", "X-Screen-Height": "200" },
        }),
    );
    const gh = new Ghosthands({ token: "gh_test", fetch: fake.fetch });

    const shot = await gh.screenshot();

    expect(shot.warning).toBeUndefined();
    expect(fake.calls[0]?.url).toBe("http://127.0.0.1:47110/api/v1/screenshot");
  });

  it("calls the read endpoints with serial and package queries", async () => {
    const fake = recordingFetch((call) => {
      if (call.url.includes("/ui-tree")) {
        return jsonResponse({
          device: DEVICE,
          width: 576,
          height: 1280,
          elements: [
            {
              index: 1,
              text: "Sign in",
              desc: "",
              id: "com.example:id/login",
              class: "android.widget.Button",
              center: { x: 288, y: 640 },
              flags: ["clickable"],
            },
          ],
        });
      }
      if (call.url.includes("/screen-state")) {
        return jsonResponse({ app: "com.example.app", wakefulness: "Awake", orientation: "portrait" });
      }
      return jsonResponse({ device: DEVICE, packages: ["com.example.alpha"] });
    });
    const gh = new Ghosthands({ token: "gh_test", fetch: fake.fetch });

    const tree = await gh.uiTree({ serial: "SERIAL1" });
    const state = await gh.screenState({ serial: "SERIAL1" });
    const packages = await gh.listPackages({ serial: "SERIAL1", third_party_only: false });

    expect(tree.elements[0]?.center).toEqual({ x: 288, y: 640 });
    expect(state.wakefulness).toBe("Awake");
    expect(packages.packages).toEqual(["com.example.alpha"]);
    expect(fake.calls.map((call) => call.url)).toEqual([
      "http://127.0.0.1:47110/api/v1/ui-tree?serial=SERIAL1",
      "http://127.0.0.1:47110/api/v1/screen-state?serial=SERIAL1",
      "http://127.0.0.1:47110/api/v1/packages?serial=SERIAL1&third_party_only=false",
    ]);
  });

  it("posts JSON to every action endpoint", async () => {
    const fake = recordingFetch((call) => {
      if (call.url.endsWith("/tap")) {
        return jsonResponse({ device: DEVICE, ui_tree: '1. Button "Sign in"' });
      }
      return jsonResponse({ device: DEVICE });
    });
    const gh = new Ghosthands({ token: "gh_test", agent: "cron-job", fetch: fake.fetch });

    const tapped = await gh.tap({ x: 288, y: 640, then_ui_tree: true });
    await gh.tapElement({ index: 1 });
    await gh.longPress({ x: 288, y: 640, duration_ms: 700 });
    await gh.swipe({ x1: 288, y1: 600, x2: 288, y2: 200, duration_ms: 64 });
    await gh.scroll({ direction: "down", amount: "page", x: 10, y: 20 });
    await gh.typeText({ text: "hello" });
    await gh.clearText();
    await gh.key({ key: "back" });
    await gh.launchApp({ package: "com.example.app" });
    await gh.openUri({ uri: "https://example.com" });
    await gh.openSettings({ page: "WIFI_SETTINGS" });

    expect(tapped).toEqual({ device: DEVICE, ui_tree: '1. Button "Sign in"' });
    expect(fake.calls).toHaveLength(11);
    expect(fake.calls.map((call) => call.url)).toEqual([
      "http://127.0.0.1:47110/api/v1/tap",
      "http://127.0.0.1:47110/api/v1/tap-element",
      "http://127.0.0.1:47110/api/v1/long-press",
      "http://127.0.0.1:47110/api/v1/swipe",
      "http://127.0.0.1:47110/api/v1/scroll",
      "http://127.0.0.1:47110/api/v1/type-text",
      "http://127.0.0.1:47110/api/v1/clear-text",
      "http://127.0.0.1:47110/api/v1/key",
      "http://127.0.0.1:47110/api/v1/launch-app",
      "http://127.0.0.1:47110/api/v1/open-uri",
      "http://127.0.0.1:47110/api/v1/open-settings",
    ]);
    for (const call of fake.calls) {
      expect(call.method).toBe("POST");
      expect(call.headers.get("content-type")).toBe("application/json");
      expect(call.headers.get("x-ghosthands-agent")).toBe("cron-job");
    }
    expect(JSON.parse(fake.calls[0]?.body ?? "")).toEqual({ x: 288, y: 640, then_ui_tree: true });
    expect(JSON.parse(fake.calls[6]?.body ?? "")).toEqual({});
    expect(JSON.parse(fake.calls[8]?.body ?? "")).toEqual({ package: "com.example.app" });
    expect(JSON.parse(fake.calls[10]?.body ?? "")).toEqual({ page: "WIFI_SETTINGS" });
  });

  it("posts phone_act steps in one call", async () => {
    const fake = recordingFetch(() =>
      jsonResponse({
        device: DEVICE,
        steps: [
          { do: "click", outcome: "done" },
          { do: "fill", outcome: "done" },
        ],
        notRun: 0,
        ui_tree: '1 "Go"',
        width: 576,
        height: 1280,
        elements: [],
      }),
    );
    const gh = new Ghosthands({ token: "gh_test", fetch: fake.fetch });
    const request = {
      serial: "SERIAL1",
      display: "main",
      actions: [
        { do: "click" as const, element: 1 },
        { do: "fill" as const, element: "Name", text: "Ada" },
      ],
    };

    const result = await gh.phoneAct(request);

    expect(result.steps).toHaveLength(2);
    expect(result.ui_tree).toBe('1 "Go"');
    expect(fake.calls[0]?.url).toBe("http://127.0.0.1:47110/api/v1/phone-act");
    expect(fake.calls[0]?.method).toBe("POST");
    expect(JSON.parse(fake.calls[0]?.body ?? "")).toEqual(request);
  });

  it("calls QA, clipboard and selector tap endpoints", async () => {
    const fake = recordingFetch((call) => {
      if (call.url.includes("/find-element")) {
        return jsonResponse({ device: DEVICE, width: 576, height: 1280, found: false, elements: [] });
      }
      if (call.url.endsWith("/wait-for-element")) {
        return jsonResponse({
          device: DEVICE,
          width: 576,
          height: 1280,
          found: true,
          elements: [
            {
              text: "Sign in",
              desc: "",
              id: "com.example:id/login",
              class: "android.widget.Button",
              bounds: { left: 53, top: 587, right: 523, bottom: 693 },
              center: { x: 288, y: 640 },
              flags: ["clickable"],
            },
          ],
        });
      }
      if (call.url.includes("/logcat")) return jsonResponse({ device: DEVICE, lines: ["one", "two"] });
      if (call.url.includes("/clipboard") && call.method === "GET") {
        return jsonResponse({ device: DEVICE, text: "phone text" });
      }
      return jsonResponse({ device: DEVICE });
    });
    const gh = new Ghosthands({ token: "gh_test", fetch: fake.fetch });

    await gh.tapElement({ text: "Sign in" });
    const found = await gh.findElement({ serial: "SERIAL1", text: "Sign in", class: "Button" });
    const waited = await gh.waitForElement({ text: "Sign in", timeout_ms: 500 });
    await gh.installApk({ path: "C:\\apps\\app.apk" });
    await gh.clearAppData({ package: "com.example.app" });
    const logs = await gh.logcat({ serial: "SERIAL1", lines: 2, tag: "MyTag", package: "com.example.app" });
    const clip = await gh.getClipboard({ serial: "SERIAL1" });
    await gh.setClipboard({ serial: "SERIAL1", text: "new text" });

    expect(found.found).toBe(false);
    expect(waited.found).toBe(true);
    expect(waited.elements[0]?.bounds).toEqual({ left: 53, top: 587, right: 523, bottom: 693 });
    expect(logs.lines).toEqual(["one", "two"]);
    expect(clip.text).toBe("phone text");
    expect(fake.calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      "POST http://127.0.0.1:47110/api/v1/tap-element",
      "GET http://127.0.0.1:47110/api/v1/find-element?serial=SERIAL1&text=Sign+in&class=Button",
      "POST http://127.0.0.1:47110/api/v1/wait-for-element",
      "POST http://127.0.0.1:47110/api/v1/install-apk",
      "POST http://127.0.0.1:47110/api/v1/clear-app-data",
      "GET http://127.0.0.1:47110/api/v1/logcat?serial=SERIAL1&lines=2&tag=MyTag&package=com.example.app",
      "GET http://127.0.0.1:47110/api/v1/clipboard?serial=SERIAL1",
      "POST http://127.0.0.1:47110/api/v1/clipboard",
    ]);
    expect(JSON.parse(fake.calls[0]?.body ?? "")).toEqual({ text: "Sign in" });
    expect(JSON.parse(fake.calls[2]?.body ?? "")).toEqual({ text: "Sign in", timeout_ms: 500 });
    expect(JSON.parse(fake.calls[3]?.body ?? "")).toEqual({ path: "C:\\apps\\app.apk" });
    expect(JSON.parse(fake.calls[4]?.body ?? "")).toEqual({ package: "com.example.app" });
    expect(JSON.parse(fake.calls[7]?.body ?? "")).toEqual({ serial: "SERIAL1", text: "new text" });
  });

  it("calls notification endpoints with filters and returns parsed entries", async () => {
    const notification = {
      key: "0|com.example.chat|1|msg|100",
      package: "com.example.chat",
      title: "Login code",
      text: "482913",
      time: "2026-12-23T09:00:00.000Z",
      ongoing: false,
    };
    const fake = recordingFetch((call) => {
      if (call.url.includes("/notifications")) {
        return jsonResponse({ device: DEVICE, notifications: [notification] });
      }
      return jsonResponse({ found: true, notification });
    });
    const gh = new Ghosthands({ token: "gh_test", fetch: fake.fetch });

    const listed = await gh.listNotifications({ serial: "SERIAL1", package: "com.example.chat", limit: 5 });
    const waited = await gh.waitForNotification({
      serial: "SERIAL1",
      package: "com.example.chat",
      contains: "login",
      timeout_ms: 1000,
    });

    expect(listed.notifications).toEqual([notification]);
    expect(waited).toEqual({ found: true, notification });
    expect(fake.calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      "GET http://127.0.0.1:47110/api/v1/notifications?serial=SERIAL1&package=com.example.chat&limit=5",
      "POST http://127.0.0.1:47110/api/v1/wait-for-notification",
    ]);
    expect(JSON.parse(fake.calls[1]?.body ?? "")).toEqual({
      serial: "SERIAL1",
      package: "com.example.chat",
      contains: "login",
      timeout_ms: 1000,
    });
  });

  it("explains when the app is not running", async () => {
    const gh = new Ghosthands({ token: "gh_test", fetch: refusedFetch });

    const error = await rejected(gh.listDevices());

    expect(error.code).toBe("unreachable");
    expect(error.message).toContain("Ghosthands is not running at http://127.0.0.1:47110");
  });

  it("maps a wrong token to a helpful error", async () => {
    const fake = recordingFetch(() => jsonResponse({ error: "The agent token is not valid." }, 401));
    const gh = new Ghosthands({ token: "gh_wrong", fetch: fake.fetch });

    const error = await rejected(gh.listDevices());

    expect(error).toMatchObject({ code: "unauthorized", status: 401, detail: "The agent token is not valid." });
    expect(error.message).toContain("rejected the token");
    expect(error.message).toContain("Agents card");
  });

  it("explains a pending permission prompt, pause and denial", async () => {
    const cases = [
      [
        "The user hasn't answered the permission prompt in Ghosthands yet. Wait a moment, then call tap again.",
        "permission_pending",
        "permission prompt",
      ],
      ["The user paused all agents in Ghosthands. Wait until they resume.", "paused", "paused"],
      ["The user did not allow cron-job to control Pixel 8.", "denied", "denied permission"],
    ] as const;
    for (const [serverMessage, code, expectedText] of cases) {
      const fake = recordingFetch(() => jsonResponse({ error: serverMessage }, 409));
      const gh = new Ghosthands({ token: "gh_test", fetch: fake.fetch });
      const error = await rejected(gh.tap({ x: 10, y: 20 }));
      expect(error.code).toBe(code);
      expect(error.status).toBe(409);
      expect(error.message).toContain(expectedText);
    }
  });

  it("explains held-by-user and needs-user conflicts", async () => {
    const cases = [
      [
        "Pixel 8 is held by user while the user is using it. Wait a moment, then try again.",
        "held_by_user",
        "using this device",
      ],
      [
        "needs_user: Pair over Wi-Fi needs a click from the user in Ghosthands (wifi_pair). Ask the user to click it, then try again.",
        "needs_user",
        "click from the user",
      ],
    ] as const;
    for (const [serverMessage, code, expectedText] of cases) {
      const fake = recordingFetch(() => jsonResponse({ error: serverMessage }, 409));
      const gh = new Ghosthands({ token: "gh_test", fetch: fake.fetch });
      const error = await rejected(gh.tap({ x: 10, y: 20 }));
      expect(error.code).toBe(code);
      expect(error.status).toBe(409);
      expect(error.message).toContain(expectedText);
    }
  });

  it("saves a helper for a website scope and returns whether YOLO allowed it", async () => {
    const fake = recordingFetch(() =>
      jsonResponse({ name: "Reader", allowed: true, scope: "web:example.com", yolo: true }),
    );
    const gh = new Ghosthands({ token: "gh_test", fetch: fake.fetch });

    const saved = await gh.saveHelper({
      scope: "web:example.com",
      name: "Reader",
      about: "Reads offers on the example website.",
      code: "function read() { return null; }",
    });

    expect(saved).toEqual({ name: "Reader", allowed: true, scope: "web:example.com", yolo: true });
    expect(JSON.parse(fake.calls[0]?.body ?? "")).toEqual({
      scope: "web:example.com",
      name: "Reader",
      about: "Reads offers on the example website.",
      code: "function read() { return null; }",
    });
  });

  it("reads and saves knowledge for websites and programs by scope or browser and app ids", async () => {
    const fake = recordingFetch((call) =>
      call.url.includes("/knowledge") ? jsonResponse({ scope: "web:example.com", pages: [] }) : jsonResponse({ page: "example.com", id: "abc123" }),
    );
    const gh = new Ghosthands({ token: "gh_test", fetch: fake.fetch });

    await gh.readKnowledge({ scope: "web:example.com" });
    await gh.readKnowledge({ browser: "browser-1" });
    await gh.readKnowledge({ app: "app-1" });
    await gh.saveKnowledge({
      type: "lesson",
      text: "The menu is on the left.",
      about: "app",
      browser: "browser-1",
    });

    const readUrls = fake.calls.slice(0, 3).map((call) => new URL(call.url).searchParams);
    expect(readUrls[0]?.get("scope")).toBe("web:example.com");
    expect(readUrls[1]?.get("browser")).toBe("browser-1");
    expect(readUrls[2]?.get("app")).toBe("app-1");
    expect(readUrls[0]?.has("browser")).toBe(false);
    expect(JSON.parse(fake.calls[3]?.body ?? "")).toEqual({
      type: "lesson",
      text: "The menu is on the left.",
      about: "app",
      browser: "browser-1",
    });
  });

  it("calls rescue endpoints with their paths and bodies", async () => {
    const fake = recordingFetch((call) => {
      if (call.url.includes("/rescue/progress")) {
        return jsonResponse({ copy: { active: false, index: 0, total: 0, results: [] } });
      }
      return jsonResponse({ ok: true, message: "done" });
    });
    const gh = new Ghosthands({ token: "gh_test", fetch: fake.fetch });
    const progress = await gh.rescueProgress();
    await gh.wifiPair({ host: "192.168.1.20", pairingPort: 37099, code: "123456", connectPort: 5555 });
    await gh.rescuePullFolder({ serial: "SERIAL1", folder: "DCIM" });
    await gh.rehearsalRun({ name: "Dead screen", serial: "SERIAL1" });
    expect(progress).toMatchObject({ copy: { active: false } });
    expect(fake.calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      "GET http://127.0.0.1:47110/api/v1/rescue/progress",
      "POST http://127.0.0.1:47110/api/v1/rescue/wifi-pair",
      "POST http://127.0.0.1:47110/api/v1/rescue/pull-folder",
      "POST http://127.0.0.1:47110/api/v1/rescue/rehearsal/run",
    ]);
    expect(JSON.parse(fake.calls[1]?.body ?? "")).toEqual({
      host: "192.168.1.20",
      pairingPort: 37099,
      code: "123456",
      connectPort: 5555,
    });
    expect(JSON.parse(fake.calls[2]?.body ?? "")).toEqual({ serial: "SERIAL1", folder: "DCIM" });
  });

  it("sends every macro field for run, save and update and returns notes and macro fields", async () => {
    const steps: readonly MacroStep[] = [
      {
        kind: "tap",
        target: { role: "button", name: "Buy" },
        position: { x: 0.5, y: 0.5 },
        how: "double",
        allowPositionFallback: true,
        on: "shop",
        retries: 1,
        timeoutMs: 1000,
      },
      { kind: "swipe", from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, durationMs: 300 },
      { kind: "type", text: "Hi {{name}}", on: "phone" },
      { kind: "key", key: "enter", modifiers: { alt: true } },
      { kind: "wait", ms: 10 },
      { kind: "launch_app", package: "com.example.app" },
      { kind: "game", package: "com.example.game", moves: [{ control: "Jump", direction: { x: 0, y: -1 } }] },
      { kind: "checkpoint", text: "Done" },
      { kind: "voice", text: "Open settings" },
      { kind: "wait_for_element", target: { name: "Done", role: "text" } },
      { kind: "assert", target: { name: "Done" }, text: "Done" },
      { kind: "fill", target: { name: "Name", role: "textbox" }, text: "{{name}}" },
      { kind: "select", target: { name: "Size", role: "combobox" }, option: "Large" },
      { kind: "press", key: "Ctrl+A" },
      { kind: "scroll", direction: "down", amount: 2 },
      { kind: "open", what: "https://example.com" },
      { kind: "helper", do: "add_to_cart", when: "the cart is empty" },
      { kind: "goal", goal: "Open settings", doneWhen: "Settings is visible" },
      { kind: "go_to", place: "Settings" },
      { kind: "photo", camera: "front", lens: "5x" },
      { kind: "macro", macro: "Other macro" },
    ];
    const macro: Macro = {
      schemaVersion: 2,
      id: "macro-1",
      name: "Shop",
      about: "Buys the weekly order.",
      createdBy: "user",
      changedBy: ["user", "claude"],
      devices: [
        { id: "shop", kind: "browser", scope: "web:example.com" },
        { id: "phone", kind: "phone" },
      ],
      steps,
    };
    const fake = recordingFetch((call) => {
      if (call.url.endsWith("/run-macro")) {
        return jsonResponse({
          macroId: "macro-1",
          macroName: "Shop",
          completed: true,
          stepsRun: 21,
          totalSteps: 21,
        });
      }
      if (call.url.endsWith("/save-macro")) {
        return jsonResponse({ macro, notes: ["Your password was left out. It is a blank now."] });
      }
      return jsonResponse({ macro });
    });
    const gh = new Ghosthands({ token: "gh_test", fetch: fake.fetch });

    const runWithDevices: RunMacroRequest = {
      name: "Shop",
      devices: [{ slot: "shop", device: "saved:work" }, { slot: "phone", device: "SERIAL1", display: "main" }],
      params: { name: "Luke" },
    };
    const runWithSerial: RunMacroRequest = {
      name: "Shop",
      serial: "SERIAL1",
      display: "main",
      room: "room-1",
      device: "SERIAL1",
      params: { name: "Luke" },
    };
    await gh.runMacro(runWithDevices);
    await gh.runMacro(runWithSerial);

    const saveWithLast: SaveMacroRequest = {
      name: "Shop",
      about: "Buys the weekly order.",
      devices: [{ id: "shop", kind: "browser", scope: "web:example.com" }],
      last: { device: "browser-1", steps: 5 },
    };
    const saved = await gh.saveMacro(saveWithLast);
    const saveWithSteps: SaveMacroRequest = { name: "Shop", steps };
    await gh.saveMacro(saveWithSteps);

    const update: UpdateMacroRequest = {
      id: "macro-1",
      about: "Updated about.",
      devices: [{ id: "phone", kind: "phone" }],
    };
    const updated = await gh.updateMacro(update);

    expect(JSON.parse(fake.calls[0]?.body ?? "")).toEqual(runWithDevices);
    expect(JSON.parse(fake.calls[1]?.body ?? "")).toEqual(runWithSerial);
    expect(JSON.parse(fake.calls[2]?.body ?? "")).toEqual(saveWithLast);
    expect(JSON.parse(fake.calls[3]?.body ?? "")).toEqual(saveWithSteps);
    expect(JSON.parse(fake.calls[4]?.body ?? "")).toEqual(update);
    expect(saved.notes).toEqual(["Your password was left out. It is a blank now."]);
    expect(saved.macro.about).toBe("Buys the weekly order.");
    expect(saved.macro.devices).toEqual(macro.devices);
    expect(saved.macro.changedBy).toEqual(["user", "claude"]);
    expect(saved.macro.schemaVersion).toBe(2);
    expect(updated.macro.id).toBe("macro-1");
  });

  it("shows the server message for other errors and bad responses", async () => {
    const server = recordingFetch(() => jsonResponse({ error: "No ready Android device is connected." }, 500));
    const gh = new Ghosthands({ token: "gh_test", fetch: server.fetch });
    const serverError = await rejected(gh.listDevices());
    expect(serverError).toMatchObject({ code: "server_error", status: 500 });
    expect(serverError.message).toContain("No ready Android device is connected.");

    const notJson = recordingFetch(() => new Response("not json", { status: 200 }));
    const badClient = new Ghosthands({ token: "gh_test", fetch: notJson.fetch });
    const invalid = await rejected(badClient.listDevices());
    expect(invalid.code).toBe("invalid_response");

    const noHeaders = recordingFetch(() => new Response(new Uint8Array([1]), { status: 200 }));
    const screenshotClient = new Ghosthands({ token: "gh_test", fetch: noHeaders.fetch });
    const screenshotError = await rejected(screenshotClient.screenshot());
    expect(screenshotError.code).toBe("invalid_response");
  });
});
