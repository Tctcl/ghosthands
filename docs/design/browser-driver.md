# Browser driver: spike design

Status: **accepted as the plan for the spike**, 2026-12-27. Managed browsers are built
behind a flag, see [As built](#as-built-2026-12-27). Follows the
[driver contract](../adr/0002-device-driver-contract.md).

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

## As built (2026-12-27)

Managed browsers only. Your own tabs and the extension are not built. The first
half of the benchmark, without a model, is in [bench/browser](../../bench/browser/README.md)
with its [results](../research/browser-benchmark-2026-12-27.md).

**Turn it on.** Set `GHOSTHANDS_BROWSER=1` before the app starts. It finds Chrome,
Edge or Chromium by itself; `GHOSTHANDS_BROWSER_PATH` picks another one. From the repo:

```sh
GHOSTHANDS_BROWSER=1 pnpm dev                 # Git Bash, macOS, Linux
$env:GHOSTHANDS_BROWSER=1; pnpm dev           # PowerShell
```

Connect an agent as usual. It has four more tools: `browser_open`,
`browser_look`, `browser_act` and `browser_close`. The browser shows up in a
panel in the corner of the window. Without the flag there are no tools and no panel.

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

**Limits**

- New tabs are closed, downloads are blocked and file choosers are cancelled, for you
  too. A sign-in that opens a second window doesn't work.
- Agents can't use shortcuts with Ctrl or Cmd. Ctrl+V would paste your clipboard. You can.
- A site is its exact host and port, so `www.` and other subdomains ask again.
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
- The tests against a real browser don't run in CI.
- Tried on Windows 11 with Chrome 159 and Edge 159 only.

The raw result of the first run through the app is in
[research](../research/browser-smoke-2026-12-27.md).
