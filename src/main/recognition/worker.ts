import { join } from "node:path";
import { InferenceSession, Tensor } from "onnxruntime-node";
import { finderInput, findLines, lineInput, readLine, type NetInput } from "./lines.js";
import type { FoundLine, TextAnswer, TextRequest } from "./text-reader.js";

/** Runs in a process of its own, so reading text never holds up the app or its window. */
const folder = process.argv.at(-1) ?? "";
/** Warnings about the model file go nowhere useful. Two threads leave the PC free for games. */
const options: InferenceSession.SessionOptions = { logSeverityLevel: 3, intraOpNumThreads: 2 };
const loaded = new Map<string, Promise<InferenceSession>>();

async function run(model: "find.onnx" | "read.onnx", input: NetInput): Promise<Float32Array> {
  let session = loaded.get(model);
  if (session === undefined) {
    session = InferenceSession.create(join(folder, model), options);
    loaded.set(model, session);
  }
  const results = await (await session).run({ x: new Tensor("float32", input.data, [1, 3, input.height, input.width]) });
  const data = Object.values(results)[0]?.data;
  if (!(data instanceof Float32Array)) throw new Error("The text model returned something unexpected.");
  return data;
}

async function answer({ picture, find }: TextRequest): Promise<readonly FoundLine[]> {
  const whole = { left: 0, top: 0, width: picture.width, height: picture.height };
  if (!find) return [{ ...whole, ...readLine(await run("read.onnx", lineInput(picture))) }];
  const input = finderInput(picture);
  const lines: FoundLine[] = [];
  for (const box of findLines(await run("find.onnx", input), input.width, input.height, picture)) {
    lines.push({ ...box, ...readLine(await run("read.onnx", lineInput(picture, box))) });
  }
  return lines;
}

let queue = Promise.resolve();
process.parentPort.on("message", ({ data }: { data: TextRequest }) => {
  queue = queue.then(async () => {
    let reply: TextAnswer;
    try {
      reply = { id: data.id, lines: await answer(data) };
    } catch (error) {
      reply = { id: data.id, error: error instanceof Error ? error.message : String(error) };
    }
    process.parentPort.postMessage(reply);
  });
});
