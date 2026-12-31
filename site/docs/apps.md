---
title: How agents learn your apps
description: Adapters, saved knowledge and helpers let agents read an app's values and use named actions instead of guessing from screenshots.
sidebar:
  order: 17
  label: Apps and helpers
---

Most agents look at a screenshot, think, tap, and look again. Ghosthands lets them read the app instead, and remembers
what they learned for the next time. All of it is in **Settings**, **Apps and websites**.

:::note
Status: **Built and tried on one phone**, a Pixel 7 Pro (2026-12-25). Phone helpers need 0.1.0-alpha.6 or newer. Helpers for
websites and desktop programs are built and tested in code; they need 0.1.0-alpha.7 or newer.
:::

## What an agent can use

From cheapest to most expensive:

1. **Named actions.** `read_state` returns the app's values as text, such as whose turn it is, and `do_actions` does things
   by name, such as `play Nf3`. This needs an adapter or a helper for the app. For a website or a program,
   `browser_state` and `browser_do`, or `desktop_state` and `desktop_do`, use its helper in the same way.
2. **The elements on the screen.** `ui_tree` lists what is on screen with numbers, and `tap_element` taps one.
3. **Text in pictures.** `read_text` reads text in games and videos, on your PC. The first use downloads 13 MB.
4. **A screenshot,** for everything else.

## Adapters

An adapter is a small file that says where an app's values are and what can be done on each screen. Agents write them with
`save_adapter`. You can read, change, export and import them. Adapters are for phones; websites and programs use helpers
and saved knowledge.

While agents use normal apps, Ghosthands also remembers which tap leads to which screen, so `go_to` can walk there again
in one step. It keeps fingerprints of the screens only, never names, messages or other text.

## Knowledge

Agents save what worked, what failed and what they looked up with `save_knowledge`. The next agent that opens the app gets
it. A page can be about one app, website or program, a kind of app such as chess, a company, a phone maker, or
everything.

The pages are plain Markdown files on your PC. You can write in them too, and agents can't change your lines. An agent
that reads a page sends it to its AI provider, so leave out anything private.

## Helpers

Some screens are too much for an adapter, such as a whole game board. An agent can then write a helper: a little code that
reads one app, website or program and suggests actions.

- **Nothing runs before you allow it.** Settings, Apps and websites shows the whole code. When an agent changes a helper,
  you see what changed, and the version you allowed keeps working until you say yes.
- **It runs locked away:** no internet, no files, no other apps, and it is stopped when it takes too long.
- **Its actions go through the agent's steps,** with the same permissions, cursor, pause and activity list.
- **You can look inside.** While a helper works, the sidebar shows what it reads and which parts ran in the background,
  how often and how long.

A helper can still read an app wrongly or tap the wrong thing in it. Only allow code you understand or an agent you trust.

Ghosthands comes with one helper, for chess in the Lichess app. It is for games against the computer. Lichess, like most
games, forbids help against other people.

## Tokens

Agents pay for everything they read. That is why they get a short list of tools when they connect, about 2,000 tokens, and
ask for the others with `more_tools`. **Settings**, **Agents and permissions** shows the calls and tokens of each agent.

The numbers are estimates: four characters count as one token, and pictures count by their size. They cover what
Ghosthands and the agent exchange, not what the model thinks.

Next: [Script API](../script-api/).
