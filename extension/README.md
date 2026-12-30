# Ghosthands browser extension

Lets Ghosthands agents work in the browser tabs you choose, in your own browser
and signed in as you, and shows you what they do.

The extension talks to the Ghosthands app on `ws://127.0.0.1:47110/extension`
(the port can be changed in the popup). It only connects out to that address;
nothing is sent anywhere else.

## What it does

- **Pairing.** You type the short code Ghosthands shows into the popup. Both
  sides derive a key with PBKDF2-SHA-256 (600,000 rounds, salt = both nonces)
  and prove it with HMAC-SHA-256 over the nonces, so the code and the pairing
  secret are never sent in the clear. The pairing secret is kept in
  `storage.local`. The app must prove itself before the extension sends any
  request or tab list, and any mistake closes the connection.
- **Handing over tabs.** The toolbar button opens a popup that shows whether the
  extension is not paired, not running, or connected. You hand over the active
  tab with "Hand this tab to agents" and take it back with "Take it back". Only
  `http` and `https` pages can be handed over. Web store pages
  (`chromewebstore.google.com`, `chrome.google.com`,
  `microsoftedge.microsoft.com`, `addons.mozilla.org`, `addons.opera.com`) are
  refused. Handed-over tabs go into a tab group named "Ghosthands" where the
  browser has tab groups (Chrome and Edge), and their toolbar button shows an
  "on" badge.
- **Only handed-over tabs.** Every request from the app for a tab that is not
  handed over is refused by the extension, what the app says. A handed-over tab
  that navigates to a blocked page is dropped.
- **Chrome and Edge (125 or newer).** Uses `chrome.debugger` flat sessions.
  The debugger attaches on the first `cdp` request for a tab and detaches on
  release, on close and when the connection to Ghosthands is lost. Only the
  methods in `CDP_METHODS` from
  `src/shared/extension-protocol.ts` are allowed. `DOM.setFileInputFiles` is
  passed through, because the app asks you first. Events from the debugger are
  sent only for handed-over tabs. When Chrome ends a debugging session, the app
  gets `detached`.
- **Firefox (140 or newer).** `page` requests are injected with
  `scripting.executeScript` in all frames (`page.js`, built from
  `src/page/entry.ts`) and sent to the top frame only for now. The page script
  in `src/page/index.ts` is a stub in this change; its implementation is written
  separately and listens for runtime messages `{ ghosthands: PageAsk }`.
- **User input.** A small content script is injected only into handed-over tabs
  and reports trusted pointer, wheel and key events as `user`. It never sends
  what was pressed or where. While an extension request is running and for
  150 ms after it, nothing is reported, and at most one `user` message is sent
  per tab in 200 ms.
- **Agent cursor.** `cursor` draws the agent's cursor and label inside the page
  in a closed shadow root on the top layer (a manual popover), with
  `pointer-events: none` and `aria-hidden="true"`, so it cannot be clicked and
  stays out of the accessibility tree. Without a place it is removed.
- **Tab list.** `tabs` is kept current when tabs are added, removed, activated
  or updated, and when windows focus, minimise, move or resize.
- **Background worker.** Handed-over tab ids live in `storage.session`, so the
  list survives the service worker stopping. The link reconnects after 1, 2, 5,
  then every 15 seconds, and an alarm wakes the worker to reconnect. `alive` is
  sent every 20 seconds while connected.

## What it can't do

- It cannot see or use a tab you have not handed over, and it never reads
  cookies, saved passwords or other browser data.
- It cannot hand over `chrome://`, `file://`, extension pages, web stores or
  other non-`http`/`https` pages. `open` creates a tab at `about:blank` because
  the protocol has no address in that request; that blank agent tab waits for
  the first navigation.
- In Firefox there is no `debugger`/`cdp` path in this build and no tab groups;
  `page` requests work only through the page content script, and currently only
  the top frame answers. `src/page/index.ts` in this change is a stub.
- Page script results and earlier versions of `PageAsk` depend on that separate
  implementation.
- The cursor is inside the page, not the browser's own UI. It sits on the page's
  top layer, but a page could still style or remove the host element.
