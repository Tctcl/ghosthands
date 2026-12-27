# A guide for agents in the tool texts

2026-12-27. DeepSeek V4.1 Flash in OpenCode, with only Ghosthands' browser tools. Six tasks, three
times each, so 18 runs per row. Before and after ran at the same moment. Totals, not medians.

| Version | Success | Calls | Errors | Tokens in | Tokens out | Seconds |
| --- | --- | --- | --- | --- | --- | --- |
| round 1, before | 17/18 | 102 | 3 | 358k | 13.7k | 372 |
| round 1, new words | 18/18 | 97 | 8 | 357k | 11.9k | 388 |
| round 2, before | 18/18 | 96 | 1 | 346k | 13.4k | 419 |
| round 2, new words and address | 16/18 | 106 | 8 | 485k | 19.1k | 480 |
| round 3, before | 15/18 | 113 | 4 | 429k | 15.5k | 374 |
| round 3, final | 16/18 | 91 | 2 | 356k | 14.7k | 349 |

**Small gain, wide spread.** "Before" alone went from 96 to 113 calls and from 18 to 15 successes
between rounds. So the final version is not shown to be more successful. We kept it because in
round 3 it met the rule set beforehand: no less success and fewer calls.

**What changed**

- `browser_act` shows an example of several steps in one call and says that "done" can be trusted.
- `browser_open` takes an address. Before, the model often sent the first "goto" with a state it
  made up, before it had seen one.
- Answers begin with `browser-1, state 7ba1fc99`. In the old order the model copied "7ba1fc99
  browser-1" as the state.
- `browser_look` says it isn't needed after `browser_open` either.

**Clearest effect:** forms and profiles go out in one call more often. The shop didn't get shorter:
the model still fills in the voucher and continues in two calls.

**What still goes wrong.** In all seven failures of rounds 2 and 3 the model sent something twice.
Five times the task was done and the page said so. The model opened the page again to check,
found it empty, as our test pages don't remember anything, and did it once more. Twice it went
back in the middle of the shop and sent the voucher again. On a real site that could be a second
order.

Every run is in [browser-guide-2026-12-27.json](browser-guide-2026-12-27.json).
