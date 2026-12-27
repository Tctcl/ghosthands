# Browser tools with a real model, first try

Ran 2026-12-27 on Windows 11 with DeepSeek V4.1 Flash in OpenCode, Chrome 159 and Playwright MCP
0.0.88. Five tasks, two rounds, 20 runs. **Two rounds are far too few for a ranking.** This run
is to see whether a model gets along with our tools at all. Every call:
[raw results](browser-model-2026-12-27.json). How it works: [bench/browser](../../bench/browser/README.md).

Each cell: Ghosthands / Playwright MCP, average of two runs.

| Task | Success | Calls | Tokens in | Tokens out | Seconds |
| --- | --- | --- | --- | --- | --- |
| form | 2/2 / 2/2 | 5 / 6 | 16,937 / 45,733 | 602 / 508 | 14 / 18 |
| shop | 2/2 / 2/2 | 9 / 21 | 29,915 / 162,827 | 1,023 / 2,040 | 20 / 37 |
| covered button | 2/2 / 2/2 | 14 / 9 | 104,574 / 62,675 | 4,841 / 783 | 51 / 21 |
| long page | 2/2 / 2/2 | 4 / 6 | 14,385 / 87,440 | 411 / 815 | 13 / 19 |
| confirm dialog | 2/2 / 2/2 | 4 / 5 | 13,104 / 37,345 | 407 / 397 | 14 / 15 |
| All runs together | 10/10 / 10/10 | 71 / 93 | 357,829 / 792,037 | 14,565 / 9,085 | 224 / 221 |

Most tokens in came from the provider cache and cost less: 303,360 / 685,824.

## What we learned

- **Both sides finished every task.** No call of ours had a wrong form. The two errors were an
  address and a key that Ghosthands doesn't allow.
- **Less to read.** The model read less than half as much with Ghosthands, and wrote more.
- **It hardly uses batches.** It filled a form in one call, then ticked the box and sent it with two
  more. In the shop each page took two calls where one is enough. The tool says so already, so
  this needs an example or a short guide.
- **One run went in circles.** In "covered button" the report was created after 7 calls and our
  answer said so. The model didn't trust it, loaded the page again and took 22 calls. Without this
  run we would have written fewer tokens too.
- **It checks with pictures and page code.** With Playwright MCP it read scripts and network
  requests to see whether a click had worked. It has tools for that, we don't.
- **Pages have to react.** In a trial before this run the pages stayed silent, and the model sent
  the same report seven times. That was our test page, so it isn't counted. Real pages can be
  silent too.

## Not fair, or not known

- Playwright MCP has more tools and could do several things at once with a script.
- Pages and goals are our own. The model had no other tools, no user and no questions.
- Ghosthands got a yes to everything, as in YOLO.

## Next

A short guide for agents with one example of a batch and "believe the answer", then the same tasks
again with and without it.
