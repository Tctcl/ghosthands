# Shared knowledge about apps

Status: idea, nothing built. Nothing leaves the PC until this is decided.

One person's agent learns the way to Dark theme in Settings. Everyone's agents should know it
from then on. The first visit to an app is the slow one, because the agent has to look, think and
try. With shared knowledge most people never have a first visit.

Related: [knowledge and helpers for each app](knowledge-and-helpers.md), including how a proposal
becomes the default, and the [open benchmark](open-benchmark.md).

## What can be shared

| Learned on a PC | Useful to others | Can hold something personal |
| --- | --- | --- |
| Maps: screens and the taps between them | Yes, the most | Yes, entries can be names, chats or files |
| Adapters: where a value or button is | Yes | Rarely, but areas can cover private content |
| Macros | Sometimes | Yes, typed text. Not shared automatically |

Maps on the PC keep only fingerprints, mixed with a random value that differs on every PC. That
protects the files, and it also means they can't be compared. Sharing needs its own format.

## The filter: only words that belong to the app

A button called "Dark theme" is part of the app. A chat called "Anna" isn't. The app itself can
tell them apart: its own words are in its string resources, and names, messages and file names
are not.

- The helper on the phone looks each label up in the app's resources. If it is there word for
  word, the label is replaced by its resource name, such as `dark_theme_title`. If not, the entry
  is left out. There is no "maybe".
- Resource names work in every language, so a way learned in English works in German.
- Screens are described by the kinds and ids of their elements, never by their text.
- Never included: typed text, positions, pictures, times, phone names, serials, account names.
- Apps that build their screens without resource strings (many games, some web-based apps) share
  nothing at first. Better no knowledge than a leak.

Open question: a personal word can by chance equal an app's own word. The entry then says only
that the app has that word, which is true for everyone.

## Consent

Its own switch, "Share what agents learn about apps", off until the user turns it on. It is not
part of the usage statistics, because it is a different promise. Next to it, a button shows
exactly what would be sent. Apps can be left out one by one. Banking, health and dating apps are
left out from the start.

Which apps someone has is personal too:

- Reports carry no install id, and are sent one app at a time at random moments, so they can't be
  put together into a list of one person's apps.
- To use the knowledge, Ghosthands downloads one file with all common apps. Asking for single
  apps would tell the server what is installed.

## Can it be trusted

Anyone can send a report, so a wrong or malicious one must do no harm.

- The server publishes a way only once several independent reports agree on it.
- A shared way is a hint. `go_to` still checks every screen on the way, stops when one doesn't
  match, and shows every step like any other action.
- Entries that send, pay, delete or accept something are never part of a way. That rule already
  exists for local maps, and it runs again on everything that is downloaded.
- What the PC learned itself always wins over shared knowledge.
- Knowledge belongs to an app version. After an update it is tried, and dropped when it fails.

## What to measure

- How many labels of the 20 most used apps are found in their resources. If it is under half, the
  filter is too strict to be useful and the idea needs another look.
- Time and number of model calls for the same job: first visit, own map, shared map.

## Order of work

1. The filter on the phone, with a local file and the "what would be sent" view. No server.
2. Test it by hand on apps full of private content, and look for anything that slips through.
3. The switch, the upload and the counting on the server next to the statistics.
4. The download, used by `go_to`.
