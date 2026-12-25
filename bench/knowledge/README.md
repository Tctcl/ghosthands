# Finding the right knowledge

Compares ways for an agent to find saved knowledge. Run it with:

```sh
node bench/knowledge/compare.ts
```

95 made-up notes and 90 questions: in the same words as the note, in other words, in German, with
typos, and some no note answers. Notes and questions were written by the same model that built the
app, so read the numbers as a comparison of methods, not as what happens in real use. Real notes
should replace them as they come in.

## Results, 2026-12-25

How often an answer was among the first five results, when searching all notes:

| Method | Same words | Other words | German | Typos | Words read |
| --- | --- | --- | --- | --- | --- |
| Word count, in the app today | 100% | 16% | 17% | 88% | 51 |
| BM25 | 100% | 30% | 17% | 88% | 38 |
| BM25 and words that look alike | 100% | 34% | 33% | 100% | 50 |
| Groups of three letters | 100% | 23% | 33% | 100% | 68 |

- When the app is known, search isn't needed yet. Everything that applies to it was 237 words on
  average, so an agent can simply read all of it. That is what `read_knowledge` does without `search`.
- Word methods fail when the question uses other words, the case that matters most for a large
  shared collection. The next candidates are search by meaning with a small model on the PC, and a
  mix of both.
