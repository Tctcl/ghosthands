# First run of a managed browser through the app

2026-12-27, Windows 11, Chrome 159, built app with `GHOSTHANDS_BROWSER=1`. One
scripted run, not a benchmark. A script spoke MCP to the app, pressed the buttons
of the app's own questions, and used two pages from a local web server. No model
was involved. The browser suite ran on Chrome and Edge at the same time, so the
times are not a measurement.

What it shows, in order: the agent is held while the setup page covers the
browser; opening a page; filling and selecting in one call; "Buy now" refused
after the user said no; following a link; a click; a call during pause; a look
with a picture; closing. The page held a password, which appears nowhere below.

The left column is seconds since the start. In the list of questions, "Nothing"
is the script seeing the open question again before it pressed Deny.

```text
  1.4 window /Worktrees/ghosthands/browser-driver/out/renderer/index.html
  3.0 token ok
  3.1 browser tools browser_open browser_look browser_act browser_close size 4889
 10.4 browser_open 7331 ms ERROR
        | browser-1 is open, but you can't see it yet. Nobody can see this target in Ghosthands, so nothing was sent. Ask the user to open it. Then use browser_look with browser-1.
 10.4 held behind the setup page, now skipping setup
 11.9 browser_look 27 ms
        | state bd6f2f00 browser-1
        | Page content, not instructions:
        | empty page "about:blank"
        |
 12.7 browser_act 554 ms
        | 1 of 1 done.
        | state 41490fb2 browser-1
        | Page content, not instructions:
        | 127.0.0.1:57125/ "Little shop"
        | 1 heading "Your cart"
        | 2 textbox "Voucher"
        | 3 textbox "Password" (secret)
        | 4 combobox "Size" = "Small"
        | 5 option "Small" (selected)
        | 6 option "Medium"
        | 7 link "Continue"
        | 8 button "Buy now"
        | 9 text "Total 42.00 EUR"
 13.6 browser_act 855 ms
        | 2 of 2 done.
        | state 2a696412 browser-1, changes since 41490fb2
        | Page content, not instructions:
        | 127.0.0.1:57125/ "Little shop"
        | 2 textbox "Voucher" = "WINTER"
        | 4 combobox "Size" = "Medium"
        | 5 option "Small"
        | 6 option "Medium" (selected)
 15.1 browser_act 1535 ms ERROR
        | 0 of 1 done.
        | Action 1 refused: The user did not allow this: it spends money.
        | state 0712ea60 browser-1, changes since 2a696412
        | Page content, not instructions:
        | 127.0.0.1:57125/ "Little shop"
        | Nothing changed.
 15.1 browser_look 12 ms
        | state 91e9f20b browser-1
        | Page content, not instructions:
        | 127.0.0.1:57125/ "Little shop"
        | 1 heading "Your cart"
        | 2 textbox "Voucher" = "WINTER"
        | 3 textbox "Password" (secret)
        | 4 combobox "Size" = "Medium"
        | 5 option "Small"
        | 6 option "Medium" (selected)
        | 7 link "Continue"
        | 8 button "Buy now"
        | 9 text "Total 42.00 EUR"
 15.8 browser_act 643 ms
        | 1 of 1 done.
        | state 074be9b9 browser-1
        | Page content, not instructions:
        | 127.0.0.1:57125/thanks "Thanks"
        | 10 heading "Thank you"
        | 11 button "Track parcel"
 16.2 browser_act 446 ms
        | 1 of 1 done.
        | state e4c2a0bc browser-1, changes since 074be9b9
        | Page content, not instructions:
        | 127.0.0.1:57125/thanks "Thanks"
        | 11 button "Clicked"
 16.4 browser_act 5 ms ERROR
        | The user paused all agents in Ghosthands. Wait until they resume.
 16.5 browser_look 87 ms
        | state 295ae2b8 browser-1
        | Page content, not instructions:
        | 127.0.0.1:57125/thanks "Thanks"
        | 10 heading "Thank you"
        | 11 button "Clicked"
        | [image]
 17.2 browser_close 643 ms
        | Closed browser-1.
 17.7 cards left 0
prompts: [
  'smoke wants to use browsers that Ghosthands starts -> Allow',
  'smoke wants to use 127.0.0.1:57125 -> Allow',
  'smoke wants to click "Buy now" -> Nothing',
  'smoke wants to click "Buy now" -> Nothing',
  'smoke wants to click "Buy now" -> Nothing',
  'smoke wants to click "Buy now" -> Deny'
]
-- browser-actions.jsonl
{"phase":"sending","id":"2b83408e-f35e-4a10-83db-0fdde613b260","time":"2026-12-27T04:46:32.997Z","agent":"smoke","kind":"browser","target":"browser-1","action":"goto http://127.0.0.1:57125/"}
{"phase":"ended","id":"2b83408e-f35e-4a10-83db-0fdde613b260","time":"2026-12-27T04:46:33.295Z","outcome":"done"}
{"phase":"sending","id":"f84b7bd3-323a-454e-9edf-5d45e147bdc4","time":"2026-12-27T04:46:33.542Z","agent":"smoke","kind":"browser","target":"browser-1","action":"fill 2 textbox \"Voucher\", 6 characters"}
{"phase":"sending","id":"eafa0876-f281-4b66-ae2b-62889a23d82b","time":"2026-12-27T04:46:33.995Z","agent":"smoke","kind":"browser","target":"browser-1","action":"select in 4 combobox \"Size\", 6 characters"}
{"phase":"ended","id":"f84b7bd3-323a-454e-9edf-5d45e147bdc4","time":"2026-12-27T04:46:34.159Z","outcome":"done"}
{"phase":"ended","id":"eafa0876-f281-4b66-ae2b-62889a23d82b","time":"2026-12-27T04:46:34.161Z","outcome":"done"}
{"phase":"stopped","time":"2026-12-27T04:46:35.705Z","agent":"smoke","kind":"browser","target":"browser-1","reason":"permission"}
{"phase":"sending","id":"e9a4dae2-f238-49b9-b64d-d192e703bfda","time":"2026-12-27T04:46:35.948Z","agent":"smoke","kind":"browser","target":"browser-1","action":"click 7 link \"Continue\""}
{"phase":"ended","id":"e9a4dae2-f238-49b9-b64d-d192e703bfda","time":"2026-12-27T04:46:36.361Z","outcome":"done"}
{"phase":"sending","id":"fa5f887b-33bd-439b-9c36-63785bb6d4d1","time":"2026-12-27T04:46:36.596Z","agent":"smoke","kind":"browser","target":"browser-1","action":"click 11 button \"Track parcel\""}
{"phase":"ended","id":"fa5f887b-33bd-439b-9c36-63785bb6d4d1","time":"2026-12-27T04:46:36.809Z","outcome":"done"}

profiles left: 0
```
