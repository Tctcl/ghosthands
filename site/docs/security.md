---
title: Security
description: How Ghosthands stores the token, keeps the MCP server on localhost, asks for permissions, logs actions and keeps agents in view.
sidebar:
  order: 12
  label: Security
---

Ghosthands is built around one rule: nothing acts on your phone, browser or programs unseen. This page describes the
safeguards in the app today and what they do not cover yet.

## Token storage

Ghosthands creates one token on first start and keeps it in the `token` file in its app data folder. The token is
shown in **Settings**, **Agents and permissions** with **Show** and **Copy**, and **Regenerate** replaces it. The old token stops working
right away.

When Electron's `safeStorage` is available, the token is encrypted at rest with the operating system's secure
storage. On Windows that is DPAPI. On Linux, `safeStorage` uses the desktop keyring through libsecret or KWallet,
depending on the desktop and the installed secret service.

If secure storage is not available, Ghosthands saves the token as a plain file that only your user can read (mode
`0600`). The same page shows a warning when this happens:

> Secure storage isn't available on this computer, so the token is saved in a plain file that only your user can read.

That fallback protects the token from other user accounts, not from programs running as you or from someone who can
read your files. On a Linux system without a keyring, install and sign in to a secret service such as GNOME Keyring
or KWallet, then start Ghosthands again. You can also use **Regenerate** after changing the storage.

Anyone with the token and access to your PC can act as an agent. Keep it out of shared files, issues and chats.

## MCP only on 127.0.0.1

The MCP server listens on `127.0.0.1` only. It never binds to `0.0.0.0` or a LAN address. The default address is
`http://127.0.0.1:47110/mcp`. Set `GHOSTHANDS_MCP_PORT` before starting Ghosthands to use another port. The script
API runs on the same loopback address and port, under `/api/v1`.

The browser extension connects on the same loopback address and port, at `ws://127.0.0.1:47110/extension`. Only
origins of Chrome, Edge or Firefox extensions are accepted, and the connection must prove the secret from pairing.
Pairing uses a short code that works once for two minutes, and three wrong tries end it. Pairing secrets are kept in
`paired-browsers.json` in the app data folder, encrypted with the same secure storage as the token when it is available.

Your phone's screen and files don't go through a cloud service. Ghosthands itself starts these connections:

- to your phone, through adb;
- to websites in a browser Ghosthands starts, for the agent that uses it. A local gate checks where each name leads
  and refuses this computer and link-local addresses;
- to GitHub, to look for a new version and download it (you can turn the automatic check off);
- to Google, if you ask for the one-click download of the Android SDK Platform-Tools on Windows;
- to Hugging Face and GitHub, when an agent first uses text recognition or writes down speech. The models are checked
  against a fixed checksum;
