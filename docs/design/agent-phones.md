# A phone of its own for every agent

Status: direction agreed 2026-12-25 for alpha 7. Built so far: giving a phone,
a token for each agent, the live view, risky actions, and the checks under "Safer taps". Tried on a
Pixel 7 Pro with a scripted agent; not yet with one of the four agents below.

An agent gets a phone the way a new colleague does: it is theirs to use, and everyone can see
what they do with it. Your own phone stays yours.

This works for any agent that speaks MCP. Nothing is made for one agent only. The ones to make
really nice are Claude Code, Codex, OpenCode and Gemini CLI.

## Giving an agent a phone

- Pick a spare phone or an emulator and choose **Give to an agent**. That agent may then look at
  and control it without asking each time, and it can't use any other phone.
- Camera, microphone, notifications, files and clipboard still ask first, as everywhere.
- Things that always need a click, such as pairing a phone, still need one.
- You can take the phone back at any time. That stops the agent at its next step.
- No other agent or script can use the phone while it is given away.
- An agent without a serial in its call gets its own phone, so it never has to choose.

A phone can only be given to an agent that Ghosthands recognises again. Today most agents share
one token and are told apart by a name they choose themselves, which another agent could copy.
So adding Ghosthands to an agent from the app creates a token for that agent alone, and no other
agent can take the name of one that has its own token. Agents added before keep working with the
shared token; pressing **Update** gives them their own.

## Easy for common agents

- One click adds Ghosthands to Claude Code, Codex, OpenCode, Gemini CLI, Cursor and VS Code. This
  exists, and each gets its own token, name and colour.
- A check after adding: did the agent connect, and does it see the tools?
- Each of the four is tested with the same small job, and the guide says what was tested.

## Risky actions

Built, tried with a scripted agent on an emulator: before a tap that spends money, deletes an account
or erases the phone, Ghosthands asks you about exactly that button. It names the button, the app and
the phone, and the question leaves the button visible.

- It asks every time, on every phone and for every agent, also on a phone you gave to one.
- After your yes it looks at the screen again. If the button changed, nothing is tapped.
- If you answer after the agent stopped waiting, your click still counts for two minutes, once.
- It covers taps by position, by element and by long press, `go_to`, macros an agent runs, input sent to
  several phones, and Enter on a button that has the focus.

The check goes by the words on the button, in English, German, French and Spanish. It is a safety net,
not a guarantee. It doesn't see:

- buttons that are only a picture, or words it doesn't know,
- swipes such as "slide to pay",
- taps made by adapters and rules, because games need those fast,
- phones where the fast screen reader doesn't run, for taps by position.

## Safer taps

- **Numbers from an old list.** `tap_element` with a number looks at the screen again. If it is
  another screen, or it isn't certain which element was meant, nothing is tapped and the agent
  gets the new list. The app does this, so agents spend no tokens on it. Built.
- **Lost connection.** If the screen's connection drops during a tap, the agent is told that the
  result is unknown and to look first. Built.
- Taps by position are not checked, because games need them fast.

## Without the full app

Built, tried with a scripted agent on an emulator: an agent can use Ghosthands without the user
opening the app first. When the agent needs
a phone, Ghosthands starts in the tray and shows a small **live view** instead of the full window.

The live view is for watching, not for working. It has:

- the phone's screen with the agent's cursor,
- what the agent is doing now,
- **Pause**, and a button that opens the full app.

It has no settings, tools or canvas, and that stays so. Permission questions are answered in
Ghosthands' own window, where an agent can't press the button.

Closing it pauses every agent, so nothing goes on unseen. If the user quits Ghosthands, a connected
agent can't start it again.

Planned: the same view is meant to be the maximised MCP App card inside an agent's chat, so there is one
view to look after. Two things to find out first: which agent apps show such cards, and whether
the card can play the live video smoothly. If it can't, the card shows the status and a button
that opens Ghosthands, and no choppy video.

## Watching from elsewhere

The server stays on `127.0.0.1`. An agent program with its own remote access can show the helper
card and a pause button in its window. That window is the live view below, as an MCP App. It must
never carry a phone's picture without a separate yes.

## Later

- Running without a desktop window, on a small home server. The rule that nothing happens unseen
  needs a new answer first: who sees it when there is no window?
- Emulators on a server: some apps refuse them, and the licence for Google Play services there is
  unclear. A cheap real phone is the better start.
- Shared knowledge between people moves to alpha 8.
