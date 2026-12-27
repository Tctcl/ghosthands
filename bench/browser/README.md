# Browser benchmark

Runs ten fixed tasks through Ghosthands' managed browser and through
[Playwright MCP](https://github.com/microsoft/playwright-mcp), without a model.
The latest results are in [docs/research](../../docs/research/browser-benchmark-2026-12-27.md#after-the-changes).

## Run it

Playwright MCP and the token counter are not dependencies of this repo. Install
these versions into any folder outside it:

```sh
npm install --prefix ../bench-tools --ignore-scripts @playwright/mcp@0.0.88 gpt-tokenizer@4.1.2
node bench/browser/start.ts --tools ../bench-tools --rounds 5 --out results.json
```

It needs Chrome, Edge or Chromium. `GHOSTHANDS_BROWSER_PATH` picks one, and both
sides use the same. Five rounds take about four minutes. Leave the computer alone
meanwhile, or the times mean little.

| Option | What it does |
| --- | --- |
| `--task "long page"` | Only this task |
| `--calls` | Shows each call |
| `--playwright-defaults` | Runs Playwright MCP without any option. Its Chrome window opens, and it keeps a profile in its own folder |

## How it works

- `pages.ts`: the pages and their server. **The server decides whether a task
  worked,** by what reached it. No tool's answer counts.
- `tasks.ts`: the tasks, written once for both.
- `hands.ts`: stands in for the agent. It knows only the text of the answers, looks
  again when it misses a number, and uses each tool as its description suggests:
  batches for Ghosthands, `browser_fill_form` and `browser_find` for Playwright MCP.
- `run.ts`: starts both sides as MCP servers and measures. Ghosthands runs with the
  app's tools, host, checks, live picture and the 200 ms in which the cursor is
  shown. Only the user's answers are given: always yes.

Playwright MCP's tools that run JavaScript (`browser_evaluate`,
`browser_run_code_unsafe`) are not used. With them a model could do several things
in one call.

Raise `PAGES_VERSION` when a page or a task changes. Older results can't be
compared then.
