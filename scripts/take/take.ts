import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ensureRunId, takeEnabled, takeRoot } from "./env.ts";
import { probeMediaSync } from "./media.ts";
import {
  folderNameFor,
  MAX_MEDIA_PER_SCENE,
  MAX_SCENES,
  safeFileName,
  safeFolderArea,
  safeSegment,
  scrubText,
  takeSchema,
  type MediaFile,
  type SceneKind,
  type TakeFile,
  type TakeScene,
  type ValueFile,
} from "./schema.ts";
import type { ClipResult } from "./sources.ts";

export { browserPage, phoneScreen, videoFile, windowRecording as window } from "./sources.ts";
export type {
  BrowserPageOptions,
  BrowserPageTarget,
  CdpEventLike,
  CdpPageConnection,
  ClipResult,
  FfmpegProcess,
  MediaTools,
  PhoneScreenOptions,
  Source,
  VideoFileOptions,
  WindowOptions,
} from "./sources.ts";

export interface TakeOptions {
  readonly title: string;
  readonly area: string;
  readonly device?: string;
}

export interface SceneOptions {
  readonly detail?: string;
  readonly kind?: SceneKind;
  readonly ok?: boolean;
}

export interface MediaOptions {
  readonly label?: string;
  readonly crop?: readonly [number, number, number, number];
  readonly turn?: number;
}

export interface CompareOptions {
  readonly before?: MediaOptions;
  readonly after?: MediaOptions;
}

export type PictureInput = string | Uint8Array;
export type MediaInput = PictureInput | ClipResult;
export type ClipInput = ClipResult | string | undefined;

export interface Scene {
  readonly id: string;
  picture(input: PictureInput, options?: MediaOptions): void;
  clip(input: ClipInput, options?: MediaOptions): void;
  compare(before: MediaInput, after: MediaInput, options?: CompareOptions): void;
  number(label: string, before: number, after: number, unit: string): void;
  fail(ok?: boolean): void;
}

export interface Take {
  readonly folder: string | undefined;
  scene(id: string, caption: string, options?: SceneOptions): Scene;
  picture(scene: Scene | string, input: PictureInput, options?: MediaOptions): void;
  clip(scene: Scene | string, input: ClipInput, options?: MediaOptions): void;
  compare(
    sceneOrBefore: Scene | string | MediaInput,
    beforeOrAfter: MediaInput | CompareOptions,
    afterOrOptions?: MediaInput | CompareOptions,
    options?: CompareOptions,
  ): void;
  number(
    sceneOrLabel: Scene | string,
    labelOrBefore: string | number,
    beforeOrAfter?: number,
    afterOrUnit?: number | string,
    unit?: string,
  ): void;
  checks(passed: number, failed: number): void;
  finish(): string | undefined;
}

const SCENE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export function takeCommit(): string {
  return gitCommit();
}

function gitCommit(): string {
  try {
    const commit = execFileSync("git", ["-C", REPO_ROOT, "rev-parse", "--short", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5_000,
    }).trim();
    return commit === "" ? "unknown" : commit.slice(0, 64);
  } catch {
    return "unknown";
  }
}

function isClipResult(value: unknown): value is ClipResult {
  if (typeof value !== "object" || value === null || value instanceof Uint8Array) return false;
  const record = value as Readonly<Record<string, unknown>>;
  return typeof record["file"] === "string" && typeof record["seconds"] === "number";
}

function imageExtension(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "gif";
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return "webp";
  return "jpg";
}

function cloneIdle(idle: readonly (readonly [number, number])[] | undefined): [number, number][] | undefined {
  if (idle === undefined || idle.length === 0) return undefined;
  const clean: [number, number][] = [];
  for (const interval of idle) {
    const start = interval[0];
    const end = interval[1];
    if (typeof start === "number" && typeof end === "number" && Number.isFinite(start) && Number.isFinite(end) && end > start) {
      clean.push([start, end]);
    }
  }
  return clean.length === 0 ? undefined : clean;
}

function mediaFields(options: MediaOptions | undefined): Pick<MediaFile, "label" | "crop" | "turn"> {
  const fields: { label?: string; crop?: [number, number, number, number]; turn?: number } = {};
  if (options?.label !== undefined) {
    const label = scrubText(options.label);
    if (label !== "") fields.label = label;
  }
  if (options?.crop !== undefined) {
    const [left, top, width, height] = options.crop;
    fields.crop = [left, top, width, height];
  }
  if (options?.turn !== undefined) fields.turn = options.turn;
  return fields;
}