- to `telemetry.ghosthands.top`, only if you chose to share how you use the app (from version 0.1.0-alpha.3). See the
  [privacy page](https://ghosthands.top/privacy/).

An AI agent you connect sends what it sees on phones, browsers and programs to the model behind it. If you use the agent
in the sidebar, its provider also receives your prompts and what it reads.

### Request guard

Every request to MCP and the script API goes through the same guard before it reaches a handler:

- **Host header.** It must name `127.0.0.1:<port>` or `localhost:<port>`. Other hosts are refused with HTTP 403. This
  stops DNS rebinding attacks, where a web page points a hostname at your machine.
- **No Origin header.** Browsers send an `Origin` header on cross-origin requests and web pages cannot omit it.
  Requests with any `Origin` header are refused with HTTP 403, so a web page in your browser cannot call the server.
- **Bearer token.** The request must carry `Authorization: Bearer <token>` with the current token. A missing or
  unknown token gets HTTP 401.

These checks apply to both the MCP endpoint and every script API endpoint. Invalid JSON and bad query values are
rejected before a device is touched.

## Permissions and the pending flow

Permissions are granted per agent, per device and per capability. The capabilities are:

- **view** covers `screenshot`, `screen_state`, `ui_tree`, `find_element`, `wait_for_element`, `list_packages` and
  `logcat`.
- **control** covers input, launching apps, `install_apk` and `clear_app_data`: `tap`, `tap_element`, `phone_act`,
  `long_press`, `swipe`, `scroll`, `type_text`, `clear_text`, `key`, `launch_app`, `open_uri`, `open_settings`,
  `install_apk`, `clear_app_data` and `run_macro`. Control includes view.
- **clipboard** covers `get_clipboard` and `set_clipboard` on the phone only. The PC clipboard is never read or
  changed.
- **notifications** covers `list_notifications` and `wait_for_notification`. An agent with it can read every
  notification on the phone, including messages and login codes.
- **files** covers `list_files`, `read_file`, `copy_file_to_pc` and `copy_file_to_phone`, only in the phone's shared
  storage (`/sdcard`). On the PC, these tools only reach the `Ghosthands` folder in your Downloads folder.
- Camera, microphone and device audio have their own capabilities.
- **rescue** and **admin** cover rescue tools and the tools for tokens and permissions. They always need a click from
  you.

Browsers have their own permissions, per agent, browser kind and website, for view and control separately. Desktop
programs have their own, per agent and the full path of the program; control of an app covers everything that app can
do. Website and program helpers run under the same permissions.

Scripts get the same checks under their caller name. A macro run by an agent or script needs the runner's control
permission on that device.

The first time an agent asks for a capability, Ghosthands shows a dialog in the window. It has **Deny** and **Allow**
buttons, plus **Always allow for this device** for remembered grants. **Deny** has focus, so pressing Enter does not
grant access by accident. **Allow** lasts until Ghosthands quits. **Always allow for this device** is remembered
across restarts and can be taken back in **Settings**, **Agents and permissions**.

A call may wait up to about 50 seconds for your answer. If you have not answered by then, the call returns to the
agent, which is told that the prompt is still pending and to wait and try again. The prompt stays open. When you
answer later, the answer is remembered for the rest of the session and the next call gets it. Concurrent requests
for the same agent, device and capability share one prompt. A denied call is refused and recorded in the action log
as failed.

## Levels: Ask, YOLO light and YOLO

You choose for each token how much its agents may do without a question. A level belongs to a token and not to a name,
because an agent can choose its own name. Agents and scripts can't read or change levels. A token you remove or
regenerate starts at **Ask** again. The shared token keeps its level.

These hold at every level, also in YOLO:

- Every action is drawn and logged. When a level let a risky step through, the log says so.
- Pause, read-only phones and phone limits still count.
- Pairing or connecting a new device and reading or changing tokens still need you.

What the levels can't promise:

- **Risky steps are found by their words,** in English, German, French and Spanish. A button with only a picture, another
  language or unusual words gets through. So does a line break inside typed text that an app takes as "send".
- **A website or message can hold instructions for the agent.** In YOLO nothing stops it from following them. Use a
  separate account, PC or virtual device.

## The action log

Every agent and script tool call is appended as one JSON line to `logs/actions.jsonl` in Ghosthands' app data folder:

- Windows: `%APPDATA%\Ghosthands\logs\actions.jsonl`
- Linux: `~/.config/Ghosthands/logs/actions.jsonl`

Each line records the time, agent or script name, colour slot, device serial, device name, tool name, a short
summary and whether it succeeded. Refused and failed calls are recorded too. The summary holds what the action did,
such as tap coordinates, a key name, a package name, a URI or the macro name.

Typed text is never written to the action log, only its length. A `type_text` entry says something like
`typed 12 characters`. Macro parameters that go through `type_text` follow the same rule: the log gets the length,
not the text. The log never holds what a notification or a file says: only how many notifications were read, or the
file's name and where it was copied.

The **Activity** list in the window shows recent entries from the current run. The file on disk stays until you
remove it. In **Settings**, **General**, **Action log location** has **Clear log**, which deletes the file so earlier
entries cannot be recovered. Ghosthands creates the folder and file again on the next logged action. Deleting the file
while the app runs is not recommended; close it first.

## Logs and reports

Ghosthands also keeps an app log at `logs/app.log` in its app data folder, next to `logs/actions.jsonl`. It records app
startup, adb and device changes, screen, camera and audio session milestones, the MCP server, update checks, errors
and a clean quit. The newest entries are kept, the file rotates at 1 MB keeping two older files, and every line is
redacted before it is written: bearer and app tokens, PINs, phone serials, IP and MAC addresses, e-mail addresses,
the PC user name and home folder, the PC host name and URL query strings are replaced. A failed adb command is logged
without what it was given, such as text or file names.

The app log never includes typed text, clipboard, notification or file content, questions and answers, agent prompts or
screen content. It stays on this PC and no agent or script can read it: there is no MCP tool, script API route or action
for the log or a report. **Settings**, **General** has **Open log folder**.

To report a problem, open **Settings**, **About** (or press **Ctrl+K** and choose **Report a problem**, or use the
button on a crash notice or error message). **What happened?** is your own text. The report below it lists the app
version, OS, install type, app language, adb version, uptime, connected phones as model, Android version, connection
and state, running features, recent errors, the last 200 log lines (at most 60 KB, or none if you untick **Include the
app log**), whether the last session ended unexpectedly, and how many native crash dumps exist. Crash dump files can
contain memory and are never included; only their count appears.

The report is redacted again and contains no names, serial numbers or addresses. GitHub issues are public. Nothing is
uploaded automatically: **Copy** and **Save as file** keep it local, and **Open on GitHub** copies the full report to
your clipboard and opens the prefilled bug form in your browser. Paste the copied report into the **Logs** field. Only
the browser connects to GitHub, and only after you click.

Ghosthands keeps a crash marker while it runs and removes it on a clean quit, including Windows shutdown or log-off.
If it is still there at the next start, the window shows a quiet notice that Ghosthands closed unexpectedly last time,
with **Report a problem** and **Dismiss**. Native crash dumps are kept on this PC and never uploaded.

## The global pause shortcut

**Ctrl+Alt+P** on Windows and Linux (`CommandOrControl+Alt+P`, so Cmd+Alt+P on macOS) pauses every agent, script and
macro at once. The shortcut is registered system-wide while Ghosthands runs, so it works when the app is not
focused, and it is released when the app quits. The **Pause** button in the window does the same thing. If you
give pausing other keys in **Settings**, **Shortcuts**, those work while the window is active; Ctrl+Alt+P keeps working
everywhere.

While paused, agents and scripts cannot start an action. A call made during a pause is refused and the agent is told
that you paused all agents and to wait until you resume. A running macro stops at the next step boundary. Press the
shortcut again or the button to resume. Hiding the agent sidebar does not pause an agent.

## Controls for one agent

Under **Settings**, **Agents and permissions**, each connected agent has its own controls:

- **Pause** stops only that agent. Its running waits and file copies end at once.
- **Phones** limits it to the phones you choose. Other phones are hidden from it, and calls to them are refused. This
  limits phones only; browsers and programs keep their own permissions.
- **Permissions** lists what you allowed or denied, and **Remove** makes Ghosthands ask again.
- **Disconnect** ends its session and forgets what you allowed until you quit. It can connect again with the same token.

Pauses and phone limits are remembered by the agent's name, across reconnects and restarts. Agents and scripts can't
read or change them. An agent on the shared token picks its own name, so give an agent a named token if a limit must
hold.

## Why there is no shell tool

Agents and scripts get a fixed list of tools. There is no raw shell tool, and no `adb shell` tool.
Clipboard and file tools each have their own permission, and file tools can't delete, move or rename anything.

A shell tool would let an agent run anything adb can run: read files, install apps, change system settings or
start processes on the phone. Most of that could not be drawn as a cursor, would not fit one permission prompt and
would be hard to summarise in the action log. The fixed tools keep every action visible, permission-checked and
logged.

The main process is also the only part of Ghosthands that runs adb, starts browsers or programs, or opens sockets.
adb runs through `execFile` with an argument array and a timeout, or for the scrcpy server through `spawn` with an
argument array. No shell string is built. Device serials are validated against a strict schema. Browsers and programs go
through the same driver host with the same permission, risk, log and hold checks. The browser extension only accepts
tabs you handed over or that Ghosthands opened, and on Chrome and Edge only a fixed list of DevTools commands. The window runs sandboxed with
context isolation, no Node access and a strict content security policy. It reaches the main process only through the
typed `window.ghosthands` API from the preload script, and main validates every IPC message with zod.

## The PC clipboard is never exposed

Clipboard access is explicit in both directions. On the live screen, Ctrl+V reads the PC clipboard in the main process and
pastes it on the phone. Ctrl+C and Ctrl+X copy or cut the phone's selection to the PC clipboard. The window never
receives the PC clipboard content. The phone and PC clipboards are not synced automatically, so nothing moves
unless you press those keys.

Agents and scripts can read and set the phone's clipboard with `get_clipboard` and `set_clipboard`, or the clipboard
endpoints of the script API, behind a separate **clipboard** permission with its own prompt. In a browser panel that
Ghosthands started, Ctrl+C, Ctrl+X and Ctrl+V use the PC clipboard for that key press only. Agents cannot use Ctrl or
Cmd shortcuts in a browser. The PC clipboard is still never exposed to agents or scripts.
