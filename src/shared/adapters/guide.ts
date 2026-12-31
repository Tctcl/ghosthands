/** The three-lane runner example in the guide, so tests can check it is a valid adapter. */
export const RUNNER_EXAMPLE = `{
  "package": "com.example.runner",
  "name": "Runner",
  "fast": true,
  "points": { "left": [0.2, 0.85], "right": [0.8, 0.85], "jump": [0.5, 0.75] },
  "screens": {
    "run": {
      "when": [{ "area": [0, 0, 0.1, 0.05], "color": [40, 180, 90] }],
      "values": {
        "laneLeft": { "read": "picture", "set": "obstacles", "area": [0.24, 0.38, 0.12, 0.18], "looks": 1 },
        "laneCenter": { "read": "picture", "set": "obstacles", "area": [0.44, 0.38, 0.12, 0.18], "looks": 1 },
        "laneRight": { "read": "picture", "set": "obstacles", "area": [0.64, 0.38, 0.12, 0.18], "looks": 1 }
      },
      "actions": {
        "left": { "about": "Move to the left lane", "do": [{ "tap": "left" }] },
        "right": { "about": "Move to the right lane", "do": [{ "tap": "right" }] },
        "jump": { "about": "Jump over a low obstacle", "do": [{ "tap": "jump" }] }
      }
    }
  },
  "rules": [
    { "when": "laneCenter == 'low'", "do": "jump", "atMostEveryMs": 50, "wait": false },
    { "when": "laneCenter == 'wall' and laneLeft == 'clear'", "do": "left", "atMostEveryMs": 50, "wait": false },
    { "when": "laneCenter == 'wall' and laneLeft != 'clear' and laneRight == 'clear'", "do": "right", "atMostEveryMs": 50, "wait": false },
    { "when": "laneCenter == 'wall' and laneLeft != 'clear' and laneRight != 'clear'", "do": "jump", "atMostEveryMs": 50, "wait": false }
  ]
}`;

/** How to write an adapter, for agents that ask. Kept out of the tool list so it costs nothing until needed. */
export const ADAPTER_GUIDE = `An adapter teaches Ghosthands one app, so you read "elixir 4" instead of a screenshot and say "play card1 left" instead of coordinates.

1. Take a screenshot of each screen that matters. All positions are fractions: x / width, y / height. A box (area) is [left, top, width, height].
2. save_adapter with this shape. Saving again replaces it but keeps what was taught.
{
  "package": "com.example.game", "name": "Example", "notes": "What to do here, in a few sentences.",
  "points": { "card1": [0.31, 0.9], "left": [0.2, 0.55] },
  "tables": { "cost": { "giant": 5, "archers": 3 } },
  "screens": {
    "fight": {
      "when": [{ "area": [0.2, 0.96, 0.08, 0.03], "set": "marks", "label": "elixir_drop" }],
      "values": {
        "elixir": { "read": "text", "area": [0.27, 0.96, 0.05, 0.025], "range": [0, 10] },
        "tower": { "read": "shapes", "set": "digits", "area": [0.16, 0.17, 0.09, 0.02] },
        "card1": { "read": "picture", "set": "cards", "area": [0.24, 0.87, 0.15, 0.07] },
        "health": { "read": "bar", "area": [0.1, 0.1, 0.3, 0.01], "color": [230, 60, 90] },
        "ready": { "read": "color", "area": [0.4, 0.9, 0.2, 0.03], "color": [60, 140, 255] }
      },
      "actions": {
        "play": { "params": [{ "name": "slot", "values": ["card1"] }, { "name": "place", "values": ["left"] }],
                  "needs": "elixir >= cost[slot]", "do": [{ "swipe": { "from": "$slot", "to": "$place", "ms": 300 } }] }
      }
    },
    "shop": { "when": [{ "area": [0, 0, 0.2, 0.05], "set": "marks", "label": "shop_title" }], "stop": true }
  },
  "rules": [{ "when": "elixir == 10", "do": "play card1 left", "atMostEveryMs": 2000 }]
}
3. Teach it from a screenshot you just took: it is used as it is, so nothing can change in between. teach_adapter with label for marks and cards. "text" values need no teaching: the box holds one line, and range says that it is a number. Only if a game's own font is misread, use "shapes" and teach its digits with text: say what the box reads, such as 560, until every digit was seen. Fit the box to the text with a little space around it, and leave bars and icons out.
4. read_state shows what Ghosthands sees. A clock such as 2:45 is given in seconds: 165. null means it isn't certain: teach another example or move the box.

when: a screen is recognised if all its marks are there. Pick small parts that never move or change.
Normal apps need no boxes and no teaching. Use the elements ui_tree shows, by text, id or description:
"when": [{ "element": { "id": "note_list" } }], a value { "read": "element", "element": { "id": "count" } }, and routines with parameters:
"add_note": { "params": [{ "name": "title" }], "do": [{ "tap": { "element": { "description": "New note" } } }, { "type": "$title" }, { "key": "back" }], "expect": "..." }
A parameter without values takes any text: do_actions with add_note "Buy milk". When a step fails you are told which one: do it yourself, then save the corrected adapter.
Steps in do: tap, hold (with ms), swipe, wait, type, key (back, enter), goTo (a screen go_to knows). expect: a condition that shows it worked.
Conditions: == != < <= > >= and or not + - and table[value]. Something unread is never true.
Mark screens with "stop": true for purchases, sign-in and matches against real people. Nothing is done there.

A fast three-lane runner:
${RUNNER_EXAMPLE}
The three lane boxes sit well ahead of the runner, so looks 1 has time to act before the obstacle arrives. Teach the obstacles set with clear, low and wall.
"fast": true makes Ghosthands look on every new frame while rules run, up to 60 times a second, never two looks at once and always on the newest frame. Without rules or without fast it looks ten times a second as before.
"looks": 1 on a color or picture value counts the first reading while rules run. The default is 2 equal readings.
A rule with "wait": false does not wait for an effect after its steps are sent, so other rules can act right after it. Only these rules may use atMostEveryMs down to 50; otherwise the least is 200. Two actions never overlap on the touch screen.
read_state shows one short line for running rules: the middle and slowest time in ms, split into wait, read, decide and send, from the frame's arrival to the input being sent. After a run it keeps that line as the last run's until the next run starts.
rules_replay runs changed rules against a kept moment of the last 5 seconds in memory while rules ran and says what they would have done and when. A moment is kept when the screen leaves a screen where rules can act or the rules end. The last 5 moments per display are kept for up to 15 minutes; moment 1 is the newest, and the result lists the moments, how long ago and which screen followed each. It keeps values, which rule acted and small pictures of the boxes, never touches the phone, writes nothing to disk and never uses a screen marked stop. Pass rules to try new ones, or leave them out to use the saved rules. After a crash, change the rules and call rules_replay to see what they would have done in the seconds before it, then save what works. Turn rules on for a few seconds first so there is history.`;