interface SceneState {
  readonly id: string;
  caption: string;
  detail: string | undefined;
  requestedKind: SceneKind | undefined;
  kind: SceneKind;
  media: MediaFile[];
  values: ValueFile[] | undefined;
  ok: boolean;
}

function sceneFile(state: SceneState): TakeScene {
  return {
    id: state.id,
    caption: state.caption,
    kind: state.kind,
    media: state.media,
    ok: state.ok,
    ...(state.detail === undefined ? {} : { detail: state.detail }),
    ...(state.values === undefined ? {} : { values: state.values }),
  };
}

export function writeTakeJson(folder: string, data: TakeFile): void {
  const validated = takeSchema.parse(data);
  const base = resolve(folder);
  const target = resolve(base, "take.json");
  if (target !== join(base, "take.json")) throw new Error("take.json must stay inside the take folder.");
  const temporary = join(base, `.take-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`);
  writeFileSync(temporary, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
  try {
    renameSync(temporary, target);
  } catch (error) {
    try {
      rmSync(temporary, { force: true });
    } catch {
      // Nothing more to clean.
    }
    throw error;
  }
}

function inactiveScene(id: string): Scene {
  return {
    id,
    picture: () => undefined,
    clip: () => undefined,
    compare: () => undefined,
    number: () => undefined,
    fail: () => undefined,
  };
}

function inactiveTake(): Take {
  return {
    folder: undefined,
    scene: (id) => inactiveScene(id),
    picture: () => undefined,
    clip: () => undefined,
    compare: () => undefined,
    number: () => undefined,
    checks: () => undefined,
    finish: () => undefined,
  };
}

export function startTake(takeOptions: TakeOptions): Take {
  if (!takeEnabled()) return inactiveTake();
  const root = takeRoot();
  if (root === undefined) return inactiveTake();

  const title = scrubText(takeOptions.title);
  if (title === "") throw new Error("A take needs a title.");
  const area = safeFolderArea(scrubText(takeOptions.area));
  const device = takeOptions.device === undefined ? undefined : scrubText(takeOptions.device);
  const startedAt = new Date();
  const commit = gitCommit();
  const runId = ensureRunId();

  const absoluteRoot = resolve(root);
  mkdirSync(absoluteRoot, { recursive: true });
  const baseName = folderNameFor(startedAt, area);
  let folder = "";
  for (let copy = 1; ; copy += 1) {
    const candidate = resolve(absoluteRoot, copy === 1 ? baseName : `${baseName}-${copy}`);
    if (!candidate.startsWith(absoluteRoot + sep)) throw new Error("The take folder must stay inside GHOSTHANDS_TAKE.");
    try {
      mkdirSync(candidate);
      folder = candidate;
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  if (runId !== undefined) writeFileSync(join(folder, ".take-run"), `${runId}\n`, "utf8");

  const states: SceneState[] = [];
  const byId = new Map<string, SceneState>();
  const handleToState = new WeakMap<object, SceneState>();
  let checks: { passed: number; failed: number } | undefined;

  const document = (): TakeFile => ({
    version: 1,
    title,
    area,
    startedAt: startedAt.toISOString(),
    commit,
    ...(runId === undefined ? {} : { run: runId }),
    ...(device === undefined || device === "" ? {} : { device }),
    scenes: states.map(sceneFile),
    ...(checks === undefined ? {} : { checks }),
  });

  const persist = (): void => {
    writeTakeJson(folder, document());
  };

  const insideFolder = (name: string): string => {
    const target = resolve(folder, name);
    if (target !== join(folder, name) || !target.startsWith(folder + sep)) throw new Error("A media file must stay inside the take folder.");
    return target;
  };

  const uniqueMediaName = (desired: string): string => {
    const safe = safeFileName(desired, "media", "bin");
    const dot = safe.lastIndexOf(".");
    const stem = dot > 0 ? safe.slice(0, dot) : safe;
    const extension = dot > 0 ? safe.slice(dot) : "";
    let candidate = safe;
    for (let copy = 2; existsSync(insideFolder(candidate)); copy += 1) candidate = `${stem}-${copy}${extension}`;
    return candidate;
  };

  const resolveScene = (reference: Scene | string | undefined): SceneState => {
    if (reference === undefined) {
      const last = states.at(-1);
      if (last === undefined) throw new Error("Create a scene with take.scene(id, caption) first.");
      return last;
    }
    if (typeof reference === "string") {
      const found = byId.get(reference);
      if (found === undefined) throw new Error(`There is no scene called ${reference}.`);
      return found;
    }
    const found = handleToState.get(reference);
    if (found === undefined) throw new Error("That scene belongs to another take.");
    return found;
  };

  const preparePicture = (state: SceneState, input: PictureInput, options: MediaOptions | undefined): MediaFile | undefined => {
    if (typeof input === "string") {
      if (!existsSync(input) || !statSync(input).isFile()) {
        console.warn(`take: skipped missing picture ${safeFileName(input, "picture", "jpg")}`);
        return undefined;
      }
      const name = uniqueMediaName(safeFileName(input, `${safeSegment(state.id, "scene")}-picture`, "jpg"));
      copyFileSync(input, insideFolder(name));
      return { file: name, seconds: 0, ...mediaFields(options) };
    }
    if (input.length === 0) {
      console.warn("take: skipped an empty picture.");
      return undefined;
    }
    const extension = imageExtension(input);
    const stem = safeSegment(`${state.id}-picture-${state.media.length + 1}`, "picture", 70);
    const name = uniqueMediaName(`${stem}.${extension}`);
    writeFileSync(insideFolder(name), input);
    return { file: name, seconds: 0, ...mediaFields(options) };
  };

  const prepareClip = (state: SceneState, input: ClipInput, options: MediaOptions | undefined): MediaFile | undefined => {
    if (input === undefined) {
      console.warn("take: skipped a clip because the source gave no file.");
      return undefined;
    }
    let source: ClipResult;
    if (typeof input === "string") {
      if (!existsSync(input) || !statSync(input).isFile()) {
        console.warn(`take: skipped missing clip ${safeFileName(input, "clip", "mp4")}`);
        return undefined;
      }
      const probed = probeMediaSync(input);
      source = { file: input, seconds: probed.seconds, idle: probed.idle };
    } else {
      source = input;
    }
    if (!existsSync(source.file) || !statSync(source.file).isFile() || statSync(source.file).size === 0) {
      console.warn(`take: skipped empty clip ${safeFileName(source.file, "clip", "mp4")}`);
      source.dispose?.();
      return undefined;
    }
    const name = uniqueMediaName(safeFileName(source.file, `${safeSegment(state.id, "scene")}-clip`, "mp4"));
    try {
      copyFileSync(source.file, insideFolder(name));
    } finally {
      source.dispose?.();
    }
    const idle = cloneIdle(source.idle);
    const seconds = Number.isFinite(source.seconds) && source.seconds >= 0 ? source.seconds : 0;
    return {
      file: name,
      seconds,
      ...mediaFields(options),
      ...(idle === undefined ? {} : { idle }),
    };
  };

  const pushMedia = (state: SceneState, media: MediaFile | undefined): void => {
    if (media === undefined) return;
    if (state.media.length >= MAX_MEDIA_PER_SCENE) {
      rmSync(insideFolder(media.file), { force: true });
      throw new Error(`A scene can hold at most ${MAX_MEDIA_PER_SCENE} media files.`);
    }
    state.media.push(media);
    persist();
  };

  const makeHandle = (state: SceneState): Scene => {
    const handle: Scene = {
      id: state.id,
      picture: (input, options) => pictureImpl(handle, input, options),
      clip: (input, options) => clipImpl(handle, input, options),
      compare: (before, after, options) => compareImpl(handle, before, after, options),
      number: (label, before, after, unit) => numberImpl(handle, label, before, after, unit),
      fail: (ok) => {
        state.ok = ok ?? false;
        persist();
      },
    };
    handleToState.set(handle, state);
    return handle;
  };

  const scene = (id: string, caption: string, options: SceneOptions = {}): Scene => {
    const cleanId = id.trim();
    if (!SCENE_ID.test(cleanId) || cleanId.length > 80) throw new Error(`"${id}" is not a scene id. Use letters, digits, dots, dashes or underscores.`);
    if (byId.has(cleanId)) throw new Error(`There is already a scene called ${cleanId}.`);
    if (states.length >= MAX_SCENES) throw new Error(`A take can hold at most ${MAX_SCENES} scenes.`);
    const cleanCaption = scrubText(caption);
    if (cleanCaption === "") throw new Error("A scene needs a caption.");
    const kind = options.kind ?? "pictures";
    const detail = options.detail === undefined ? undefined : scrubText(options.detail);
    const state: SceneState = {
      id: cleanId,
      caption: cleanCaption,
      detail: detail === "" ? undefined : detail,
      requestedKind: options.kind,
      kind,
      media: [],
      values: kind === "number" ? [] : undefined,
      ok: options.ok ?? true,
    };
    states.push(state);
    byId.set(cleanId, state);
    const handle = makeHandle(state);
    persist();
    return handle;
  };

  const pictureImpl = (reference: Scene | string, input: PictureInput, options?: MediaOptions): void => {
    const state = resolveScene(reference);
    const media = preparePicture(state, input, options);
    if (media === undefined) return;
    if (state.requestedKind === undefined) state.kind = "pictures";
    pushMedia(state, media);
  };

  const clipImpl = (reference: Scene | string, input: ClipInput, options?: MediaOptions): void => {
    const state = resolveScene(reference);
    const media = prepareClip(state, input, options);
    if (media === undefined) return;
    if (state.requestedKind === undefined) state.kind = "clip";
    pushMedia(state, media);
  };

  const compareImpl = (first: Scene | string | MediaInput, second: MediaInput | CompareOptions, third?: MediaInput | CompareOptions, fourth?: CompareOptions): void => {
    let reference: Scene | string | undefined;
    let before: MediaInput;
    let after: MediaInput;
    let options: CompareOptions = {};
    const isHandle = typeof first === "object" && first !== null && !(first instanceof Uint8Array) && handleToState.has(first);
    const isStringScene = typeof first === "string" && byId.has(first);
    if (fourth !== undefined) {
      reference = first as Scene | string;
      before = second as MediaInput;
      after = third as MediaInput;
      options = fourth;
    } else if (third !== undefined && (isHandle || isStringScene)) {
      reference = first as Scene | string;
      before = second as MediaInput;
      after = third as MediaInput;
    } else if (third !== undefined) {
      before = first as MediaInput;
      after = second as MediaInput;
      options = third as CompareOptions;
    } else {
      before = first as MediaInput;
      after = second as MediaInput;
    }
    const state = resolveScene(reference);
    const prepareCompare = (input: MediaInput, mediaOptions: MediaOptions | undefined): MediaFile | undefined =>
      isClipResult(input) ? prepareClip(state, input, mediaOptions) : preparePicture(state, input as PictureInput, mediaOptions);
    const beforeMedia = prepareCompare(before, options.before);
    if (beforeMedia === undefined) return;
    const afterMedia = prepareCompare(after, options.after);
    if (afterMedia === undefined) {
      rmSync(insideFolder(beforeMedia.file), { force: true });
      return;
    }
    const oldMedia = [...state.media];
    const oldKind = state.kind;
    state.kind = "compare";
    state.media = [beforeMedia, afterMedia];
    try {
      persist();
    } catch (error) {
      state.kind = oldKind;
      state.media = oldMedia;
      rmSync(insideFolder(beforeMedia.file), { force: true });
      rmSync(insideFolder(afterMedia.file), { force: true });
      throw error;
    }
  };

  const numberImpl = (sceneRef: Scene | string | undefined, label: string, before: number, after: number, unit: string): void => {
    const state = resolveScene(sceneRef);
    const cleanLabel = scrubText(label);
    const cleanUnit = scrubText(unit);
    if (cleanLabel === "") throw new Error("A number needs a label.");
    if (cleanUnit === "") throw new Error("A number needs a unit.");
    if (!Number.isFinite(before) || !Number.isFinite(after)) throw new Error("A number needs finite before and after values.");
    state.kind = "number";
    state.values ??= [];
    state.values.push({ label: cleanLabel, before, after, unit: cleanUnit });
    persist();
  };

  const numberMethod: Take["number"] = function (
    sceneOrLabel: Scene | string,
    labelOrBefore: string | number,
    beforeOrAfter?: number,
    afterOrUnit?: number | string,
    unit?: string,
  ): void {
    if (arguments.length >= 5) {
      numberImpl(sceneOrLabel as Scene | string, labelOrBefore as string, beforeOrAfter as number, afterOrUnit as number, unit as string);
    } else {
      numberImpl(undefined, sceneOrLabel as string, labelOrBefore as number, beforeOrAfter as number, afterOrUnit as string);
    }
  };

  const take: Take = {
    get folder() {
      return folder;
    },
    scene,
    picture: pictureImpl,
    clip: clipImpl,
    compare: compareImpl,
    number: numberMethod,
    checks: (passed, failed) => {
      if (!Number.isInteger(passed) || passed < 0 || !Number.isInteger(failed) || failed < 0) {
        throw new Error("checks() needs two whole numbers, passed and failed.");
      }
      checks = { passed, failed };
      persist();
    },
    finish: () => {
      persist();
      return folder;
    },
  };
  persist();
  return take;
}
