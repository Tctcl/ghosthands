# The screen as text

Status: idea from Luke, 2026-12-25. Not built. Order and open points are at the
end.

An agent should be able to read what is on the screen in a few short lines and
only look at a picture when the words are not enough. Text is faster to read,
costs far less, and names things the agent can act on at once.

Example for a home screen:

```
Home screen, page 1 of 3. Pixel Launcher.
Folders: Games (4 apps), Work (6 apps), Photos
Apps: Phone, Messages, Chrome, Camera
You can: open any of these by name, swipe up for all apps, swipe down for
notifications, swipe left for the next page
Not described: a picture widget at the top
```

## Three layers

Each layer runs only when the one before it is not enough.

1. **The phone's own labels.** Android already names buttons, folders and lists.
   `ui_tree` returns them as a flat list with positions. The summary groups
   them, drops what nobody acts on, and adds what the app or launcher is known
   to do. No model is needed.
2. **The text reader.** `read_text` finds words in games, videos and pictures.
   It runs on the parts of the screen the labels do not cover.
3. **A small vision model on this PC.** It says what the text cannot: what kind
   of screen a game shows, what is happening, what a picture without a label is.
   It is off until the user turns it on.

What the agent can do on a screen comes from places that know it: the elements,
the app's adapter, and the ways learned by `go_to`. The vision model may suggest
what something is. It never decides what is safe to tap.

## Watching the video

The app already decodes the phone's video, so no screenshots are needed. It
compares small versions of the picture and wakes a layer only when something
changed and then settled. A still screen costs nothing.

- The latest summary is kept, marked with its age, and returned at once.
- When the picture changed since then, the agent is told so instead of getting
  an old answer.
- Values that must be fast and exact, such as elixir or a health bar, stay with
  adapters. A general model is not the tool for them.
- Watching starts when an agent with view permission uses that screen, stops
  when it stops, and is shown like every other capability in use.

## Which model

- One small default that runs on most PCs, downloaded once after the user agrees,
  as with text and speech.
- Or the user's own: an address and a model name. Ollama, LM Studio and the
  llama.cpp server offer the same kind of address, so one setting covers them.
- Pictures of the phone go to that address. An address on another computer needs
  a clear warning, because private messages can be on the screen.
- The user sees how long the chosen model takes per picture, measured on this PC.
- If it is slow, busy or wrong, the first two layers still work without it.

## What must be measured first

- How often layers 1 and 2 are enough, over home screens, settings, lists,
  dialogs and games.
- Words sent to the agent: summary against `ui_tree` against a screenshot.
- Time per picture and memory for each candidate model, also while a game runs
  on the same graphics card.
- How often the model says something false. A wrong summary is worse than none,
  because the agent will believe it.

## Order of work

1. The summary from labels, for any app, plus known launcher gestures.
2. Text from the picture where labels are missing.
3. Kept summaries and "what changed since you last looked".
4. The setting for the user's own model.
5. A default model, once the measurements pick one.
