import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { z } from "zod";
import type { CursorLook } from "../../../shared/cursors.js";
import type { Point } from "../../../shared/geometry.js";

/** The protocol of native/desktop-helper: one JSON object per line. The helper decides nothing, all rules are here. */
export const windowSchema = z.object({
  window: z.string(),
  pid: z.number().int(),
  exe: z.string(),
  title: z.string(),
  elevated: z.boolean(),
  minimized: z.boolean(),
  front: z.boolean(),
  width: z.number(),
  height: z.number(),
});
export type DesktopWindow = z.infer<typeof windowSchema>;

export const nodeSchema = z.object({
  key: z.string(),
  parent: z.string().nullish(),
  role: z.string(),
  name: z.string(),
  value: z.string().nullish(),
  password: z.boolean(),
  enabled: z.boolean(),
  focused: z.boolean(),
  /** Only there when it is ticked or pressed in. */
  toggled: z.enum(["on", "partly"]).nullish(),
  selected: z.boolean().nullish(),
  offscreen: z.boolean(),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  patterns: z.array(z.string()),
});
export type DesktopNode = z.infer<typeof nodeSchema>;
const checkedSchema = nodeSchema.extend({ at: z.object({ x: z.number(), y: z.number() }).nullish(), reachable: z.boolean() });
export type CheckedNode = z.infer<typeof checkedSchema>;

export type Place = Pick<DesktopWindow, "window" | "pid">;
export type HelperCode = "gone" | "not_front" | "covered" | "changed" | "blocked" | "failed";

/** The helper certainly did nothing. */
export class HelperRefused extends Error {
  constructor(
    readonly code: HelperCode,
    message: string,
  ) {
    super(message);
  }
}
/** Nobody knows whether it ran. */
export class HelperLost extends Error {}

const ANSWER_MS = 10_000;
const answerSchema = z.object({
  id: z.number().optional(),
  event: z.string().optional(),
  ok: z.boolean().optional(),
  result: z.unknown().optional(),
  code: z.enum(["gone", "not_front", "covered", "changed", "blocked", "failed"]).catch("failed").optional(),
  message: z.string().optional(),
});

interface Waiting {
  readonly timer: NodeJS.Timeout;
  resolve(value: unknown): void;
  reject(error: Error): void;
}

export interface HelperStreams {
  readonly input: Writable;
  readonly output: Readable;
  kill(): void;
}

export function startHelper(path: string): HelperStreams {
  const child = spawn(path, [], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
  child.once("error", () => child.stdout.destroy());
  return { input: child.stdin, output: child.stdout, kill: () => void child.kill() };
}

export class DesktopHelper {
  open = true;
  private lastId = 0;
  private readonly waiting = new Map<number, Waiting>();
  private readonly users = new Set<() => void>();

  constructor(private readonly streams: HelperStreams) {
    const lines = createInterface({ input: streams.output, crlfDelay: Infinity });
    lines.on("line", (line) => this.read(line));
    lines.on("close", () => this.end());
    streams.output.on("error", () => this.end());
    streams.input.on("error", () => this.end());
  }

  /** The person used the real mouse or keyboard, anywhere. */
  onUser(listener: () => void): void {
    this.users.add(listener);
  }

  async list(): Promise<DesktopWindow[]> {
    return z.object({ windows: z.array(windowSchema) }).parse(await this.ask("list")).windows;
  }

  async tree(place: Place): Promise<{ readonly nodes: DesktopNode[]; readonly cut: boolean }> {
    return z.object({ nodes: z.array(nodeSchema), cut: z.boolean() }).parse(await this.ask("tree", { ...only(place), max: 2_000 }));
  }

  async check(place: Place, key: string): Promise<CheckedNode> {
    return checkedSchema.parse(await this.ask("check", { ...only(place), key }));
  }

  async front(place: Place): Promise<void> {
    await this.ask("front", only(place));
  }

  async click(place: Place, at: Point, button: "left" | "right", count: 1 | 2): Promise<void> {
    await this.ask("click", { ...only(place), ...whole(at), button, count });
  }

  /** `by` is in pixels as on a page, down and to the right. The helper turns the wheel in notches, up and to the right. */
  async scroll(place: Place, at: Point, by: Point): Promise<void> {
    const notches = (pixels: number): number => Math.sign(pixels) * Math.max(pixels === 0 ? 0 : 1, Math.round(Math.abs(pixels) / 100));
    await this.ask("scroll", { ...only(place), ...whole(at), dx: notches(by.x), dy: -notches(by.y) });
  }

  async text(place: Place, text: string): Promise<void> {
    await this.ask("text", { ...only(place), text });
  }

  async key(place: Place, key: string, modifiers: readonly string[]): Promise<void> {
    await this.ask("key", { ...only(place), key, modifiers });
  }

  async picture(place: Place): Promise<Uint8Array> {
    return Buffer.from(z.object({ jpeg: z.string() }).parse(await this.ask("picture", { ...only(place), quality: 60 })).jpeg, "base64");
  }

  async cursor(place: Place, at: Point | undefined, label: string, color: string, look?: CursorLook): Promise<void> {
    await this.ask("cursor", {
      ...only(place),
      ...(at === undefined ? {} : whole(at)),
      label,
      color,
      ...(look === undefined ? {} : { face: look.face, hat: look.hat }),
    });
  }

  async release(): Promise<void> {
    await this.ask("release");
  }

  end(): void {
    if (!this.open) return;
    this.open = false;
    for (const { timer, reject } of this.waiting.values()) {
      clearTimeout(timer);
      reject(new HelperLost("The desktop helper stopped."));
    }
    this.waiting.clear();
    // It lets go of every key when its input ends.
    this.streams.input.end();
    setTimeout(() => this.streams.kill(), 1_000).unref();
  }

  private ask(what: string, more: Readonly<Record<string, unknown>> = {}): Promise<unknown> {
    if (!this.open) return Promise.reject(new HelperRefused("failed", "The desktop helper isn't running."));
    this.lastId += 1;
    const id = this.lastId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new HelperLost("The desktop helper didn't answer in time."));
      }, ANSWER_MS);
      this.waiting.set(id, { timer, resolve, reject });
      this.streams.input.write(`${JSON.stringify({ ...more, id, do: what })}\n`);
    });
  }

  private read(line: string): void {
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch {
      return this.end();
    }
    const message = answerSchema.safeParse(raw);
    if (!message.success) return this.end();
    const { id, event, ok, result, code, message: words } = message.data;
    if (event === "user") for (const listener of this.users) listener();
    if (id === undefined) return;
    const waiting = this.waiting.get(id);
    if (waiting === undefined) return;
    this.waiting.delete(id);
    clearTimeout(waiting.timer);
    if (ok === true) waiting.resolve(result ?? {});
    else waiting.reject(new HelperRefused(code ?? "failed", words ?? "That didn't work."));
  }
}

const only = ({ window, pid }: Place): Place => ({ window, pid });
const whole = ({ x, y }: Point): Point => ({ x: Math.round(x), y: Math.round(y) });
