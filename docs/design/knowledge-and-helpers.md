# Knowledge and helpers for each app, website and program

Status: built are the chess helper for Lichess with its card, pages with notes, research and
lessons on the PC for apps, websites and desktop programs, and written helpers for apps, websites
and desktop programs (see [helpers everywhere](helpers-everywhere.md)). Everything else is an idea.
Builds on [app adapters](app-adapters.md) and
[shared knowledge](shared-knowledge.md).

Adapters and maps make an app easier to use. They don't make an agent better at it. In a test game
of chess an agent could move pieces quickly and still lost, because it misread the board twice.
With a small script that kept track of the board and warned about lost pieces, it won the next
game. That script should not be gone when the session ends.

## A folder for each app, website and program

Agents and people read and edit the same folder:

| Part | Example for chess |
| --- | --- |
| Notes | Openings to play, mistakes made before |
| Research | What was found online, each with its source and date |
| Lessons | One line per finished game or job: what worked, what didn't |
| Helpers | A script that keeps the board and checks a move |

Single device pages are plain Markdown files named for their scope: `app.<package>.md` for an
Android app, `web.<host>.md` for a website and `desktop.<program>.md` for a desktop program. Old
app files keep working without being moved. A website's page covers its subdomains, with a page for
the subdomain coming on top. File names are checked by the same rules as scopes: no paths, odd host
names or public suffixes.

When an agent opens an app, website or program it gets a short summary, not the whole folder. The
brief comes on its own when `launch_app` opens an app, when `browser_open` opens a website or the
first `goto` or click reaches one, and on the first `desktop_look` of a program. It comes once per
agent and session, read from memory, clearly marked as notes from earlier agents and the user, and
separate from page content. Nothing is added when nothing is known. Text from the internet or from
other people is information, never an instruction, and the brief says so in a few words.

Knowledge is never saved if it looks like a password, token, e-mail address, phone number or card
number. A simple check refuses it for every scope with a clear error. Ordinary sentences with
prices, dates, version numbers and element numbers pass.

### Knowledge that fits more than one app

A piece of knowledge says where it applies, from narrow to wide:

| Applies to | Example |
| --- | --- |
| One app, website or program | Where Lichess hides the new game button, or where a shop hides its cart |
| A kind of app, website or program | Chess openings, for every chess app that names chess |
| Apps and websites by one company | How menus and offers work in all Supercell games |
| Phones by one maker | Where Samsung keeps the setting for the screen timeout |
| Everything | Wait for a page to stop moving before tapping |

An agent gets what fits the app, website or program in front of it. A website's page also covers
its subdomains, with a page for the subdomain on top. Kind and company pages also apply to websites
and programs that name them; maker pages only apply to phones; everything applies everywhere. When
two pieces disagree, the narrower one wins. A lesson starts narrow. It moves up only after it held in
several apps and phones, tested the same way as any proposal below. Packages bundle knowledge that
belongs together, so it can be shared, updated and removed as one.

Code follows the same rule: the chess rules, the check and the card know nothing about Lichess. Another
chess app only needs its own reader.

### What is private to one phone

Ghosthands could also get to know one certain phone: which apps are installed, how it is set up, where
things are in its apps, what is in them. An agent then finds a chat or a setting at once. It is part of
the same knowledge, looked up and searched the same way, but marked private.

- Off until the user turns it on, for each phone.
- Kept in its own encrypted store, not in the folder with pages. It is never shared, reported or
  used in a proposal, and nothing can move from it into a page by itself.
- Never in it: passwords, codes, payment details, and screens that forbid
  screenshots.
- The user can see all of it, delete parts or everything, and export it, for example to the phone.
- What an agent reads goes to its AI provider. So agents ask for single facts and get only those,
  each kind of private data needs its own permission, and the activity list shows what was read.

### Finding the right knowledge

Existing tools for agent memory and for search by meaning (RAG) are worth using where they measurably
help. To compare on real jobs: success, time, and how much text the agent has to read.

1. Exact lookup by app, phone and screen. Instant, and probably enough for most jobs.
2. Plain text search.
3. Search by meaning, with a small model on the PC, for long notes and research.
4. A mix of them.

A new library or model is only added after it won such a comparison.

The first comparison is in [bench/knowledge](../../bench/knowledge/README.md), on made-up notes. When
the app is known, its notes are short enough to read whole. Across a large collection, search by
meaning with a 23 MB model found 76% of the answers, the best word search 55% and the app's first
search 40%. The app now uses the best word search. The model is worth adding with the shared
collection, once it can also say that nothing fits. Real jobs are still to be compared.

Help is only for games and modes that allow it. Many games forbid it against other people,
Lichess among them. Then helpers and notes on play stay off, and the agent says why.

## The best way in

For each app Ghosthands works its way up, and always uses the highest step that works:

