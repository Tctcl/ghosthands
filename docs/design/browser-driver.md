# Browser driver: spike design

Status: **accepted as the plan for the spike**, 2026-12-27. Nothing built. Follows the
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
