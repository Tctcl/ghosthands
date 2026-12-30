import { describe, expect, it } from "vitest";
import { parseDevices } from "../../../shared/devices.js";
import { shotSize, type Point, type Size } from "../../../shared/geometry.js";
import { AndroidKey, type ScreenInput } from "../../../shared/screen.js";
import { AGENT_KEYS } from "../../agents/gestures.js";
import { deviceSizeOf, parseUiDump, type UiNode } from "../../ui-tree.js";
import { CONFORMANCE, type Rig } from "../conformance.js";
import type { Action, Observation, Session } from "../contract.js";
import { AndroidDriver, type AndroidCursorEvent, type AndroidScreen, type AndroidSession } from "./driver.js";
import { formatAndroidTarget, parseAndroidTarget, type AndroidDeps, type AndroidDisplay } from "./deps.js";
import { parseAndroidKey, scrollFromBy } from "./nodes.js";

const SERIAL = "R5CT1234567";
const VIDEO: Size = { width: 1080, height: 1920 };
const SHOT_MAX = 1280;
const PACKAGE = "com.example.app";

interface Bounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

interface PhoneNode {
  text: string;
  description: string;
  resourceId: string;
  className: string;
  packageName: string;
  clickable: boolean;
  scrollable: boolean;
  focused: boolean;
  password: boolean;
  checked: boolean | undefined;
  enabled: boolean;
  visibleToUser: boolean;
  bounds: Bounds;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function nodeXml(node: PhoneNode): string {
  const { left, top, right, bottom } = node.bounds;
  return (
    `<node index="0" text="${escapeXml(node.text)}" resource-id="${escapeXml(node.resourceId)}" ` +
    `class="${escapeXml(node.className)}" package="${escapeXml(node.packageName)}" ` +
    `content-desc="${escapeXml(node.description)}" clickable="${node.clickable}" long-clickable="false" ` +
    `scrollable="${node.scrollable}" focused="${node.focused}" checkable="${node.checked !== undefined}" ` +
    `checked="${node.checked === true}" enabled="${node.enabled}" password="${node.password}" ` +
    `visible-to-user="${node.visibleToUser}" bounds="[${left},${top}][${right},${bottom}]" />`
  );
}

function dumpXml(nodes: readonly PhoneNode[]): string {
  return `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">\n${nodes.map(nodeXml).join("\n")}\n</hierarchy>`;
}

function baseNode(more: Partial<PhoneNode> & Pick<PhoneNode, "className" | "bounds">): PhoneNode {
  return {
    text: "",
    description: "",
    resourceId: "",
    packageName: PACKAGE,
    clickable: false,
    scrollable: false,
    focused: false,
    password: false,
    checked: undefined,
    enabled: true,
    visibleToUser: true,
    ...more,
  };
}

/** A pretend phone with realistic adb and uiautomator data. */
class FakePhone implements AndroidDeps {
  readonly serial = SERIAL;
  readonly secret = "hunter2-secret";
  readonly inputs: ScreenInput[] = [];
  readonly received: string[] = [];
  readonly pressed = new Set<number>();
  online = true;
  running = true;
  shown = true;
  wakes = 0;
  video: Size = VIDEO;
  picture: Size = shotSize(VIDEO, SHOT_MAX);
  readonly order: string[] = [];
  displays: readonly AndroidDisplay[] = [];
  whilePressed: (() => void) | undefined;
  loseNext = false;
  onSleep: ((ms: number) => Promise<void> | void) | undefined;
  page = 1;
  clockTick = 0;
  buttonVersion = 0;
  focusedField: "voucher" | "password" | undefined;
  fieldText = "";
  secretText = this.secret;
  selectedAll = false;
  hidePasswordFlag = false;
  manyItems = 0;
  private time = Date.parse("2026-01-01T00:00:00Z");

