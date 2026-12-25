import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as ort from "onnxruntime-node";

/** Turns a text into numbers. Texts that mean something similar get similar numbers. */
export type Embed = (text: string, as: "question" | "note") => Promise<Float32Array>;

interface TokenizerFile {
  readonly model:
    | { readonly type: "Unigram"; readonly vocab: readonly (readonly [string, number])[]; readonly unk_id: number }
    | { readonly type: "WordPiece"; readonly vocab: Readonly<Record<string, number>> };
}

/** Cuts text into the pieces with the best total score, as XLM-RoBERTa models expect. */
function unigram(vocab: readonly (readonly [string, number])[], unknown: number): (text: string) => number[] {
  const known = new Map(vocab.map(([piece, score], id) => [piece, { id, score }]));
  const longest = vocab.reduce((most, [piece]) => Math.max(most, piece.length), 0);
  return (raw) => {
    const text = `▁${raw.normalize("NFKC").trim().replaceAll(/\s+/g, "▁")}`;
    const best: { score: number; from: number; id: number }[] = [{ score: 0, from: 0, id: -1 }];
    for (let end = 1; end <= text.length; end++) {
      let top = { score: (best[end - 1]?.score ?? 0) - 100, from: end - 1, id: unknown };
      for (let from = Math.max(0, end - longest); from < end; from++) {
        const piece = known.get(text.slice(from, end));
        const score = (best[from]?.score ?? 0) + (piece?.score ?? 0);
        if (piece !== undefined && score > top.score) top = { score, from, id: piece.id };
      }
      best.push(top);
    }
    const ids: number[] = [];
    for (let at = text.length; at > 0; at = best[at]?.from ?? 0) ids.unshift(best[at]?.id ?? unknown);
    return [0, ...ids, 2];
  };
}

function wordPiece(vocab: Readonly<Record<string, number>>): (text: string) => number[] {
  const id = (piece: string): number | undefined => (Object.hasOwn(vocab, piece) ? vocab[piece] : undefined);
  return (raw) => {
    const text = raw.toLowerCase().normalize("NFD").replaceAll(/\p{Mn}/gu, "");
    const ids = (text.match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? []).flatMap((word) => {
      const pieces: number[] = [];
      for (let from = 0; from < word.length; ) {
        let to = word.length;
        while (to > from && id((from === 0 ? "" : "##") + word.slice(from, to)) === undefined) to--;
        if (to === from) return [100];
        pieces.push(id((from === 0 ? "" : "##") + word.slice(from, to)) ?? 100);
        from = to;
      }
      return pieces;
    });
    return [101, ...ids, 102];
  };
}

/** Loads model.onnx and tokenizer.json from a folder. */
export async function loadModel(folder: string): Promise<Embed> {
  const { model } = JSON.parse(readFileSync(join(folder, "tokenizer.json"), "utf8")) as TokenizerFile;
  const isE5 = model.type === "Unigram";
  const cut = model.type === "Unigram" ? unigram(model.vocab, model.unk_id) : wordPiece(model.vocab);
  const session = await ort.InferenceSession.create(join(folder, "model.onnx"), {
    intraOpNumThreads: 2,
    // Without this, compressed models lose accuracy on processors without VNNI.
    extra: { session: { x64quantprecision: "1" } },
  });
  return async (text, as) => {
    // The e5 models were trained with these words in front.
    const ids = cut(isE5 ? `${as === "question" ? "query" : "passage"}: ${text}` : text);
    const tensor = (values: readonly number[]): ort.Tensor => new ort.Tensor("int64", BigInt64Array.from(values, BigInt), [1, ids.length]);
    const inputs: Record<string, ort.Tensor> = {};
    for (const name of session.inputNames) inputs[name] = tensor(name === "input_ids" ? ids : ids.map(() => (name === "attention_mask" ? 1 : 0)));
    const output = (await session.run(inputs))[session.outputNames[0] ?? ""];
    if (output === undefined || !(output.data instanceof Float32Array)) throw new Error("The model gave no numbers.");
    const size = output.dims[2] ?? 0;
    const sum = new Float32Array(size);
    output.data.forEach((value, index) => (sum[index % size] = (sum[index % size] ?? 0) + value));
    const length = Math.hypot(...sum);
    return sum.map((value) => value / length);
  };
}
