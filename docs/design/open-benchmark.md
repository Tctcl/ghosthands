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

## Order of work

1. Ten fixed tasks and the runner, on our own phone. No collection.
2. Publish the first release with those results.
3. The switch and the view of what would be sent.
4. Everyday records, once the promise above is reviewed.