  private nodes(): PhoneNode[] {
    const root = baseNode({
      className: "android.widget.FrameLayout",
      bounds: { left: 0, top: 0, right: VIDEO.width, bottom: VIDEO.height },
    });
    if (this.manyItems > 0) {
      const items = Array.from({ length: this.manyItems }, (_, index) =>
        baseNode({
          className: "android.widget.TextView",
          text: `Item ${index + 1}`,
          resourceId: `${PACKAGE}:id/item_${index + 1}`,
          bounds: { left: 20, top: 20 + index * 20, right: 1000, bottom: 20 + index * 20 + 16 },
        }),
      );
      return [root, ...items];
    }
    return [
      root,
      baseNode({
        className: "android.widget.TextView",
        text: `Page ${this.page}`,
        resourceId: `${PACKAGE}:id/title_${this.page}`,
        bounds: { left: 80, top: 80, right: 1000, bottom: 180 },
      }),
      baseNode({
        className: "android.widget.TextView",
        text: `12:${String(this.clockTick).padStart(2, "0")}`,
        resourceId: `${PACKAGE}:id/clock`,
        bounds: { left: 80, top: 200, right: 500, bottom: 270 },
      }),
      baseNode({
        className: "android.widget.Button",
        text: "Check out",
        resourceId: `${PACKAGE}:id/checkout${this.buttonVersion === 0 ? "" : `_${this.buttonVersion}`}`,
        clickable: true,
        bounds: { left: 80, top: 900, right: 1000, bottom: 1100 },
      }),
      baseNode({
        className: "android.widget.EditText",
        description: "Voucher",
        resourceId: `${PACKAGE}:id/voucher`,
        text: this.fieldText,
        clickable: true,
        focused: this.focusedField === "voucher",
        bounds: { left: 80, top: 560, right: 1000, bottom: 720 },
      }),
      baseNode({
        className: "android.widget.EditText",
        description: "Password",
        resourceId: `${PACKAGE}:id/password`,
        text: this.secretText,
        clickable: true,
        focused: this.focusedField === "password",
        password: !this.hidePasswordFlag,
        bounds: { left: 80, top: 740, right: 1000, bottom: 880 },
      }),
      baseNode({
        className: "android.widget.Button",
        text: "Next page",
        resourceId: `${PACKAGE}:id/next`,
        clickable: true,
        bounds: { left: 80, top: 1150, right: 1000, bottom: 1300 },
      }),
    ];
  }

  replaceButton(): void {
    this.buttonVersion += 1;
  }

  tickClock(): void {
    this.clockTick = (this.clockTick + 1) % 60;
  }

  async listDevices(): Promise<readonly ReturnType<typeof parseDevices>[number][]> {
    if (!this.online) {
      this.online = true;
      this.pressed.clear();
    }
    return parseDevices(`List of devices attached\n${this.serial}\tdevice model:Pixel_8\n`);
  }

  listDisplays(): readonly AndroidDisplay[] {
    return this.displays;
  }

  async readUiTree(): Promise<{ readonly size: Size; readonly deviceSize: Size; readonly nodes: readonly UiNode[] }> {
    if (!this.online) throw new Error("The phone is disconnected.");
    this.order.push("read");
    const nodes = parseUiDump(dumpXml(this.nodes()));
    return {
      size: this.picture,
      deviceSize: deviceSizeOf(nodes) ?? VIDEO,
      nodes,
    };
  }

  screenSize(): Size | undefined {
    return this.online ? this.video : undefined;
  }

  wake(): void {
    this.wakes += 1;
    this.order.push("wake");
  }

  isShown(): boolean {
    return this.shown;
  }

  pictureSize(): Size {
    return this.picture;
  }

  sendInput(_serial: string, _display: string, input: ScreenInput): void {
    if (!this.online) throw new Error("The phone is disconnected.");
    this.inputs.push(input);
    switch (input.kind) {
      case "touch": {
        const pointerId = input.pointerId ?? -1;
        if (input.action === "down") {
          this.received.push(`touch down ${input.x},${input.y}`);
          this.pressed.add(pointerId);
          this.pressAt(input.x, input.y);
          const callback = this.whilePressed;
          this.whilePressed = undefined;
          callback?.();
        } else if (input.action === "up") {
          this.pressed.delete(pointerId);
        }
        break;
      }
      case "key":
        this.received.push(`key ${input.keycode}${input.ctrl ? " ctrl" : ""}`);
        this.key(input.keycode, input.ctrl);
        break;
      case "text":
        this.received.push(`text ${[...input.text].length}`);
        this.type(input.text);
        break;
      case "scroll":
        this.received.push(`scroll ${input.dx},${input.dy}`);
        break;
      case "clipboard":
        this.received.push(`clipboard ${input.action}`);
        break;
      default:
        this.received.push(input.kind);
    }
    if (this.loseNext) {
      this.loseNext = false;
      this.online = false;
      throw new Error("The phone is disconnected.");
    }
  }

