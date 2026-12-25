import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RecognitionFiles, type PinnedFile, type RecognitionFetch } from "./files.js";
import { CLASSES, finderInput, findLines, lineInput, readLine } from "./lines.js";
import { TextReader, type TextAnswer, type TextProcess, type TextRequest } from "./text-reader.js";
import { readTranscript, transcribe, whisperArguments } from "./transcribe.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "gh-recognition-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("lines", () => {
  const scores = (classes: readonly number[], sure = 0.9): Float32Array => {
    const out = new Float32Array(classes.length * CLASSES);
    classes.forEach((c, step) => {
      out[step * CLASSES + c] = sure;
    });
    return out;
  };

  it("has the 838 outputs of the model", () => {
    expect(CLASSES).toBe(838);
  });

  it("joins repeated outputs, keeps doubled letters and adds spaces", () => {
    // Outputs 1 to 10 are the digits 0 to 9, then A to Z. 0 is nothing, the last one is a space.
    expect(readLine(scores([0, 6, 6, 0, 6, 7, CLASSES - 1, 11])).text).toBe("556 A");
  });

  it("reports the least certain letter, and no text as uncertain", () => {
    const mixed = scores([1, 0, 2]);
    mixed[2 * CLASSES + 2] = 0.4;
    expect(readLine(mixed).certainty).toBeCloseTo(0.4);
    expect(readLine(scores([0, 0]))).toEqual({ text: "", certainty: 0 });
  });

  it("scales a line to 48 pixels high, as blue, green and red", () => {
    const red = { width: 20, height: 10, data: new Uint8Array(20 * 10 * 4).map((_, i) => (i % 4 === 0 || i % 4 === 3 ? 255 : 0)) };
    const input = lineInput(red);
    expect([input.width, input.height]).toEqual([96, 48]);
    expect([input.data[0], input.data[96 * 48], input.data[2 * 96 * 48]]).toEqual([-1, -1, 1]);
  });

  it("searches pictures at most 960 pixels long, in steps of 32", () => {
    const { width, height } = finderInput({ width: 108, height: 1920, data: new Uint8Array(108 * 1920 * 4) });
    expect([width, height]).toEqual([64, 960]);
  });

  it("finds lines, grows them and puts them in reading order", () => {
    const map = new Float32Array(100 * 60);
    const mark = (x: number, y: number, w: number, h: number, sure: number): void => {
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) map[j * 100 + i] = sure;
    };
    mark(60, 21, 20, 6, 0.9);
    mark(10, 20, 20, 6, 0.9);
    mark(10, 5, 30, 6, 0.9);
    mark(50, 50, 20, 6, 0.4);
    const boxes = findLines(map, 100, 60, { width: 200, height: 120 });
    expect(boxes.map((box) => [Math.round(box.left / 10), Math.round(box.top / 10)])).toEqual([[1, 0], [1, 3], [11, 4]]);
    expect(boxes[0]?.height).toBeGreaterThan(12);
  });
});