- File picker and dialog flows rely on the app asking you; the extension does
  not show its own prompts.
- A page that is a browser's internal page or is blocked cannot be handed over
  or navigated to by an agent.
- The extension does not do rights per site, risky-button confirmation, page
  text redaction or changing permissions; those stay in the Ghosthands app.

## Build and test

```sh
pnpm build             # the app and the extension
pnpm build:extension   # only the extension, into extension/dist/chrome and extension/dist/firefox
pnpm typecheck
pnpm lint
pnpm test
pnpm test:browser      # includes extension/real.browser.ts in a real Chrome
```

`extension/dist` is generated and ignored by git. The build uses esbuild and
copies the icons from `build/icons/`. The app's `pnpm build` runs
`build:extension` first, and electron-builder copies the two folders into the
app's resources as `browser-extension/chrome` and `browser-extension/firefox`.
The app's **Settings**, under **Agents and permissions** and **Your own
browsers**, has **Open the extension's folder** for each.

## Loading it unpacked

The folder is `extension/dist/chrome` or `extension/dist/firefox` in the repo,
and `browser-extension/chrome` or `browser-extension/firefox` in the installed
app's resources. The app's button opens the right one.

Chrome (125 or newer):

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select the Chrome folder.
4. Pin Ghosthands if you want the toolbar button.

Edge (125 or newer):

1. Open `edge://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select the Chrome folder.

Firefox (140 or newer):

1. Open `about:debugging#/runtime/this-firefox`.
2. Choose **Load Temporary Add-on…**.
3. Select `manifest.json` in the Firefox folder.

A temporary Firefox add-on is removed when Firefox closes. A permanent install
needs a signed package.

After loading, open the popup, set the port if Ghosthands is using another one,
start Ghosthands, press **Show the code** and type the code in the extension.

## Permissions

Chrome/Edge permissions:

- `debugger`: attach to handed-over tabs for the DevTools protocol methods the
  app needs, and receive their events.
- `tabs`: find the active tab, read the title, address, active state and size
  for handed-over tabs, and show or close them.
- `tabGroups`: put handed-over tabs in the "Ghosthands" group and take them out
  again.
- `scripting`: inject the small input and cursor content script and, in
  Firefox, the page script into handed-over tabs.
- `storage`: keep the pairing secret and port in `storage.local` and
  handed-over tab ids in `storage.session`.
- `alarms`: wake the background worker to reconnect and keep the link alive.
- Host permissions `http://*/*` and `https://*/*`: content scripts must be
  injectable into handed-over tabs after they navigate, in all frames. These
  two patterns are narrower than `<all_urls>` and exclude `file://`,
  `chrome://`, extension pages and other schemes. `activeTab` alone is not
  enough because a handover lasts across navigations and the content scripts
  must run in every frame of the handed-over tab.

Firefox permissions are the same without `debugger` and `tabGroups`, which
Firefox does not provide here. `storage.session` holds the handed-over ids, and
`alarms` wakes the event page. Host permissions are the same two `http`/`https`
patterns for the same reason.

The extension strict CSP allows scripts only from the extension itself and
connections only to `ws://127.0.0.1:*`. There is no remote code and no `eval`.

## Protocol notes

The encoding, as implemented in `extension/src/core/link.ts` and
`src/main/extension/pairing.ts`:

- PBKDF2-SHA-256, 600,000 rounds, 32 bytes, salt = app nonce (64 hex characters)
  followed directly by extension nonce (no separator); the wrap key uses the
  same salt with `"wrap:"` in front.
- Nonces are 32 random bytes as 64 lowercase hex characters. Proofs are
  HMAC-SHA-256 in lowercase hex.
- The pairing secret is 32 raw bytes. The app sends it in `paired.secret` as
  hex of the AES-256-GCM ciphertext and 16-byte tag, with `paired.iv` as hex of
  the 12-byte IV. After decrypting, the extension requires exactly 32 bytes and
  stores it in `storage.local` as 64 lowercase hex characters. Both sides use
  the decoded raw bytes as the HMAC-SHA-256 key, not UTF-8 text.
- `about:blank` is allowed only for a tab Ghosthands itself opened with `open`,
  until its first http/https navigation.

