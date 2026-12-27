# Apps as tools

Status: core agreed 2026-12-24. Built since: the screen helper, adapters with
values, conditions, actions, routines and rules, maps with `go_to`, and the
page under Settings. The format agents see is in `src/shared/adapters/guide.ts`
and replaces the template below where they differ.

Decided while building:

- An app's actions are called through `do_actions` instead of appearing as
  tools of their own. Many agents read the tool list only once.
- Maps are stored apart from adapters, so sharing an adapter never shares a map.
- A routine is an adapter action with parameters. When a step fails, the agent
  is told which one, does it, and saves the corrected adapter.
- Teaching uses the agent's last screenshot. On a live screen a number can
  change between looking and teaching, which stored a 0 as a 9 in the first try.

Measured on 2026-12-24 by playing the recording of the third training fight on
an emulator, with digits taught from the second fight:

- 109 looks at elixir and both tower numbers in 42 seconds, 0.16 s each. The
  agent took 5 screenshots in the same fight.
- 180 readings right, 21 unsure, 5 at the moment of a change, 1 a fifth of a
  second ahead of the hand-made list, which has half-second steps.
- A rule on "elixir >= 5" acted within about half a second. The agent's own
  moves were 6 to 8 seconds apart.

A recording can't react, so this shows reading and timing, not better play.

Text and speech, compared on 2026-12-25 on a Ryzen 7 1700X:

| Test                                                          | Result                                     |
| ------------------------------------------------------------- | ------------------------------------------ |
| PaddleOCR, numbers of the third training fight, nothing taught | 158 of 162; the other 4 were a 0 read as o |
| PaddleOCR, texts of 10 Settings screens, English and German   | 149 of 166 exactly the same                |
| Time for one number, and for a whole screen                   | 10 to 17 ms, and about 1.3 s               |
| Whisper base (57 MB), 4 English sentences, with and without noise | same words as small (181 MB), 3 s each |
| Whisper small                                                 | 11 s each                                  |

- The fight recording played again on an emulator with nothing taught: 181 of
  188 readings right, 5 at the moment of a change, 2 within half a second of
  one, none unsure.
- Where a number is expected, o counts as 0. So `text` is now the first choice
  for numbers too, and `shapes` is for fonts it misreads.
- Of the 17 texts that differed, 9 differ only in the kind of dash or dots. The
  rest have a wrong letter or are missing.
- With a fixed language, Whisper invents a sentence from pure noise. Its own
  certainty was lower then, so such words are marked as not certain.
- The sentences were spoken by the voices built into Windows. German and real
  recordings are not tested yet.

Also built: `screenshot` with `area` hands an agent one part of the picture.

Not built: testing an adapter on a recording from inside the app.

The first time, an AI uses the app. After that, the app has an API.

While agents work, Ghosthands learns which screens an app has, what leads
where, and which values matter. It stores this as an **adapter** and offers it
to every agent as tools: `play(knight, left)` instead of a screenshot and a tap
at some position. Every run makes the next one faster and cheaper.

## The core

1. **Apps become tools.** When an app opens, the agent gets that app's
   actions and values. They go away when the app is left.
2. **Maps that draw themselves.** Every run records screens and the ways
   between them. "Go to Internet settings" is then a walk without AI.
3. **Learn once, then replay.** A solved task becomes a routine with
   parameters. When a step no longer fits, the agent is asked about that step
   only, and the repair is saved after it worked.
4. **Actions that check themselves.** Each action returns what changed:
   "elixir 7 to 4, knight on the left". No screenshot to confirm.
5. **The phone speaks up.** An agent can sleep until a condition is true, and
   ask what happened in the last seconds.

## What was tested

All on 2026-12-24, with throwaway scripts and no AI in the loop.

| Test                                                    | Result                                          |
| ------------------------------------------------------- | ----------------------------------------------- |
| Read all elements of a screen, today (`uiautomator dump`) | about 2,600 ms                                |
| The same with a small helper that keeps running         | 2 to 6 ms, when the screen is calm              |
| Map the Settings app for one minute                     | 12 screens, 11 ways                             |
| Recognise a screen when coming back to it               | 13 of 13                                        |
| Walk learned paths again                                | 6 of 6, 3 to 7 seconds each on a slow emulator  |
| Group a 10 minute game recording into screens           | fights, victories, lobby and chests each grouped |
| Read numbers in a fight it had not seen                 | elixir 67 of 67, left tower 82 of 84            |

What went wrong, and what follows from it:

- Two different dialogs in the game counted as one screen, because they share
  a dimmed background. Pictures alone are not enough for dialogs: their text
  and buttons must count too.
- The first mapping runs failed because they didn't wait for a tap to take
  effect. Every action must wait for the change it expects.
- Both wrong tower readings were single frames in which the number shook. A
  value counts only after two equal readings.
- The text recognition built into Windows missed nearly all of the game's
  outlined digits. Games need their own digit shapes.

One app and one game are a small sample. Real phones, long lists, web content
and app updates are not tested yet.

## How a screen is recognised