describe("RecognitionFiles", () => {
  const body = Buffer.from("a model");
  const file: PinnedFile = { name: "m.onnx", url: "https://example.com/m", bytes: body.length, sha256: createHash("sha256").update(body).digest("hex") };
  const files = (fetch: RecognitionFetch, pinned = file) =>
    new RecognitionFiles({ dir, parts: { text: { files: [pinned] }, speech: { files: [pinned], problem: "Install it." } }, fetch });

  it("downloads once for several callers and is ready afterwards", async () => {
    const fetch = vi.fn<RecognitionFetch>(async () => new Response(body));
    const store = files(fetch);
    expect(store.states()[0]?.status).toBe("missing");
    await Promise.all([store.ensure("text", 1000), store.ensure("text", 1000)]);
    await store.ensure("text", 0);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(store.states()[0]).toMatchObject({ status: "ready", bytes: 7 });
    await store.remove("text");
    expect(store.states()[0]?.status).toBe("missing");
  });

  it("throws away a file that isn't the expected one", async () => {
    const store = files(async () => new Response(Buffer.from("another")));
    await expect(store.ensure("text", 1000)).rejects.toThrow(/not the expected file/);
    expect(readdirSync(join(dir, "text"))).toEqual([]);
    expect(store.states()[0]).toMatchObject({ status: "missing", problem: expect.stringMatching(/thrown away/) });
  });

  it("goes on downloading after a caller stops waiting", async () => {
    let send: (response: Response) => void = () => undefined;
    const store = files(() => new Promise((resolve) => (send = resolve)));
    await expect(store.ensure("text", 5)).rejects.toThrow(/downloading its text reader.*Try again/);
    expect(store.states()[0]?.status).toBe("getting");
    send(new Response(body));
    await store.ensure("text", 1000);
    expect(existsSync(join(dir, "text", "m.onnx"))).toBe(true);
  });

  it("says why a part isn't offered, without downloading", async () => {
    const fetch = vi.fn<RecognitionFetch>();
    await expect(files(fetch).ensure("speech", 10)).rejects.toThrow("Install it.");
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("TextReader", () => {
  function fakeProcess() {
    const sent: TextRequest[] = [];
    const messages: ((answer: TextAnswer) => void)[] = [];
    const exits: ((code: number) => void)[] = [];
    const process = {
      postMessage: (message: TextRequest) => void sent.push(message),
      on: (event: "message" | "exit", listener: never) => void (event === "message" ? messages : exits).push(listener),
      kill: vi.fn<() => boolean>(() => true),
    } satisfies TextProcess;
    return { process, sent, answer: (a: TextAnswer) => messages.forEach((m) => m(a)), exit: () => exits.forEach((e) => e(1)) };
  }
  const picture = { width: 1, height: 1, data: new Uint8Array(4) };

  it("matches answers to questions and stops when idle", async () => {
    vi.useFakeTimers();
    try {
      const fake = fakeProcess();
      const reader = new TextReader(() => fake.process, 1000);
      const [first, second] = [reader.read("f", picture, true), reader.read("f", picture, false)];
      await Promise.resolve();
      fake.answer({ id: 2, error: "bad" });
      fake.answer({ id: 1, lines: [] });
      await expect(first).resolves.toEqual([]);
      await expect(second).rejects.toThrow(/bad/);
      expect(fake.process.kill).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1000);
      expect(fake.process.kill).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("explains a process that can't start, and starts a new one next time", async () => {
    const fakes = [fakeProcess(), fakeProcess()];
    let started = 0;
    const reader = new TextReader(() => (fakes[started++] ?? fakeProcess()).process);
    const read = reader.read("f", picture, true);
    fakes[0]?.exit();
    await expect(read).rejects.toThrow(/Visual C\+\+/);
    const again = reader.read("f", picture, true);
    fakes[1]?.answer({ id: 2, lines: [] });
    await expect(again).resolves.toEqual([]);
    reader.stop();
  });
});

describe("transcribe", () => {
  const json = (text: string, p: number, language = "en") =>
    JSON.stringify({ result: { language }, transcription: [{ text, tokens: [{ text: "[_BEG_]", p: 1 }, { text, p }] }] });

  it("returns the words and flags what could be noise", () => {
    expect(readTranscript(json(" Turn left. ", 0.92))).toEqual({ text: "Turn left.", language: "en", unsure: false });
    expect(readTranscript(json(" Ich habe nichts zu tun.", 0.7, "de")).unsure).toBe(true);
  });

  it("returns nothing for noise and notes about sounds", () => {
    expect(readTranscript(json(" you", 0.31)).text).toBe("");
    expect(readTranscript(json(" [BLANK_AUDIO] (music) ♪", 0.95)).text).toBe("");
    expect(readTranscript(JSON.stringify({ result: { language: "en" }, transcription: [] })).text).toBe("");
  });

  it("looks at less than 30 seconds for short recordings", () => {
    const steps = (seconds: number) => whisperArguments("m", "s", "o", seconds, undefined).at(whisperArguments("m", "s", "o", seconds, undefined).indexOf("-ac") + 1);
    expect([steps(3), steps(15), steps(30)]).toEqual(["512", "896", "1500"]);
  });

  it("deletes the recording afterwards, also when it fails", async () => {
    const folder = mkdtempSync(join(dir, "run-"));
    const words = await transcribe({
      program: "whisper-cli",
      model: "m",
      folder,
      wav: new Uint8Array([1, 2]),
      seconds: 2,
      language: "de",
      run: async (_file, args) => {
        expect(args.slice(args.indexOf("-l"), args.indexOf("-l") + 2)).toEqual(["-l", "de"]);
        expect(readFileSync(join(folder, "sound.wav"))).toHaveLength(2);
        writeFileSync(join(folder, "words.json"), json(" Hallo", 0.9, "de"));
      },
    });
    expect(words.text).toBe("Hallo");
    expect(existsSync(folder)).toBe(false);
    const second = mkdtempSync(join(dir, "run-"));
    const failing = transcribe({ program: "w", model: "m", folder: second, wav: new Uint8Array(1), seconds: 1, run: () => Promise.reject(new Error("stopped")) });
    await expect(failing).rejects.toThrow("stopped");
    expect(existsSync(second)).toBe(false);
  });
});
