# Browser driver: spike design

Status: **accepted as the plan for the spike**, 2026-12-27. Managed browsers and the
user's own browsers (with the extension in `extension/`) are built as an early feature, off by
default, see [As built](#as-built). Follows the [driver contract](../adr/0002-device-driver-contract.md).

The spike answers one question: can an agent use a browser with fewer calls and
tokens than Playwright MCP, while every action is checked and drawn?

## Two ways in

| | Managed browser | Your own Chrome tabs |
| --- | --- | --- |
| Started by | Ghosthands, with its own profile | You |
| Signed in as | Nobody, until you sign in there | You |
| Connection | `--remote-debugging-pipe` | Our own extension |
| Closed at the end | Yes | Never |
| In the spike | First | Second |

**Managed.** The core starts an installed Chrome, Edge or Chromium with `spawn`
and an argument array. The pipe is only open to the process that started the
browser, while a debugging port would let any local program in. It is plain
JSON over two pipes, so it needs no new dependency.

**Your own tabs.** Since Chrome 136 the debugging switches
[are ignored for the default profile](https://developer.chrome.com/blog/remote-debugging-port),
which leaves two ways:

| | Our own extension | Chrome's remote debugging setting |
| --- | --- | --- |
| How | `chrome.debugger` on chosen tabs | `chrome://inspect/#remote-debugging`, [Chrome 144 or newer](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/configuration.md) |
| Reach | Only tabs you hand over | The whole browser |
| Work for us | An extension, its store review, a safe link to the core | Little |

**Decision: we build our own extension** in this repo, loaded unpacked during
development and published when it is ready for users, because "this tab, not my
bank" is the promise we make. Chrome's remote debugging setting is only for the
spike and internal tests, never for users.

## Observing

A numbered list of what can be read and used, as text:

```
state b7f2  shop.example/cart  "Your cart"
1 link "Continue shopping"
2 textbox "Voucher"
3 button "Check out"
text: Total 42.00 EUR
```

- Built from the accessibility tree and layout, including open shadow roots and
  frames from other sites. The spike compares `Accessibility.getFullAXTree` with
  `DOMSnapshot.captureSnapshot` for time, size and gaps, then keeps one.
- Numbers stay the same while the element lives, so changes can be sent alone.
- After an action the answer holds only what changed, or the whole list when
  that is shorter.
- Long pages are cut with a count of what is missing, and can be searched.
- Pictures only on request, for canvas, charts and layout.
- Password and card fields are listed without their value.

**State id.** It covers the document (frame and loader id) and a change counter
from an observer in an isolated world. Before an action the driver finds the
element by its backend node id, compares role, name and frame with what the
agent saw, and checks that a click at that point would reach it. A covered or
changed button gives `stale`.

## Acting

One tool takes a list:

```json
{ "state": "b7f2", "actions": [
  { "fill": 2, "text": "WINTER" },
  { "click": 3, "expect": "navigation" } ] }
```

- First set: `click`, `fill`, `select`, `press`, `scroll`, `goto`, `back`, `wait_for`.
- Real input events through the browser, not `element.click()` in the page.
- Settled means no navigation running and no relevant change for a short time,
  with an upper limit. The answer says which of the two ended the wait.
- Dialogs, new tabs, downloads and file choosers come back as events in the
  answer, so nothing hangs.
- No tool for running JavaScript in the spike. It would go around every check.

## Being seen

- **Managed:** the page's picture comes through `Page.startScreencast` into a
  Ghosthands panel. The cursor and ripple are drawn there, as for phones.
- **Your own tabs:** you look at Chrome itself, so the cursor has to be there. The
  spike tries the browser's own `Overlay` drawing first, because a page can't
  touch it. An element added to the page is the fallback. If neither is reliable,
  attached tabs must also be open as a panel.
- A handed-over tab sits in a tab group with the agent's name and colour.
- Typing or clicking in the tab yourself holds the agent, as on a phone.

## Safety

- **Rights per site.** A permission is agent, tab and website. A move to a new
  site, also by redirect, stops the batch and asks.
- **Never:** `chrome://`, `file://`, extension pages, the web store, other
  profiles, reading cookies or saved passwords.
- **Page text is untrusted.** It is marked as page content in the answer and can't
  change a permission. That lowers the risk of planted instructions and does not
  remove it; rights per site and the click for risky actions limit the damage.
- Risky buttons (`risky.ts`: paying, deleting an account) need a click each time.
- Web security and CSP stay on.

## What we borrow from NOCA's controllers

| NOCA | Here |
| --- | --- |
| Controllers are separate services; the agent holds only a token for its own target | The core holds the browser connection. Agents never get a debugging address |
| The desktop controller binds actions to a `state_id` | The same for pages, which NOCA's browser controller doesn't do |
| One lock per browser session | One write lease per tab |
| Terminal and browser tokens open the whole service | Rights per agent, tab and site |
| The shipped browser config [turns off web security and bypasses CSP](https://github.com/NVIDIA/NOCA/blob/HEAD/controllers/browser_controller/README.md) | Not taken |

## Measuring

Against Playwright MCP with its default settings, and NOCA's browser controller
where a task can be run fairly on both. Own local pages, fixed versions, the
result read from the test server.

1. **Without a model:** the same scripted tasks through each tool. Calls, size of
   answers in tokens, time per action. Cheap, repeatable, can run in CI.
2. **With a model:** the same agent and prompt, at least ten runs per task. Success
   first, then calls, tokens, time and cost.

Outside reference, not our result:
[agent-browser-benchmark](https://github.com/umutc/agent-browser-benchmark) had
Playwright MCP on Chrome pass 131 of 131 runs with a median of 57k input tokens
and 13 s. Success is already high there, so on easy tasks we can only win on
cost, and our own set needs harder pages: changing lists, slow loads, frames.

## Done when

- The conformance suite passes for managed browsers.
- Ten tasks run without a model against Ghosthands and Playwright MCP, with
  raw results.
- Four managed browsers work at once without mixing actions.
- There is a written answer on the extension, the cursor in your own tabs and
  which snapshot source to keep.

The spike fails, and we rethink, if checked batches don't save calls and tokens
at the same success rate.

## As built

First written 2026-12-27. Updated 2026-12-30 for shipping the extension with the app,
the settings switches, helper tools and page reading.

Managed browsers are built, and so are the user's own browsers. The extension is in
`extension/` and builds for Chrome/Edge 125+ and Firefox 140+; `pnpm build` builds it and
electron-builder copies it to `browser-extension/chrome` and `browser-extension/firefox`
in the app's resources. `extension/real.browser.ts` tests the real extension in a real
headless Chrome. `extension/real.firefox.ts` (`pnpm test:firefox`) tests the real
extension in a real headless Firefox when Firefox is installed. The first half of the
benchmark, without a model, is in [bench/browser](../../bench/browser/README.md) with its
[results](../research/browser-benchmark-2026-12-27.md).

**Turn it on.** In **Settings**, **Agents and permissions** turn on **Browser control
(early)** and restart Ghosthands. `GHOSTHANDS_BROWSER=1` turns it on before the app starts
and `=0` keeps it off whatever the setting says; then the switch is fixed and says why. It
finds Chrome, Edge or Chromium by itself; `GHOSTHANDS_BROWSER_PATH` picks another one.
In the repo, run `pnpm build:extension` once (or `pnpm build`) so the extension folders
exist for **Open the extension's folder**; a packaged app already has them.

Connect an agent as usual. It has these browser tools: `browser_open`, `browser_look`,
`browser_log`, `browser_read`, `browser_act` and `browser_close`, plus `browser_state` and
`browser_do` when a website's helper exists. The browser shows up in a panel in the corner
of the window and in the dock. With the feature on the app also serves the extension
connection on the same local port, and **Settings**, **Agents and permissions** shows
**Your own browsers**. Without it there are no tools, no panel and no extension connection.

- `browser_log` reads the console messages or network requests of the front tab. It never
  gets headers, cookies or bodies; query values are replaced by `…`, and the newest lines
  are kept with older ones counted as left out.
- `browser_read` reads up to 10 pages in one call, one after the other in this browser's
  front tab, or the page in front when no address is given. `what` is `text` (default, as
  short Markdown), `product` (offer fields), `links` in the main part, `list` (rows with
  name, address and the rest of the row's short text, up to 40, with sponsored rows marked
  `ad`), or `find` with the words to look for. A list is found by structure, not site
  names: repeated items with a link, list items, articles, table rows and nested wrappers,
  preferring the list with the most items with a link and text over menus and filters. An
  outer list beats a list nested in one of its items, and a carousel wrapper or a "Show all"
  row is not an item. Addresses are resolved without tracking, rows without a link stay
  without one, and fewer than 3 items gives the page's visible text instead. Bing,
  DuckDuckGo and Google forwarders are resolved from their own parameter without a request;
  ad forwarders keep the `ad` mark and no address when their target can't be read. Repeated
  address paths are dropped and neighbouring blocks in row details, text and product lines
  are kept apart. Buttons outside the main content are left out of `text`. Each page gives its final address, title, site,
  the page's own dates when it has them, and when it was read. A failed page gives its
  reason and the others go on. Captchas, sign-in walls and blocks are named and never
  worked around. Only http and https pages can be read. Reading goes through the driver
  host with the same permissions, log, cursor and pause as acting.
- When a cookie or consent dialog leaves most of the page behind it (`aria-hidden="true"`
  or `inert` hides more than 80% of its visible text), `browser_read` still reads that page,
  says `dialog open: cookies` (or the dialog's heading), and leaves out the dialog's own
  text. It never clicks or answers the dialog, and text hidden with CSS stays hidden.
- `what` set to `list`, `links` or `product` waits until the number of items or links has
  stayed the same for 500 ms, and at most 3 s after the page is usable. `text` keeps the
  150 ms wait, and `product` still returns as soon as product data is there. The root for
  reading is `main` or the largest block of content, never a small first `article`.
- A ready page with no readable text (or no list for `what: "list"`) and no challenge is
  looked at again every 250 ms for up to 4 s since it was usable, following a change of the
  front tab like a redirect, including the permission check for a new site.
- `browser_state` and `browser_do` run a website's allowed helper; see
  [helpers everywhere](helpers-everywhere.md).

**Snapshot source: the accessibility tree.** Chrome 159, medians of 7:

| Page | `Accessibility.getFullAXTree` | `DOMSnapshot.captureSnapshot` |
| --- | --- | --- |
| Small | 2.7 ms, 18 KB | 1.6 ms, 4 KB |
| 800 rows | 352.5 ms, 3,919 KB | 113.6 ms, 834 KB |

The tree is slower and larger, but it has roles and computed names, leaves out
hidden elements and masks passwords. The DOM snapshot held the password in plain
text, listed hidden elements and has no accessible names. The size is what the
browser sends to Ghosthands, not what the agent reads.

**Different from the plan above**

| Point | As built | Why |
| --- | --- | --- |
| Form of an action | `{ "do": "click", "element": 3 }` | The contract's form |
| `select` | Sets the option by a script in the isolated world and fires `input` and `change` | **The one action that isn't an input event.** The open list of a `<select>` lies outside the page. If real sites refuse such events, it will be done with the keyboard |
| Scrolling to an element | Before the user is asked, and noted in the log (`scrolled`) also when nothing was sent | The check needs its place on the screen |
| Text | Each line has a number too | Many pages use plain text as buttons |
| Change counter | Doesn't count style and class changes | Animations would make every state old |
| Watched | The panel checks that nothing covers it | An agent behind the setup page would act unseen |
| Dialogs | An open one stops the page, so the answer holds only the dialog. The agent answers it with the next call | Cancel for everything made some tasks impossible |
| First look at a page | 60 lines or 2,200 characters, about 600 tokens. `find` searches the rest, `all` lists up to 40,000 characters | 300 lines cost five times as much as Playwright MCP |
| Network | Only through the gate, see below | The browser's own rules can't check where a name leads |
| Whose browser | It stays with the agent that opened it and closes when that agent leaves | Another agent would get what is signed in there |

**The gate.** A managed browser reaches the network only through a small SOCKS proxy in
the main process, on `127.0.0.1` (`src/main/drivers/browser/gate.ts`). It looks up the
name, refuses this computer and link-local addresses before anything is sent, and
connects to exactly the address it checked. So a name can't change where it leads in
between. This covers pages, redirects, frames, scripts and WebSockets alike. It has no
password: another program on this computer could use it, and would get nothing there that
it can't reach by itself.

**Using it yourself.** Click into the panel and type. The agent stops at once, the panel
says who has control, and the agent goes on two seconds after your last input. "Keep
control" holds it until you click "Hand back". Moving the mouse over the panel doesn't
stop an agent. Ctrl+C, X and V use your clipboard, read only for that key press. What
you type is never logged. Shift+Escape takes the keyboard out of the page.

**Saved sessions.** A name such as `work` in `browser_open` opens a profile that stays
after the browser closes, with its sign-ins and history. The first agent to use a name
creates it. Names are 1 to 30 lowercase letters, digits and hyphens, start and end with
a letter or digit, and can't be `fresh`, `mine`, `chrome`, `edge`, `firefox` or
`chromium`. Two browsers can't use the same session at once. Deleting it is only in
**Settings** under **Saved browser sessions**, and only while no browser uses it. Each
session has its own permissions (`browser@work:shop.example`), separate from an empty
browser and from other sessions.

Known limit: cookies without an expiry are forgotten in a saved session.

Known limit: an "always allow" grant for a saved session stays in the permission store
after the session is deleted, because permissions name the session by its name. If a
new session uses the same name, the old grant counts again.

**Tabs.** A managed browser has up to 8 tabs. Only the tab in front is drawn in the
panel and can be looked at or used by agents; the others keep running in the
background. Agents see the list only when there is more than one, and switch or close
with the `tab` and `close_tab` actions, which only work as the last action of a call.
The last tab can't be closed; `browser_close` ends the browser. Switching or closing
asks about the website of that tab. New tabs beyond 8 are closed at once and noted in
the opening tab. A new tab opened by the front page comes to the front, and the rest of
the batch stops there; a new tab opened by a background tab stays in the background.
When the front tab closes, the tab that opened it comes back to the front, or the last
one left. In the panel the user sees a tab strip with each tab's site, and can switch
to one or close one when more than one is open. A dialog in a background tab, or from a
frame of another site, is answered with Cancel.

**Downloads and uploads.** A managed browser saves downloads in the user's Downloads
folder under `Ghosthands`. It never opens a file and never replaces another file: a
name that is taken gets a number such as `notes (2).txt`, and on Windows the file gets
the internet zone marker (`Zone.Identifier`, ZoneId 3). Files arrive under a random
name in a temporary folder beside the profile, then are moved. Limits: 2 GB each, 3 at
once and 50 for the browser's lifetime; others are stopped and noted in the tab. The
answer to the click waits up to 1.5 s for a small file and says where it went; a file
still arriving is noted as still downloading. Closing the browser cancels unfinished
downloads. Downloads in the user's own browser stay with that browser; Ghosthands does
not see or move them.

`upload` gives 1 to 10 files to an element that asks for them. Paths must be absolute
full paths; links are resolved before the question, and the user is asked about the
real files. Files inside Ghosthands' data folder and inside `~/.ssh`, `~/.gnupg` and
`~/.aws` are refused. The driver intercepts the file chooser, clicks the element, waits
up to 3 seconds for the chooser to appear, fails if none appears or if several files
are given to a single-file field, and sets the files through the browser. In the user's
own browser the real file chooser is blocked only for that moment.

**Your own browsers.** The app side and the extension are built for Chrome, Edge and
Firefox. The extension is in `extension/` and ships with the app. Unit tests use a fake
extension (`src/main/extension/fake-extension.ts`); the real extension runs in
`extension/real.browser.ts` against a real headless Chrome and in
`extension/real.firefox.ts` against a real headless Firefox. Nothing in this part has
been tried by hand in full.

- **Pairing.** In **Settings** under **Agents and permissions**, **Your own browsers**
  shows how to load the extension from its folder: **Open the extension's folder** opens
  the `browser-extension/chrome` or `browser-extension/firefox` folder in the app's
  resources (or `extension/dist/...` in the repo). Chrome and Edge load it with **Load
  unpacked**; Firefox loads it with **Load Temporary Add-on** and forgets it when it
  closes until it is signed. **Show the code** starts the code: 12 letters and digits
  without look-alike characters, as `XXXX-XXXX-XXXX`, that works once for 2 minutes;
  three wrong tries end it. When Ghosthands doesn't use port 47110, the card shows the
  port for the extension's popup. The extension connects to
  `ws://127.0.0.1:<mcpPort>/extension`, only from an extension origin, and proves itself
  with HMAC-SHA-256 over random values. After the first pairing it keeps a secret in
  `paired-browsers.json` in the app data folder, encrypted with the token cipher when
  there is one. Removing a paired browser disconnects it and makes the extension pair
  again.
- **Which tabs.** The extension offers only tabs the user handed over or that
  Ghosthands opened, and enforces that itself. `browser_open` with `chrome`, `edge` or
  `firefox` takes a free handed tab when there is no address, preferring one the user
  can see, else asks the extension to open a new tab. With an address it opens a new
  tab. A tab belongs to one agent at a time. `browser_close` gives a handed tab back
  and closes a tab that Ghosthands opened.
- **What the user sees.** The tab stays in the user's own browser, with the user's
  sign-ins. In Chrome and Edge, a bar says Ghosthands "started debugging this browser"
  while an agent works; **Cancel** there takes every tab back. Ghosthands asks the
  extension to draw the agent's cursor in the tab, with the agent's colour and label or
  what it is doing, such as typing. The protocol asks for an opened tab to be handed
  over from the start and put in the group "Ghosthands"; Ghosthands asks the extension
  to release a handed tab when the agent is done. The panel shows no picture for these
  browsers, only a card with the agent, the browser, who has control, and **Keep
  control** and **Close**. An agent can use the tab only while the extension reports it
  visible, meaning its tab is active and its window isn't minimised. When the user
  clicks or types there, the extension sends an event with the tab number and never the
  keys or text. The agent waits until 2 seconds after the user's last input, or until
  the user clicks **Hand back** after **Keep control**, and has to look again
  afterwards. If the user takes the tab back or detaches the debugger from Chrome's bar,
  the agent's browser ends, and a handed tab stays open.
- **Firefox.** Extensions have no DevTools protocol there, so in Firefox 140+ a script of
  the extension reads the page and acts in it. Its clicks and keys are the page's own
  events, not real input: a website can tell, and some ignore them. The console, requests,
  dialogs, tabs and uploads don't work there. Tested against a real Firefox with an empty
  profile by `pnpm test:firefox`; not tried by hand.
- **Limits.** Own-browser tabs don't follow pop-ups or new windows; the agent stays on
  its one tab. The app side only sends CDP commands and answers `Browser.*`,
  `Emulation.*`, screencast and tab activation commands itself with empty results.
  Permissions are per agent, browser kind and website (`browser@chrome:shop.example`),
  separate from managed browsers. The local link accepts messages up to 32 MB, keeps
  at most 8 unproven connections, closes a connection that doesn't prove in 10
  seconds, waits 15 seconds for an answer, and closes after 50 seconds without a
  message from the extension.

**Limits**

- A managed browser has at most 8 tabs. Tabs past 8 are closed at once. A dialog in a
  background tab, or in a frame from another site, is answered with Cancel. In a
  managed browser a file chooser doesn't open by itself; use `upload`.
- Agents can't use shortcuts with Ctrl or Cmd. Ctrl+V would paste your clipboard. You can.
- A site is its exact host and port, so `www.` and other subdomains ask again. `http`
  and `https` on the usual ports count as one site.
- An agent that may see a page also reads the frames in it, as the user does. Clicking,
  typing or scrolling in a frame of another website asks about that website first.
- In your own browser the cursor is drawn inside the page, so a page can hide it. Chrome
  and Edge still show their bar, and every step is in the activity list.
- Addresses in your own network can be opened, after the same question per site. The
  question shows the exact address and says that it is in your network when the
  address shows it. A page can't reach one that nobody was asked about.
- The gate connects directly. A proxy set up in the system is not used, so managed
  browsers don't work where the internet is only reachable through one.
- In Edge a page can send WebRTC's own packets to this computer. It can't choose what is
  in them or read other answers. Chrome has a setting against it, Edge ignores it.
- A page's list (`<select>`) opens outside the picture. You can choose with the arrow
  keys and Enter, but you don't see the open list.
- Your paste arrives as typed text, so a page that handles pasting itself doesn't notice.
- Secret fields are found by type, `autocomplete` and name. A field that hides its
  purpose is not found.
- Risky buttons are found by their words. A button without words is not found.
- Canvas content has no elements. The agent only gets a picture.
- Activity shows browsers with the phone icon.
- Cookies without an expiry are forgotten in a saved session.
- An "always allow" grant for a saved session survives deleting the session; a new
  session with the same name has the same grants.
- Own-browser tabs don't follow pop-ups or new windows. Firefox uses a page script instead
  of the DevTools protocol, so its clicks and keys are the page's own events and dialogs,
  tabs, uploads, console and requests don't work there.
- The browser tests against a real browser run in CI on `windows-latest` with the
  installed Chrome, including `extension/real.browser.ts` with the real extension.
  Locally `pnpm test:browser` uses Chrome, Edge or Chromium.
- Managed browsers were tried by hand on Windows 11 with Chrome 159 and Edge 159 only.
  Saved sessions, tabs, downloads, uploads and the user's own browsers have automated
  tests against real Chrome or Edge, including the real extension in headless Chrome and
  headless Firefox, but have not been tried by hand in full.

The raw result of the first run through the app is in
[research](../research/browser-smoke-2026-12-27.md).