  pasteText(_serial: string, _display: string, text: string): void {
    if (!this.online) throw new Error("The phone is disconnected.");
    this.received.push(`paste ${[...text].length}`);
    this.type(text);
  }

  async takePicture(): Promise<Uint8Array> {
    if (!this.online) throw new Error("The phone is disconnected.");
    return new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  }

  readonly sleeps: number[] = [];

  async sleep(ms: number): Promise<void> {
    this.sleeps.push(ms);
    this.time += ms;
    await this.onSleep?.(ms);
  }

  now(): Date {
    return new Date(this.time);
  }

  private pressAt(x: number, y: number): void {
    const hit = this.nodes().find(
      (node) =>
        node.clickable &&
        x >= node.bounds.left &&
        x <= node.bounds.right &&
        y >= node.bounds.top &&
        y <= node.bounds.bottom,
    );
    if (hit === undefined) return;
    if (hit.resourceId === `${PACKAGE}:id/next`) {
      this.page = this.page === 1 ? 2 : 1;
      return;
    }
    if (hit.resourceId === `${PACKAGE}:id/voucher`) {
      this.focusedField = "voucher";
      this.selectedAll = false;
      return;
    }
    if (hit.resourceId === `${PACKAGE}:id/password`) {
      this.focusedField = "password";
      this.selectedAll = false;
    }
  }

  private key(keycode: number, ctrl: boolean): void {
    if (keycode === AndroidKey.a && ctrl) {
      this.selectedAll = true;
      return;
    }
    if (keycode === AndroidKey.del) {
      if (this.selectedAll && this.focusedField !== undefined) {
        if (this.focusedField === "voucher") this.fieldText = "";
        else this.secretText = "";
      }
      this.selectedAll = false;
      return;
    }
    if (keycode === AndroidKey.enter && this.focusedField !== undefined) {
      this.type("\n");
    }
  }

