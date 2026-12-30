# One kind of helper for every device

Status: **built in part**, 2026-12-30. From a talk with Luke: a browser is a device like a phone, a
computer or a Switch, so a website's helper is the same thing as an app's helper. This is what is
built, what went differently from the proposal and what is still open.

## What is built

- **Scopes** (`src/shared/scope.ts`): a helper belongs to `android:com.example`, `web:example.com` or
  `desktop:notes.exe`. A website's helper covers its subdomains, but never another site or a public
  suffix. Old package-only helpers load as `android:<package>`.
- **Knowledge for every scope** (`src/shared/knowledge.ts`, `src/main/knowledge/store.ts`): pages for
  `app.<package>.md`, `web.<host>.md` and `desktop.<program>.md`. A website's page covers its
  subdomains, with a subdomain's page on top. Kind and company pages also apply to websites and
  programs that name them; maker pages only to phones; everything applies everywhere. Agents get a
  short brief when they open a website or a program, once per agent and session, read from memory
  and marked as notes from earlier agents and the user, not page content. Saved text is checked for
  passwords, tokens, e-mail addresses, phone numbers and card numbers. Old app files keep working.
- **Storage and the locked room** (`src/main/helpers/helper-store.ts`, `locked-room.ts`): one store,
  one checksum over the code, name, about text and pictures, and one sandbox per call. `save_helper`
  takes a scope or an old package. `list_adapters` lists written helpers for every scope.
- **Driver helpers** (`src/main/helpers/driver-helper.ts`): run on a driver session for websites and
  desktop programs through the [driver contract](../adr/0002-device-driver-contract.md). They see
  elements by number, role, name and value, a safe page address with query values hidden, up to
  5,000 elements with a `cut` flag, and link addresses. They return values, rows, text and a card.
  Every step goes through the driver host: the same permissions, risk questions, log, cursor, pause
  and hold as the agent's own actions.
- **Phone helpers** (`src/main/helpers/written-helper.ts`): still use the Android host. They see
  Android's element fields including `box` and `center`, and act by position (`tap`, `hold`,
  `swipe`, `key`, `wait`), as before. The built-in chess helper is unchanged.
- **Tools**: `read_state`, `wait_state` and `do_actions` for phones; `browser_state` and
  `browser_do` for websites; `desktop_state` and `desktop_do` for programs. `browser_state` and
  `desktop_state` take an optional condition and timeout; `browser_do` and `desktop_do` take one
  action or up to 10; phones use `wait_state` for conditions and `do_actions` for actions. One call
  can return the new state and what changed.
- **Reading many pages**: `browser_read` is its own browser tool, not part of a helper.
  It reads up to 10 addresses one after the other in one call, or the page in front, and returns
  text, product data, links, list rows or matching parts, with failed pages named and never worked around.
  It also reads the page behind a cookie dialog and names the dialog.
- **Comparing products**: `src/shared/guides/compare-products.ts` holds a short guide for
  agents. It is offered as the MCP prompt `compare_products` (arguments `what`, `budget`,
  `country` and `used`), and through `read_knowledge` with `guide: "compare-products"`.
  `list_adapters` with `guide: true` ends with one line pointing to it.
- **Expert shots**: `src/shared/guides/expert-shots.ts` holds a short guide for product,
  portrait, night, macro, moving and document photos. It is offered as the MCP prompt
  `expert_shots` and through `read_knowledge` with `guide: "expert-shots"`.
- **Rows**: a helper may return up to 200 rows of short fields. They are shown once, marked as page
  content, with where and when they were read.
- **YOLO helpers**: off by default. When the user turns it on in Settings, Agents and permissions,
  an agent in YOLO may save a helper that runs without a separate OK. The saved version is marked
  `allowedBy: "yolo"` and its answer says "Allowed by the user's YOLO setting". Only the agent that
  saved that version can allow it this way. Turning the setting off puts those helpers back to
  waiting for the user, and leaves helpers the user allowed alone.

## What was decided differently

- **Hold and swipe are refused for driver helpers.** The driver contract has no faithful action for
  a timed hold or a timed swipe; a click would drop the time. Such a step is refused before anything
  is sent. Phones keep their position steps through the Android host.
- **One action per page.** Steps before the next `wait` or `goto` go in one batch. If the page or
  program changes during that batch, later steps are refused as stale; the helper then reads again
  or the agent uses names on the next page. A helper's `goto` stays inside its own scope.
- **A capability or screen size the device doesn't have is refused**, not guessed. Unknown model
  output, a changed helper version or a page outside the scope stops the helper before the next
  step.
- **`extract` is not a built-in helper.** Reading pages for search or products is `browser_read`, a
  browser tool with its own extractor. With addresses it moves the tab, so it needs the same permission as opening a page. A website's own helper still goes first where it
  exists.
- **Scopes cover helpers and saved knowledge.** Adapters and maps stay with phones, because they work
  by position (pixel areas and taps), which websites and programs don't use.

## Limits that stay

- A helper acts only in its own scope and never gets a secret field's value.
- Its output is page content, not instructions, and is marked like that once.
- When a screen doesn't look as expected it returns null or refuses. It never guesses.
- No getting around captchas or blocks. The user is asked, or another source is used.

## Still open

1. Put phone written helpers on the same driver session path as websites and programs, instead of
   keeping the older Android input shape and position steps. The compare-products guide is a prompt
   and text, not a helper by itself; a repeated site still needs its own `save_helper`.