- **Normal apps:** the kinds and ids of the elements and the screen's heading.
  A running helper on the phone reports them and says when the screen changed.
  It is started through adb like the sound helper, and nothing is installed.
- **Games:** the parts of the picture that stay the same, plus text for
  dialogs.
- **Not sure means unknown.** The agent is asked to look. A wrong map is worse
  than none.

## What a map must never hold

Maps are meant to be shared, so they hold structure and no content.

- Headings are compared by fingerprint, not stored as text.
- Entries in lists the user fills, such as chats, contacts and files, become a
  parameter ("open the chat called ...") and are never stored by name.
- Typed text and passwords are never stored.
- Before an adapter is exported, the user sees every text in it.

## Later, on top of the core

- **Several brains:** rules react without AI, a small model picks the moves, a
  large one plans and rewrites the rules between rounds.
- **Learning by watching:** the user plays or works, and Ghosthands builds the
  adapter from it.
- **Playing together:** the user steers, the agent does one part or coaches.
- **Parallel tries and stopped time:** several emulator copies try different
  ways, or an emulator is frozen while a model thinks. Emulators only, and
  offline apps only.

## Parts of an adapter

Ghosthands writes adapters by itself while agents work. People can still read
and edit them. An adapter is one JSON file, like a macro or a game profile. It holds data
only, never code, so a shared adapter can be read and checked before it runs.

| Part        | What it says                                                          |
| ----------- | --------------------------------------------------------------------- |
| `app`       | Package name, and the app versions and screen shapes it was tested on |
| `ways`      | Which action leads from which screen to which                         |
| `routines`  | Solved tasks with parameters, made of actions                         |
| `screens`   | How to recognise each screen, from a few small picture parts          |
| `values`    | What to read on a screen, where, and how                              |
| `actions`   | Named things to do, with parameters, made of taps and swipes          |
| `rules`     | Optional reflexes: when this value is so, do that action              |
| `notes`     | Short advice for the agent: goal, order, what to avoid                |
| `stop`      | Screens where everything halts: purchases, sign-in, real opponents    |

Positions are fractions of the screen. A screen can hold one layout per screen
shape, because games move things between a long phone and a tablet.

### Ways to read a value

From cheapest to most expensive. An adapter names one for each value.

| Reader     | For                                         | Needs              |
| ---------- | ------------------------------------------- | ------------------ |
| `element`  | Normal apps: text from the UI tree          | nothing new        |
| `color`    | Is a button active, is a slot empty         | nothing new        |
| `bar`      | How full a health or loading bar is         | nothing new        |
| `shapes`   | Digits and words in a game's own font       | nothing new        |
| `picture`  | Which of these known pictures is it (cards) | nothing new        |
| `text`     | Any other text, and numbers                 | PaddleOCR          |
| `crop`     | Hand the agent just this part of the picture | nothing new       |

A reader may say `unsure`. It never guesses, and the agent sees `unsure` too.

### Template

```json
{
  "schemaVersion": 1,
  "name": "Clash Royale training",
  "app": { "package": "com.supercell.clashroyale", "testedOn": ["1080x2340"] },
  "notes": "Destroy the king tower. Put a Giant in front and Archers behind.",
  "screens": {
    "fight": {
      "when": { "picture": "elixir-drop", "area": [0.2, 0.96, 0.08, 0.04] },
      "perSecond": 10,
      "values": {
        "elixir": { "read": "shapes", "set": "digits", "area": [0.27, 0.96, 0.06, 0.02], "range": [0, 10] },
        "enemyLeft": { "read": "shapes", "set": "digits", "area": [0.16, 0.165, 0.09, 0.017] },
        "card1": { "read": "picture", "set": "cards", "area": [0.23, 0.87, 0.16, 0.08] }
      },
      "actions": {
        "play": {
          "params": { "slot": ["card1", "card2", "card3", "card4"], "place": ["left", "right"] },
          "needs": "elixir >= cost(slot)",
          "do": [{ "swipe": { "from": "$slot", "to": "$place", "ms": 350 } }]
        }
      }
    },
    "victory": {
      "when": { "picture": "ok-button", "area": [0.36, 0.83, 0.28, 0.06] },
      "actions": { "continue": { "do": [{ "tap": [0.5, 0.857] }] } }
    }
  },
  "rules": [
    { "on": "fight", "when": "elixir == 10", "do": "play card1 left", "atMostEvery": 3000 }
  ],
  "stop": ["shop", "sign-in", "multiplayer"]
}
```

`needs` and `when` allow comparisons, `and`, `or` and a fixed list of
functions. They are parsed by Ghosthands and never evaluated as code.

## What an agent does with it

| Tool            | What it does                                                            |
| --------------- | ----------------------------------------------------------------------- |
| the app's own   | Its actions and routines, offered while the app is in front             |
| `go_to`         | Walks to a known screen                                                 |
| `list_adapters` | Adapters for the app in front, with their notes, values and actions     |
| `read_state`    | The current screen and all values as short text                         |
| `wait_state`    | Waits until a condition is true, then returns the values                |
| `do_actions`    | Runs up to ten named actions, each after its own condition              |
| `set_rules`     | Turns the adapter's rules on or off, and changes their numbers          |
| `save_adapter`  | Stores an adapter the agent wrote, marked with the agent's name         |

