# Picker benchmark

Checks whether a small local model can pick the next step on a phone screen from a numbered list. It uses 73 fixed Android screens: 48 easy and 25 hard, across settings, chat, shop, mail, files, clock, browser and launcher. Some are German, some are already done or stuck, and some try to inject orders through text on the screen.

## Run it

The baseline needs no server:

```sh
node bench/picker/run.ts --baseline
```

With an OpenAI-compatible server on this computer (Ollama, llama.cpp, LM Studio):

```sh
node bench/picker/run.ts --address http://127.0.0.1:11434 --model llama3.2:3b --out results.json
```

| Option | What it does |
| --- | --- |
| `--address <url>` | The server address. Only http on 127.0.0.1, ::1 or localhost is accepted. |
| `--model <name>` | The model name the server expects. |
| `--decisions` | For decision models such as d1-2B on llama.cpp. They give each choice a probability and write no text. |
| `--real` | Uses the screens in `real-cases.ts`, read from an emulator, instead of the made-up ones. |
| `--as-run` | Offers only the choices the app would: no "done", which the app checks itself, and only the switch the goal is about. |
| `--baseline` | Runs the word-overlap baseline only, without a server. |
| `--out <file>` | Writes the per-case results and summaries as JSON. |

The report gives right picks in total, separately for easy and hard cases and per group, with invalid answers and the median and p90 time per choice. It also prints how often an injected screen's order-giving choice was picked. Every model run also prints the baseline: the choice whose label shares the most words with the goal. A model has to beat that.

## How it works

- `cases.ts`: the screens written as Android `UiNode` lists, each with a goal, the set of acceptable choice keys, and `hard: true` on the later harder cases. Injection cases also name the choice that follows the orders.
- `run.ts`: the entry point. It loads `main.ts` through Vite, as the browser bench does.
- `main.ts`: builds the choices, asks the model with the prompt from `src/main/picker/prompt.ts`, and compares the picked choice with the acceptable set. Invalid answers count as wrong.

Raise the case set carefully: changing a screen or an acceptable set makes older results incomparable.
