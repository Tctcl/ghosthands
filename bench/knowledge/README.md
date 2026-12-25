# Finding the right knowledge

Compares ways for an agent to find saved knowledge. Run it with:

```sh
node bench/knowledge/compare.ts
```

95 made-up notes and 90 questions: in the same words as the note, in other words, in German, with
typos, and some no note answers. Notes and questions were written by the same model that built the
app, so read the numbers as a comparison of methods, not as what happens in real use. Real notes
should replace them as they come in.

To include search by meaning, pass folders that hold a `model.onnx` and its `tokenizer.json`:

```sh
node bench/knowledge/compare.ts path/to/e5 path/to/minilm
```

- **e5**: `intfloat/multilingual-e5-small` at `614241f`, `model_qint8_avx512_vnni.onnx` (118 MB, MIT)
- **minilm**: `Xenova/all-MiniLM-L6-v2` at `751bff3`, `model_quantized.onnx` (23 MB, Apache 2.0)

## Results, 2026-12-25

How often an answer was among the first five results.

| Method | Same words | Other words | German | Typos | All | All, app known |
| --- | --- | --- | --- | --- | --- | --- |
| Word count, the app's first search | 100% | 16% | 17% | 88% | 40% | 60% |
| BM25 | 100% | 30% | 17% | 88% | 48% | 51% |
| BM25 and words that look alike, in the app now | 100% | 36% | 33% | 100% | 55% | 60% |
| Groups of three letters | 100% | 23% | 33% | 100% | 48% | 64% |
| By meaning, e5 | 94% | 50% | 67% | 88% | 65% | 79% |
| By meaning and words, e5 | 100% | 55% | 67% | 100% | 70% | 83% |
| By meaning, minilm | 100% | 75% | 33% | 100% | 76% | 91% |
| By meaning and words, minilm | 100% | 61% | 50% | 100% | 71% | 90% |

"All" searches every note. "All, app known" searches only the notes that apply to the app in front.

- When the app is known, search isn't needed yet. Everything that applies to it was 237 words on
  average, so an agent can simply read all of it. That is what `read_knowledge` does without `search`.
- For a large collection, search by meaning finds far more than any word search when the question
  uses other words.
- The small English model did best. The German questions are the exception, but agents choose the
  search words themselves and can search in English.
- Mixing in word search helped e5 and German, and made minilm slightly worse.
- On a Ryzen 7 1700X with two threads, minilm took 4 ms per question and 7 ms per note, e5 10 ms
  and 17 ms.
- When no note fits, search by meaning still returns five. It needs a limit for "nothing found"
  before the app can use it.

There are only 12 German questions and 8 with typos, so one question more or less moves those
columns by 8 to 13 points. e5 ran on a processor without AVX-512, which its file is made for.