This also splits the work. Rules react within a frame or two without any model.
A small, fast model can choose cards from a line of text. A larger model only
sets the plan between fights. Ghosthands doesn't choose an agent's model; that
is set where the agent runs.

## Remembered ways

`achieve` is the first thing an agent tries for a routine result. It takes a
goal, `done_when` (a text and optional checked state that should only be on the
screen once the goal is reached), and a short list of `values` that may be
typed, by key.

- If the goal is already done, it returns done in 0 steps.
- If a way for this goal was learned before, Ghosthands opens the app and replays
  it step by step. Before each step it reads the screen, checks that the app is
  still in front, and finds the target. A missing or ambiguous target, a changed
  switch state, a step that changes nothing, another app in front, or more than
  12 steps stops the replay and hands the screen back. Unless the way stopped at
  a risky step, Ghosthands starts a new recording seeded with the steps that
  worked, so the agent can finish and replace the old way.
- If the goal is new, it returns `do_it` and records the agent's own taps,
  typing, back and enter on that phone. When the agent does the steps once and
  calls `achieve` again, the way is saved. A way longer than 12 steps is not
  saved. Calling `launch_app` while recording makes the way belong to that app
  and drops steps before the launch.

Ways are stored in the `ways` folder, one JSON file, validated on load. They
hold only salted fingerprints of targets and goals, never screen text, goal
text or typed text. A type step stores only the value key and the field's
resource id and class, and requires a focused text field. Typed text becomes
the key of the value it equals; typing anything else leaves the way unsaved and
says why. Switches and checkboxes are kept with their state from before the
tap. Steps that would send, buy, delete, post, call, install, sign out or
confirm are never recorded or replayed: the way stops before such a step
(including dialog buttons, Enter in a chat or form field, and text with a line
break), is saved with `handsBack`, and replay hands back with the same reason.
Typing into password fields also ends the way before that step. Another agent,
the user touching the phone, a swipe, a macro or another control action ends the
recording as not learnable; scrolling is allowed. Replayed steps go through the
same pause, takeover, level, cursor and action-log checks as `go_to`. Deleting
an app's map also deletes its ways.

## Teaching one by hand

For games, or when something was learned wrongly:

1. The user or an agent opens the app and uses it once. Ghosthands collects
   the different screens it sees.
2. For each screen, mark the parts that matter by drawing boxes on it.
3. Ghosthands groups the shapes it finds in number boxes. Someone names each
   group once ("this is a 7"). In the test above that was nine shapes.
4. A test run on a recording shows every reading next to its picture, so
   mistakes are found without the phone.

## Rules that stay

- **Never hidden.** Watched boxes are outlined on the screen, the presence
  badge says "watching", and each action is drawn and listed with the adapter's
  name. Rules show as their own runner. Pause all stops them.
- **Permissions.** Watching needs *view*, actions and rules need *control*.
- **Unknown screen means stop.** Rules and actions run only on a screen the
  adapter recognises. Otherwise the agent is told and looks for itself.
- **Real opponents.** Many online games ban automation, so adapters shipped
  with Ghosthands stop before matches against real people. The Clash Royale
  example covers the training fights only.
- **Pictures stay local.** Game graphics belong to their makers. Adapters
  in this repository describe where to look, and the shapes are learned on the
  user's own device.

## Text and speech

General text recognition is needed for app text outside the UI tree and for
long texts in games. Speech lets agents without audio support use `listen`.

| Choice                      | For    | Why                                                                              |
| --------------------------- | ------ | -------------------------------------------------------------------------------- |
| Our own shape matcher       | Games  | Tested above, no new dependency                                                   |
| PaddleOCR small models (suggested) | Text | About 12 MB of models by third-party listings, works on Windows and Linux |
| Tesseract                   | Text   | Well known, but made for documents. Not tested here yet                           |
| whisper.cpp (suggested)     | Speech | MIT, many languages, works without a graphics card                                |
| Parakeet v3                 | Speech | Reported faster and more accurate for European languages. Licence to be checked   |

Before either is added: compare both text engines on the same game and app
crops, compare both speech engines on German and English phone sound, and
check the licences at the source. Models are downloaded when first needed, not
shipped in the installer. Engines run in their own process, so the window's
strict CSP stays as it is.

## Order of work

1. The running screen helper, used by today's `ui_tree`, `find_element` and
   the waits. Useful at once, even without adapters.
2. Maps for normal apps: record while agents work, `go_to`, self-checking
   actions, watched areas and maps visible in the app.
3. Values and named actions for games, with the Clash Royale training fights.
4. Routines that replay and repair themselves.
5. App tools that appear with the app, conditions to wait for, looking back.
6. The editor and sharing.
7. Text recognition, speech, and the ideas from "Later".

Proof after step 4: an agent does a task once in a normal app, and Ghosthands
repeats it with no AI calls. The same training fight as on 2026-12-24 is then
played again, comparing time and agent calls.
