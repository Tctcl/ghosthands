# Open benchmark: which model is good at what

Status: idea, nothing built, nothing collected.

People who let an agent use a phone should know which model does it well, how fast and at what
effort. Two sources answer that together, and both are published for everyone.

| | Fixed tasks | Everyday use |
| --- | --- | --- |
| Where | A known phone or emulator, known app versions | People who opted in |
| Good for | Fair comparison, can be repeated | What happens in real life |
| Weak at | Only covers the tasks we thought of | Self-selected people, tasks of different difficulty |

They are never mixed into one number.

## Fixed tasks

A task is a file: starting state, goal in words, a check that reads the result from the phone
(never the agent's own claim), a time limit and a version. A run resets the phone first. Each model
runs each task at least ten times, because one run says little. Tasks change nothing outside the
test phone. Some tasks stay unpublished, so that it shows when a model has only learned the
public ones.

## What a record holds

| Field | How it is measured |
| --- | --- |
| Task and its version, or the kind of task | Chosen from a fixed list, never free text |
| Result | The check for fixed tasks. For everyday use what the agent reports, marked as such |
| Time | First to last action, split into waiting for the phone and waiting for the agent |
| Actions, pictures, failed actions | Counted by Ghosthands |
| Model | What the agent says when asked. Marked as self-reported |
| Ghosthands, Android and app version | Read from the device. Apps only from a list of common ones |
| Help in use | Map, adapter, notes or helper, so their effect can be measured |

Never included: what was typed or shown, positions, the user's request, names, serials, an install
id. Rare combinations are merged or left out before publishing, because they could point to one
person.

## Published so that others can use it

- Versioned releases with a changelog. A published release is never changed.
- A description of every field, known gaps and how the data was cleaned.
- The tasks, the runner and the code behind every chart, so results can be repeated.
- Counts and uncertainty next to every average. Too few runs means no ranking.
- An open licence for the data and a fixed address for citing it. CC BY 4.0 is the suggestion.

## What it can't show

- Model names are what the agent said. Ghosthands can't check them.
- Without an install id it is unknown how many different people are behind the everyday numbers,
  and one eager person can weigh a lot.
- People who opt in are not a random sample, and people pick models for tasks they expect to work.
- Agents differ in more than the model: their prompts and tools count too.

## Consent

Its own switch, off until turned on, with a view of what would be sent. Everyday records become
public, which is a different promise from the usage statistics, so those can't be reused for this.
Before the first collection: decide the exact fields, how long raw records are kept, and that a
published record can't be taken back, because nobody can tell whose it was.

## Benchmarks from everyone (proposed 2026-12-27)

A benchmark is a module: a folder with its tasks, the pages or app version, the check, the
runner, a version and a page about the method. Anyone can write one. We don't have to pay for
every run, because people run it with the agent and model they already have.

**Two ways in.** Luke's own server (Dokploy, where the website runs) hosts the second one.

| What | Where | Why |
| --- | --- | --- |
| Benchmarks and methods | Pull requests in a public GitHub repository | They are code, so a person reads them first |
| Results | A small service on our server, sent from the app or the command line | Nobody should need a pull request to share a run |

- The service checks the file, stores it and shows it on the website. It never runs anything
  that was sent in.
- Signing in with GitHub is only needed to put a name on a result. The service asks GitHub for
  the public profile and nothing else.
- Results of benchmarks and the usage statistics are kept apart, with a switch each.
- The published data can be downloaded as a whole, so it doesn't depend on our server.

| Mark | Means |
| --- | --- |
| Reported | The file is complete and holds every call. Nobody has repeated it |
| Repeated | Someone else ran the same version and got about the same |
| Run by us | On our own machine |

**Cheating will happen.** Berkeley researchers got near-perfect scores in
[well-known agent benchmarks](https://rdi.berkeley.edu/blog/trustworthy-benchmarks) without solving
the tasks, and Terminal-Bench [has closed community results](https://github.com/harbor-framework/terminal-bench-2-1)
for now. So every call is public, the check runs where the agent can't reach it, and a new
benchmark is attacked before it is listed. A module is other people's code: it is reviewed, runs
only against throwaway browsers and devices, and its pull request never gets our keys.

**Why people would take part**

- They see how their own setup compares, also without publishing anything.
- Their name stands on the result, the benchmark and every improvement we take from it.
- Open challenges: "get this form below 1.5 seconds".
- A profile page that they can link to.

**Not as much telemetry as possible.** Results of fixed tasks hold no private data, so they can be
complete. Everyday use can show what someone does on their own phone, so it stays small,
separate and off until turned on, as described above.

## Order of work

1. Ten fixed tasks and the runner, on our own phone. No collection.
2. Publish the first release with those results.
3. The switch and the view of what would be sent.
4. Everyday records, once the promise above is reviewed.