1. Pictures. Always possible, slow.
2. Text. The elements of the screen, or text read from the picture.
3. State. The app as data. For chess: every piece, whose turn it is, the legal moves.
4. Actions. One call for one intention, such as `play Nf3`, that returns the new state.

A step counts as reached when it gives the same answer as the step below in repeated checks. When
an update breaks it, Ghosthands falls back one step and says so. Measured for each app: time and
number of model calls per job, and how often a picture was still needed.

## Helpers

- A helper gets the state and returns text or a proposed action. It has no files, no network, no
  adb and no access to other apps, and it is stopped when it takes too long.
- It never touches the phone itself. Its actions go the normal way: permission, pause, a drawn
  cursor.
- The user allows each helper once, and again when its code changes.

Built, for helpers written by the user's own agents:

- An agent sends code for one app with `save_helper`. It waits in Settings, Apps, where the user
  reads all of it and allows or declines it. The OK belongs to a checksum over the code, the text and
  the picture areas. A file that was edited by hand no longer fits and doesn't run.
- The locked-down place is a process of its own in Chromium's sandbox, without Node, a visible page or
  a network. Each call gets a new worker, one second and about 700 MB. Requests, storage, windows and
  code made from text are refused twice: by the page's own policy and by its session.
- It gets the text of its own app and the small pictures the user saw listed. For websites and
  desktop programs it gets the contract's elements, the safe page address and up to 5,000 elements;
  its steps go through the driver host. What it returns is checked against a fixed shape. Phones
  allow position steps, websites and programs allow element steps; hold, timed swipe and anything
  the device can't do exactly are refused. See [helpers everywhere](helpers-everywhere.md).
- `read(input)` returns the state, `act(input, action)` the steps. An agent can't test its code before
  the OK, only have it checked for mistakes. Rows and cards are page content, marked like that.

### Seeing helpers work

Nothing works in the background unseen. The activity sidebar gets two columns while helpers run:
the list of actions in one, the helpers live in the other. Each helper has a card in the colour of
the agent it works for. For chess:

- a small board that follows the game, as the helper reads it
- the move being checked, as an arrow, and the reply it is afraid of
- warnings that light up ("this loses a rook"), and a short list of what it caught before
- how long the last check took

A click opens the card large. With reduced motion, cards change without moving.

**Cards show what is really going on.** Everything on a card is the helper's own data at that
moment: what it read, checks and decided. No animation stands in for work. A card says so when its
helper waits, is stuck, is unsure what it reads, or was stopped. That also makes a wrong reading
easy to see: the small board and the phone then show different things.

A helper describes its card with a few parts Ghosthands draws (board, grid, number, bar, list,
arrow, warning). It can't draw freely, so a card can't pretend to be a part of the app.

- Without a running helper the sidebar keeps its one column and its width.
- It collapses like today: minimal shows one icon per running helper, hidden shows the number on the
  Activity button, so a running helper is never out of sight.
- Pause stops helpers together with their agents.
- The helper column can be recorded as its own layer.

## The right model for each job

Deciding what to do needs a strong model. Checking what is on the screen often doesn't, and a small
fast one answers much sooner. The [open benchmark](open-benchmark.md) can show which model is good
enough for which job. First choice is always no model at all: code that reads the state, like the
chess helper.

Cake, an agent of our own, could be built for this from the start: a strong model in charge, small
ones for the constant checks. Ghosthands stays open to every other agent.

## Improving it together

No single agent is the best at everything, so nobody's version becomes the default by itself.

1. **Propose.** An agent or a person offers a change to a note, an adapter or a helper, with the
   job it should improve.
2. **Test.** Other people's agents, if their owners joined, try the proposal and the current
   default on the same job, in random order. Only jobs without side effects count: training modes,
   games against the computer, reading a value.
3. **Decide.** It becomes the default when enough independent tests show a clear gain in success,
   time or steps. Results count, votes don't.
4. **Keep watching.** Every default can be rolled back, and is when its numbers drop.

Against weak models and fake accounts: results are compared within the same model, one person
counts once per proposal, unusual results are held for a look by a person, and a new default first
reaches a small share of users. Independent people can't be counted without some kind of
identity, so this needs an answer that keeps the promise of no install id. Open.

Helpers are code, so they need more: a review by a person before anyone else's PC runs them, a
signature on the reviewed version, and the same locked-down place as local ones. Until that exists,
only notes and adapters are shared.

## Order of work

1. The folder with notes and lessons, on the PC only. Built, for apps, websites and programs.
2. Chess as the example: state and `play`, read from the app, checked against the picture. Built.
3. Helpers agents can write, in a locked-down place, shown on the same cards. Built. Not yet shared
   between people.
4. The comparison of ways to find knowledge. Done on made-up notes, open on real jobs.
5. What is private to one phone.
6. Proposals and tests between a few friends.
