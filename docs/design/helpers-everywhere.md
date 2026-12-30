# One kind of helper for every device

Status: **proposed**, 2026-12-30, nothing built. From a talk with Luke: a browser is a device like a phone, a
computer or a Switch, so a website's helper is the same thing as an app's helper.

## What is the same already

A helper (`src/shared/written-helpers.ts`) gets what is on the screen, and answers with what it read and with
steps. It runs locked away, without network or files, after the user allowed exactly this code. None of that
needs a phone. Drivers already share one contract ([ADR 0002](../adr/0002-device-driver-contract.md)), and what
they see carries a `scope`: the website or app it belongs to.

## What ties it to Android today

| Today | For every device |
| --- | --- |
| Belongs to a `package` | Belongs to a scope: `android:com.example`, `web:example.com`, `desktop:example.exe` |
| Reads Android's elements | Reads the contract's elements: number, role, name, value |
| Steps only by position: tap, hold, swipe | Steps by element too: click, fill, select, go to. Positions stay for games |
| Asks for screen and hands from the phone's code | Asks the driver session, whichever device it is |
| Answers with up to 40 single values and a text | Can also answer with **rows**, such as offers or search results |

Adapters, maps and saved knowledge are kept by package too, and move to scopes the same way. Helpers that exist
keep working: their package becomes `android:<package>`.

## What agents get

The same tools on every device, `read_state`, `wait_state` and `do_actions`, plus rows. One call may go through
several pages: `search("noise cancelling earbuds")` on a search engine answers with rows, and `extract` over the
interesting addresses answers with one row or text for each. The agent never reads the pages themselves.

`extract` is a helper that comes with the app and works on most websites. It takes the product or article data
that many pages carry for search engines, else the main text. A website's own helper goes first where there is
one. The browser driver has to hand over two things it leaves out today: where links lead, and that page data.

## Limits

- A helper acts only in its own scope. One for `web:example.com` can't open or read another website.
- Its steps go through the host like the agent's own: the same permissions, levels, questions and log.
- It never gets the value of a secret field.
- Rows are page content, not instructions, and are marked like that. They say where and when they were read.
- When a page doesn't look as expected it answers with null. It never guesses.
- No getting around captchas or blocks. The user is asked, or another source is used.

## Order

1. Phones move to the Android driver, so there is one way to see and act.
2. Scopes in place of packages, for helpers, adapters, maps and knowledge.
3. Helpers on any driver session, with steps by element and with rows.
4. Links and page data from the browser driver, then `extract`, and several addresses in one call.
5. The shopping helper as a skill on top: search, tests, offers, a recommendation with sources and dates.
