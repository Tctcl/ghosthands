# Managed browser and Playwright MCP, without a model

2026-12-27. Ten scripted tasks on our own local pages, five rounds each. The test
server decides whether a task worked. How to repeat it:
[bench/browser](../../bench/browser/README.md). Every call:
[raw results](browser-benchmark-2026-12-27.json).

**In short:** both finished nine of ten tasks, a different nine. Ghosthands needed
about half the calls and two thirds of the answer tokens. It is not faster at
plain work: filling a form takes it more than twice as long.

**Update, same day:** the two losses below were worked on and all ten tasks were run
again. Ghosthands now finishes all ten. See [after the changes](#after-the-changes).
The rest of this page is the first run.

A script knows what to do next. This says what a tool costs, not how well a model
gets along with it.

## Results

Each cell: Ghosthands / Playwright MCP. Medians of five rounds.

| Task | What makes it hard | Success | Calls | Answer tokens | Sent tokens | Time in ms | ms per action |
| --- | --- | --- | --- | --- | --- | --- | --- |
| form | Five fields and a button | 5/5 / 5/5 | 2 / 4 | 166 / 667 | 154 / 170 | 2717 / **1106** | 388 / 158 |
| shop | Five pages in a row | 5/5 / 5/5 | 5 / 11 | 449 / 1881 | 235 / 204 | 2992 / **2701** | 427 / 386 |
| changing list | Rows replaced every 1.5 s, a clock, equal buttons | 5/5 / 5/5 | 2 / 3 | 493 / 803 | 89 / 63 | **802** / 1162 | 401 / 581 |
| slow page | A slow page, a slower code, a late field | 5/5 / 5/5 | 4 / 5 | 255 / 602 | 176 / 107 | 4104 / 4053 | 821 / 811 |
| frames | One of the same site, one of another | 5/5 / 5/5 | 2 / 6 | 150 / 881 | 125 / 136 | **1958** / 2444 | 392 / 489 |
| shadow DOM | Fields in nested shadow roots | 5/5 / 5/5 | 2 / 4 | 138 / 416 | 112 / 118 | 1509 / **1175** | 377 / 294 |
| stale button | It turns into another one after the look | 5/5 / **0/5** | 4 / 3 | 261 / 304 | 137 / 66 | 989 / 1179 | 495 / 590 |
| covered button | A notice lies over it | 5/5 / 5/5 | 3 / 6 | 209 / 983 | 131 / 114 | **1300** / 6699 | 433 / 2233 |
| long page | One of 800 rows | 5/5 / 5/5 | 3 / 3 | 2458 / **488** | 112 / 72 | 1969 / 1967 | 985 / 984 |
| confirm dialog | The browser asks, OK is needed | **0/5** / 5/5 | 2 / 4 | 142 / 379 | 88 / 76 | 796 / 1200 | 398 / 400 |

Totals per round, for the eight tasks both finish:

| | Ghosthands | Playwright MCP |
| --- | --- | --- |
| Calls | 23 | 42 |
| Answer tokens | 4,317 | 6,721 |
| Sent tokens | 1,135 | 984 |
| Time | 17.4 s | 21.4 s |
| Time without "covered button" | 16.1 s | 14.7 s |

Once per conversation or browser:

| | Ghosthands | Playwright MCP |
| --- | --- | --- |
| Tool descriptions | 4 tools, 1,114 tokens | 25 tools, 4,705 tokens |
| Browser ready (median) | 627 ms | 785 ms |

## After the changes

Dialogs now come to the agent, the first look at a page is short, and all traffic goes
through a proxy of our own that checks each address. Same pages, tasks, versions and
computer, five rounds. Every call: [raw results](browser-benchmark-2026-12-27-after.json).

| Ghosthands | Before | After | Playwright MCP in the same run |
| --- | --- | --- | --- |
| Confirm dialog: success | 0/5 | **5/5** | 5/5 |
| Confirm dialog: calls | 2 | 3 | 4 |
| Confirm dialog: answer tokens | 142 | 212 | 379 |
| Confirm dialog: time | 796 ms | 1007 ms | 1219 ms |
| Long page: success | 5/5 | 5/5 | 5/5 |
| Long page: calls | 3 | 3 | 3 |
| Long page: answer tokens | 2458 | **624** | 488 |
| Long page: time | 1969 ms | 1895 ms | 2028 ms |
| Eight tasks from before: calls | 23 | 23 | 42 |
| Eight tasks from before: answer tokens | 4,318 | **2,478** | 6,721 |
| Eight tasks from before: time | 17.4 s | 17.1 s | 21.4 s |
| The same without "covered button" | 16.1 s | 15.8 s | 14.7 s |
| Tool descriptions | 1,114 tokens | 1,255 tokens | 4,705 tokens |

- The other eight tasks kept their success and calls, and their times moved by less than
  100 ms. The proxy costs nothing that can be measured here.
- The long page still costs a little more than with Playwright MCP, because the first 60
  lines are in the answer.
- Plain work is still slower: the form takes 2719 ms against 1095 ms.
- In the benchmark every question to the user is answered with yes. "Empty list" isn't
  risky, so nobody would have been asked.

## Where we lose, and why

- **Confirm dialog: we can't do it.** Ghosthands always answers with Cancel, so
  nothing that needs OK can be finished. Playwright MCP has a tool for it.
- **Long page: five times the tokens.** Opening a page returns its first 300 lines.
  Playwright MCP returns only a link to a file, and the search then finds the row.
  An agent that didn't know what to search for would need its whole list, which was
  56,701 tokens in a trial run.
- **Forms and other plain work: slower.** Before each action the cursor is shown for
  200 ms, and after each one Ghosthands waits until the page is quiet. Playwright
  MCP fills five fields at once. The pause is the price of letting the user see it.
- **Sent tokens: slightly more,** because of the state id and the batch form.

## Where we win, and why

- **Stale button.** The page changed "Approve request 1" to "Approve request 2"
  between the look and the click. Playwright MCP clicked it all five times, and the
  server got request 2. Its numbers are only checked against its last look.
  Ghosthands compares the element right before the click, sent nothing and looked
  again.
- **Calls.** Several actions fit into one, and the answer already holds the page.
  Playwright MCP needs an extra call for the list after each new page.
- **Covered button.** Ghosthands says at once that something lies over it.
  Playwright MCP tries for its default five seconds. The script clicks before it
  reads the notice. A careful agent would close it first and save that time.

## Four browsers at once

Four agents worked in four browsers at the same time, five rounds each. The server
got all 20 notes once, in order, each from the browser of its agent. No cookie or
storage was shared, and a browser opened later in the same place started empty.
This is a test now (`src/main/core/browsers.browser.ts`), run on Chrome and Edge.

## What the work turned up

Both are fixed, and the numbers above are from after the fix.

- **An agent could look at another agent's browser** if the user allowed it that
  site. It could not act there. Now a browser only answers to the agent that opened it.
- **After a page with a frame, every action waited three seconds,** because the
  frame of the old page still counted as loading.

## How to read the numbers

- **Tokens** are counted with `o200k_base` from gpt-tokenizer 4.1.2, on the text of
  each call and each answer. Other models count differently, so compare the two
  sides and not the absolute numbers.
- **Time** covers the whole task, and per action it is that time divided by the
  actions that worked. A model's thinking comes on top, once per call.
- Playwright MCP 0.0.88 ran with `--headless --isolated` and the same Chrome 159.
  One round with no options at all gave the same calls and answer tokens, and times
  within about 100 ms in every task.
- Its tools that run JavaScript were not used. A model could batch with them.
- The tasks are ours, so they lean towards what we thought of. One computer
  (Windows 11, Ryzen 7 1700X), local pages, no network delay.
- **NOCA's browser controller is not included.** It needs a Linux host with its own
  services. Deferred.