  private type(text: string): void {
    if (this.focusedField === "voucher") this.fieldText += text;
    else if (this.focusedField === "password") this.secretText += text;
  }
}

function makeRig(phone: FakePhone): Rig {
  const driver = new AndroidDriver(phone);
  return {
    driver,
    target: phone.serial,
    button: "Check out",
    field: "Voucher",
    secretField: "Password",
    secret: phone.secret,
    link: "Next page",
    replaceButton: () => phone.replaceButton(),
    changeElsewhere: () => phone.tickClock(),
    loseConnectionAfterInput: () => {
      phone.loseNext = true;
    },
    whilePressed: (callback) => {
      phone.whilePressed = callback;
    },
    received: () => phone.received,
    pressed: () => phone.pressed.size,
    running: () => phone.running,
  };
}

const never = (): AbortSignal => new AbortController().signal;

async function openDirect(phone: FakePhone): Promise<{ readonly session: Session; readonly target: string }> {
  const driver = new AndroidDriver(phone);
  const target = phone.serial;
  return { session: await driver.open(target, "attach", never()), target };
}

async function observe(session: Session): Promise<Observation> {
  return session.observe({}, never());
}

function named(seen: Observation, name: string) {
  const element = seen.elements.find((other) => other.name === name);
  if (element === undefined) throw new Error(`"${name}" is not in the observation.`);
  return element;
}

async function act(session: Session, stateId: string, actions: readonly Action[]): Promise<Awaited<ReturnType<Session["act"]>>> {
  return session.act({ stateId, actions, onStep: async () => undefined }, never());
}

describe("the driver contract, Android", () => {
  it.each(CONFORMANCE)("$name", async ({ run }) => {
    const phone = new FakePhone();
    await expect(run(makeRig(phone))).resolves.toBeUndefined();
  });
});

describe("Android targets", () => {
  it("uses the serial for the main screen and serial|display for another", () => {
    expect(formatAndroidTarget(SERIAL)).toBe(SERIAL);
    expect(formatAndroidTarget(SERIAL, "main")).toBe(SERIAL);
    expect(formatAndroidTarget(SERIAL, "display-1")).toBe(`${SERIAL}|display-1`);
    expect(parseAndroidTarget(SERIAL)).toEqual({ serial: SERIAL, display: "main" });
    expect(parseAndroidTarget(`${SERIAL}|display-1`)).toEqual({ serial: SERIAL, display: "display-1" });
    expect(parseAndroidTarget("|display-1")).toBeUndefined();
    expect(parseAndroidTarget("")).toBeUndefined();
  });

  it("lists ready phones and their extra displays", async () => {
    const phone = new FakePhone();
    phone.displays = [{ display: "display-1", label: "HDMI" }];
    const driver = new AndroidDriver(phone);
    await expect(driver.discover()).resolves.toEqual([
      { id: SERIAL, name: "Pixel 8", running: true },
      { id: `${SERIAL}|display-1`, name: "Pixel 8 HDMI", running: true },
    ]);
  });
});

describe("Android looking", () => {
  it("shows elements, scope and changes, and never a password value", async () => {
    const phone = new FakePhone();
    const { session } = await openDirect(phone);
    const first = await observe(session);
    expect(first.scope).toBe(PACKAGE);
    expect(first.text).not.toContain(phone.secret);
    const secret = named(first, "Password");
    expect(secret.secret).toBe(true);
    expect(secret.value).toBeUndefined();
    const button = named(first, "Check out");

    phone.tickClock();
    const second = await session.observe({ since: first.stateId }, never());
    expect(second.since).toBe(first.stateId);
    expect(second.text).not.toContain(phone.secret);
    const reread = await observe(session);
    expect(named(reread, "Check out").ref).toBe(button.ref);
  });

  it("cuts long lists like fullText and keeps numbers stable", async () => {
    const phone = new FakePhone();
    phone.manyItems = 80;
    const { session } = await openDirect(phone);
    const short = await observe(session);
    expect(short.elements).toHaveLength(60);
    expect(short.text).toContain("20 more");
    const firstRef = short.elements[0]?.ref;
    const all = await session.observe({ all: true }, never());
    expect(all.elements).toHaveLength(80);
    expect(all.elements[0]?.ref).toBe(firstRef);
    const unchanged = await session.observe({ all: true, since: all.stateId }, never());
    expect(unchanged.text).toContain("Nothing changed.");
    const again = await observe(session);
    expect(again.elements[0]?.ref).toBe(firstRef);
  });

  it("returns a picture on request, unless a secret value is visible", async () => {
    const phone = new FakePhone();
    const { session } = await openDirect(phone);
    const shot = await session.observe({ picture: true }, never());
    expect(shot.picture?.type).toBe("image/jpeg");
    expect(shot.picture?.data.length).toBeGreaterThan(0);

    phone.hidePasswordFlag = true;
    const exposed = await session.observe({ picture: true }, never());
    expect(exposed.picture).toBeUndefined();
    expect(exposed.events?.[0]).toContain("secret field");
    expect(exposed.text).not.toContain(phone.secret);
    expect(JSON.stringify(exposed)).not.toContain(phone.secret);
  });
});

describe("Android acting", () => {
  it("fills a field, presses keys, scrolls, goes back and uses positions", async () => {
    const phone = new FakePhone();
    const { session } = await openDirect(phone);
    const seen = await observe(session);
    const shot = shotSize(VIDEO, SHOT_MAX);
    const voucher = named(seen, "Voucher");
    const filled = await act(session, seen.stateId, [{ do: "fill", element: voucher.ref, text: "HELLO\nWORLD" }]);
    expect(filled.steps.map((step) => step.outcome)).toEqual(["done"]);
    expect(phone.fieldText).toBe("HELLO\nWORLD");
    expect(phone.pressed.size).toBe(0);

    const afterFill = await observe(session);
    const pressed = await act(session, afterFill.stateId, [
      { do: "press", key: "Enter" },
      { do: "scroll", by: { x: 0, y: 900 } },
      { do: "back" },
    ]);
    expect(pressed.steps.map((step) => step.outcome)).toEqual(["done", "done", "done"]);
    expect(phone.inputs).toContainEqual({ kind: "key", keycode: AndroidKey.enter, ctrl: false });
    expect(phone.inputs).toContainEqual({ kind: "key", keycode: AndroidKey.back, ctrl: false });

    const afterKeys = await observe(session);
    const point = { x: Math.round(shot.width / 2), y: 100 };
    const positional = await act(session, afterKeys.stateId, [
      { do: "click_at", at: point },
      { do: "drag_at", from: point, to: { x: point.x + 100, y: point.y + 200 } },
    ]);
    expect(positional.steps.map((step) => step.outcome)).toEqual(["done", "done"]);
    expect(phone.pressed.size).toBe(0);
    expect(phone.inputs.filter((input) => input.kind === "touch").map((input) => (input.kind === "touch" ? input.action : ""))).toContain("move");
  });

  it("pastes text that is not plain ASCII", async () => {
    const phone = new FakePhone();
    const { session } = await openDirect(phone);
    const seen = await observe(session);
    const voucher = named(seen, "Voucher");
    const result = await act(session, seen.stateId, [{ do: "fill", element: voucher.ref, text: "héllo" }]);
    expect(result.steps.map((step) => step.outcome)).toEqual(["done"]);
    expect(phone.fieldText).toBe("héllo");
    expect(phone.received).toContain("paste 5");
  });

  it("lifts a finger when the signal is aborted during a swipe", async () => {
    const phone = new FakePhone();
    const { session } = await openDirect(phone);
    const seen = await observe(session);
    const controller = new AbortController();
    let slept = false;
    phone.onSleep = () => {
      if (slept) return;
      slept = true;
      controller.abort();
    };
    const result = await session.act(
      {
        stateId: seen.stateId,
        actions: [{ do: "drag_at", from: { x: 100, y: 100 }, to: { x: 400, y: 500 } }],
        onStep: async () => undefined,
      },
      controller.signal,
    );
    expect(result.steps.at(-1)?.outcome).toBe("unknown");
    expect(phone.pressed.size).toBe(0);
    expect(phone.inputs.filter((input) => input.kind === "touch").map((input) => (input.kind === "touch" ? input.action : ""))).toEqual(["down", "up"]);
  });

  it("lifts a finger when releaseAll is called during a swipe", async () => {
    const phone = new FakePhone();
    const { session } = await openDirect(phone);
    const seen = await observe(session);
    let released = false;
    phone.onSleep = async () => {
      if (released) return;
      released = true;
      await session.releaseAll();
    };
    const result = await act(session, seen.stateId, [{ do: "drag_at", from: { x: 100, y: 100 }, to: { x: 400, y: 500 } }]);
    expect(result.steps.at(-1)?.outcome).toBe("unknown");
    expect(phone.pressed.size).toBe(0);
    expect(phone.inputs.filter((input) => input.kind === "touch" && input.action === "up")).toHaveLength(1);
  });

  it("waits for text and reports when it doesn't come", async () => {
    const phone = new FakePhone();
    const { session } = await openDirect(phone);
    const seen = await observe(session);
    const found = await act(session, seen.stateId, [{ do: "wait_for", text: "Page 1", timeoutMs: 100 }]);
    expect(found.steps.map((step) => step.outcome)).toEqual(["done"]);
    const missing = await act(session, seen.stateId, [{ do: "wait_for", text: "Never there", timeoutMs: 50 }]);
    expect(missing.steps.map((step) => step.outcome)).toEqual(["failed"]);
  });
});

async function directSession(phone: FakePhone): Promise<AndroidSession> {
  const driver = new AndroidDriver(phone);
  return driver.openSession(phone.serial, "main");
}

describe("Android driver additions", () => {
  it("long presses with how on click and directly, with the pointer id and duration", async () => {
    const phone = new FakePhone();
    const session = await directSession(phone);
    const cursors: AndroidCursorEvent[] = [];
    await session.longPressAt({ x: 360, y: 640 }, 250, { pointerId: 4, cursor: (event) => { cursors.push(event); } });
    expect(phone.inputs.filter((input) => input.kind === "touch")).toEqual([
      { kind: "touch", action: "down", x: 540, y: 960, pointerId: 4 },
      { kind: "touch", action: "up", x: 540, y: 960, pointerId: 4 },
    ]);
    expect(phone.sleeps.slice(0, 3)).toEqual([100, 100, 50]);
    expect(cursors).toEqual([{ kind: "long_press", points: [{ x: 540, y: 960 }], durationMs: 250 }]);

    const byContract = new FakePhone();
    const { session: opened } = await openDirect(byContract);
    const seen = await observe(opened);
    const button = named(seen, "Check out");
    const result = await act(opened, seen.stateId, [{ do: "click", element: button.ref, how: "long", holdMs: 120 }]);
    expect(result.steps.map((step) => step.outcome)).toEqual(["done"]);
    expect(byContract.inputs.filter((input) => input.kind === "touch").map((input) => (input.kind === "touch" ? input.action : ""))).toEqual([
      "down",
      "up",
    ]);
    expect(byContract.sleeps).toContain(100);
  });

  it("refuses right and double clicks and keeps one pointer id per agent", async () => {
    const phone = new FakePhone();
    const session = await directSession(phone);
    await session.tapAt({ x: 360, y: 640 }, { pointerId: 3 });
    await session.tapAt({ x: 100, y: 100 }, { pointerId: 5 });
    const touches = phone.inputs.filter((input) => input.kind === "touch");
    expect(touches.map((input) => (input.kind === "touch" ? input.pointerId : -1))).toEqual([3, 3, 5, 5]);
    expect(phone.wakes).toBe(0);

    const { session: opened } = await openDirect(new FakePhone());
    const seen = await observe(opened);
    const button = named(seen, "Check out");
    const refused = await act(opened, seen.stateId, [{ do: "click", element: button.ref, how: "right" }]);
    expect(refused.steps).toEqual([
      { outcome: "refused", message: "The phone has no right click or double click. Tap twice instead." },
    ]);
  });

  it("refuses a screen that isn't shown and always lifts a finger", async () => {
    const phone = new FakePhone();
    const session = await directSession(phone);
    phone.shown = false;
    const before = phone.inputs.length;
    await expect(session.tapAt({ x: 360, y: 640 }, { pointerId: 3 })).rejects.toThrow(/isn't shown in the Ghosthands window/);
    expect(phone.inputs.length).toBe(before);

    phone.shown = true;
    let paused = false;
    phone.onSleep = () => {
      paused = true;
    };
    await expect(
      session.tapAt(
        { x: 360, y: 640 },
        {
          pointerId: 9,
          check: () => {
            if (paused) throw new Error("paused");
          },
        },
      ),
    ).rejects.toThrow("paused");
    expect(
      phone.inputs
        .filter((input) => input.kind === "touch")
        .map((input) => (input.kind === "touch" ? [input.action, input.pointerId] : [])),
    ).toEqual([
      ["down", 9],
      ["up", 9],
    ]);
  });

  it("looks up elements by text, id, description and class, keeps picture pixels and hides secrets", async () => {
    const phone = new FakePhone();
    const session = await directSession(phone);
    const tree = await session.readTree();
    expect(tree.size).toEqual({ width: 720, height: 1280 });
    expect(tree.text).not.toContain(phone.secret);
    expect(JSON.stringify(tree.elements)).not.toContain(phone.secret);
    expect(JSON.stringify(tree.listed)).not.toContain(phone.secret);

    const byText = await session.findElements({ text: "Check out" });
    expect(byText.tree.size).toEqual({ width: 720, height: 1280 });
    expect(byText.elements[0]).toMatchObject({
      text: "Check out",
      id: `${PACKAGE}:id/checkout`,
      class: "android.widget.Button",
      center: { x: 360, y: 667 },
      flags: ["clickable"],
    });
    expect((await session.findElements({ resourceId: "checkout" })).elements).toHaveLength(1);
    expect((await session.findElements({ description: "Voucher" })).elements).toHaveLength(1);
    expect((await session.findElements({ className: "android.widget.Button" })).elements).toHaveLength(2);
    expect((await session.findElements({ text: phone.secret })).elements).toEqual([]);
  });

  it("types into the focused field, clears it, pastes other text and runs the cursor and way callbacks", async () => {
    const phone = new FakePhone();
    const session = await directSession(phone);
    const cursors: AndroidCursorEvent[] = [];
    const recorded: string[] = [];
    await session.typeFocused("a\nb", { pointerId: 2, cursor: (event) => { cursors.push(event); }, way: { afterType: (text) => { recorded.push(text); } } });
    expect(phone.inputs).toEqual([
      { kind: "text", text: "a" },
      { kind: "key", keycode: AndroidKey.enter, ctrl: false },
      { kind: "text", text: "b" },
    ]);
    expect(cursors[0]).toEqual({ kind: "text", points: [], durationMs: 0, label: "typing 3 characters" });
    expect(recorded).toEqual(["a\nb"]);

    phone.inputs.length = 0;
    phone.received.length = 0;
    await session.typeFocused("héllo 😀", { pointerId: 2 });
    expect(phone.inputs).toEqual([]);
    expect(phone.received).toContain("paste 7");

    phone.inputs.length = 0;
    cursors.length = 0;
    await session.clearFocused({ pointerId: 2, cursor: (event) => { cursors.push(event); } });
    expect(phone.inputs).toEqual([
      { kind: "key", keycode: AndroidKey.a, ctrl: true },
      { kind: "key", keycode: AndroidKey.del, ctrl: false },
    ]);
    expect(cursors[0]).toEqual({ kind: "key", points: [], durationMs: 0, label: "clear text" });
  });

  it("wakes once before the first read of a batch, and direct hub calls do not wake", async () => {
    const phone = new FakePhone();
    const { session } = await openDirect(phone);
    const seen = await observe(session);
    const button = named(seen, "Check out");
    phone.order.length = 0;
    phone.wakes = 0;
    const result = await act(session, seen.stateId, [
      { do: "click", element: button.ref },
      { do: "click", element: button.ref },
    ]);
    expect(result.steps.map((step) => step.outcome)).toEqual(["done", "done"]);
    expect(phone.wakes).toBe(1);
    expect(phone.order[0]).toBe("wake");
    expect(phone.order.slice(1)).toContain("read");
    expect(phone.order.indexOf("wake")).toBeLessThan(phone.order.indexOf("read"));

    const hubPhone = new FakePhone();
    const hubSession = await directSession(hubPhone);
    await hubSession.tapAt({ x: 360, y: 640 }, { pointerId: 1 });
    await hubSession.longPressAt({ x: 360, y: 640 }, 100, { pointerId: 1 });
    await hubSession.swipeAt({ x: 0, y: 0 }, { x: 100, y: 100 }, 32, { pointerId: 1 });
    await hubSession.typeFocused("hi");
    await hubSession.clearFocused();
    await hubSession.pressKey("back");
    expect(hubPhone.wakes).toBe(0);
  });

  it("takes video points exactly at the edge and in the middle of an uneven screen", async () => {
    const phone = new FakePhone();
    phone.video = { width: 1080, height: 2340 };
    phone.picture = shotSize(phone.video, 1000);
    const session = await directSession(phone);
    const edge = { x: 1079, y: 2339 };
    const middle = { x: 540, y: 1170 };
    await session.tapVideoAt(edge, { pointerId: 2 });
    await session.tapVideoAt(middle, { pointerId: 2 });
    await session.swipeVideoAt(edge, middle, 32, { pointerId: 2 });
    const touches = phone.inputs.filter((input) => input.kind === "touch");
    expect(touches.slice(0, 2)).toEqual([
      { kind: "touch", action: "down", x: 1079, y: 2339, pointerId: 2 },
      { kind: "touch", action: "up", x: 1079, y: 2339, pointerId: 2 },
    ]);
    expect(touches.slice(2, 4)).toEqual([
      { kind: "touch", action: "down", x: 540, y: 1170, pointerId: 2 },
      { kind: "touch", action: "up", x: 540, y: 1170, pointerId: 2 },
    ]);
    expect(touches.slice(4).map((input) => (input.kind === "touch" ? [input.action, input.x, input.y] : []))).toEqual([
      ["down", 1079, 2339],
      ["move", 810, 1755],
      ["up", 540, 1170],
    ]);
  });

  it("lifts a finger that is down when the session is closed", async () => {
    const phone = new FakePhone();
    const session = await directSession(phone);
    phone.onSleep = async () => {
      await session.close();
    };
    await expect(session.tapVideoAt({ x: 360, y: 640 }, { pointerId: 3 })).rejects.toThrow("Stopped.");
    expect(phone.pressed.size).toBe(0);
    expect(
      phone.inputs
        .filter((input) => input.kind === "touch")
        .map((input) => (input.kind === "touch" ? [input.action, input.x, input.y, input.pointerId] : [])),
    ).toEqual([
      ["down", 360, 640, 3],
      ["up", 360, 640, 3],
    ]);
  });

  it("calls the map, way and cursor callbacks with video pixels and lifts on a stopped gesture", async () => {
    const phone = new FakePhone();
    const session = await directSession(phone);
    let saw: AndroidScreen | undefined;
    const tree = await session.readTree({ map: { saw: (screen) => { saw = screen; } } });
    expect(saw?.size).toEqual({ width: 1080, height: 1920 });
    const screen: AndroidScreen = { nodes: tree.nodes, size: tree.deviceSize };
    const mapEvents: string[] = [];
    let mapTap: { readonly screen: AndroidScreen | undefined; readonly point: Point } | undefined;
    let wayTap: { readonly screen: AndroidScreen | undefined; readonly point: Point } | undefined;
    const cursors: AndroidCursorEvent[] = [];
    await session.tapAt(
      { x: 360, y: 640 },
      {
        pointerId: 2,
        label: "go",
        screen,
        cursor: (event) => { cursors.push(event); },
        map: { beforeTap: (atScreen, point) => { mapTap = { screen: atScreen, point }; } },
        way: { tap: (atScreen, point) => { wayTap = { screen: atScreen, point }; } },
      },
    );
    expect(mapTap).toEqual({ screen, point: { x: 540, y: 960 } });
    expect(wayTap).toEqual({ screen, point: { x: 540, y: 960 } });
    expect(cursors).toContainEqual({ kind: "tap", points: [{ x: 540, y: 960 }], durationMs: 0, label: "go" });

    await session.swipeAt(
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      32,
      { pointerId: 2, map: { scrolled: () => mapEvents.push("scrolled") } },
    );
    await session.pressKey("back", {
      pointerId: 2,
      map: { beforeBack: () => { mapEvents.push("back"); } },
      way: { afterKey: (key) => { mapEvents.push(`key:${key}`); } },
    });
    await session.pressKey("enter", { pointerId: 2, map: { interrupt: () => { mapEvents.push("interrupt"); } } });
    expect(mapEvents).toEqual(["scrolled", "back", "key:back", "interrupt"]);
    expect(phone.inputs.filter((input) => input.kind === "key").map((input) => (input.kind === "key" ? input.keycode : -1))).toEqual([
      AndroidKey.back,
      AndroidKey.enter,
    ]);

    let stop = false;
    phone.onSleep = (ms) => {
      if (ms > 0) stop = true;
    };
    const start = phone.inputs.length;
    await expect(
      session.swipeAt(
        { x: 0, y: 0 },
        { x: 100, y: 100 },
        32,
        {
          pointerId: 8,
          check: () => {
            if (stop) throw new Error("paused");
          },
        },
      ),
    ).rejects.toThrow("paused");
    const touches = phone.inputs.slice(start).filter((input) => input.kind === "touch");
    expect(touches.map((input) => (input.kind === "touch" ? [input.action, input.pointerId] : []))).toEqual([
      ["down", 8],
      ["up", 8],
    ]);
  });
});

describe("Android pure helpers", () => {
  it("maps keys and scroll vectors", () => {
    expect(parseAndroidKey("Enter")).toBe(AGENT_KEYS.enter);
    expect(parseAndroidKey("Esc")).toBe(AGENT_KEYS.escape);
    expect(parseAndroidKey("nope")).toBeUndefined();
    expect(scrollFromBy({ x: 0, y: 900 }, { width: 720, height: 1280 })).toEqual({ direction: "down", amount: "page" });
    expect(scrollFromBy({ x: 0, y: -100 }, { width: 720, height: 1280 })).toEqual({ direction: "up", amount: "small" });
    expect(scrollFromBy({ x: 200, y: 0 }, { width: 720, height: 1280 })).toEqual({ direction: "right", amount: "small" });
  });
});
