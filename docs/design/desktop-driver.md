# Desktop driver

Status: built as an early feature, off by default, Windows only, 2026-12-30. The driver is
in `src/main/drivers/desktop/`, the permissions, panels, cursor and log in
`src/main/core/desktops.ts`, and the tools in `src/main/mcp/desktop-tools.ts` and
`src/main/mcp/browser-helper-tools.ts`. Follows the
[driver contract](../adr/0002-device-driver-contract.md).

**Turn it on.** In **Settings**, **Agents and permissions** turn on **Desktop control
(early)** and restart Ghosthands. `GHOSTHANDS_DESKTOP=1` turns it on before the app starts
and `=0` keeps it off whatever the setting says; then the switch is fixed and says why. It
only runs on Windows. Agents get `desktop_apps`, `desktop_look`, `desktop_act`, and
`desktop_state` and `desktop_do` for an allowed program's helper (see
[helpers everywhere](helpers-everywhere.md)). Without it there are no tools, no panels and
the helper is not started.

## What an agent can do

`desktop_apps` lists open apps as `app-1`, `app-2` and so on, with the program name
(the exe file name without `.exe`), window titles and whether the app is in front.
It is for apps only: websites belong in `browser_open`, files and commands in the
agent's own tools.

`desktop_look` reads the front window of one app as numbered text, with optional
`since`, `find`, `all` and `picture`. `desktop_act` does up to 20 actions in order:
`click` (left, right or double), `fill`, `press`, `scroll` and `wait_for`. It uses the
user's real mouse and keyboard, brings the app's window to the front first, and types
text with Ctrl+A then the text, or Delete when the text is empty. Keys are letters,
digits, F1 to F12 and named keys such as Enter, Tab and arrows, with Ctrl+, Alt+ or
Shift+ before them. Ctrl+V, Shift+Insert, Alt+Tab, Alt+F4, Alt+Escape, Alt+Space,
Ctrl+Escape and any Ctrl+Alt combination are refused, and the Windows key is not
accepted. Ghosthands never reads or writes the
clipboard, and refuses Ctrl+V and menu entries named Paste. That goes by names, so an
app with its own word for it can still paste, and Ctrl+C copies.

## Who asks what and when

- `desktop_apps` asks once to see apps on this computer.
- `desktop_look` asks to see that app, and passes the desktop-wide view check.
- `desktop_act` asks to control that app. The permission question names the program's
  full path, in lowercase.
- A grant lasts until Ghosthands quits, unless the user chooses "always allow". Those
  grants are stored in the app data folder with the other permission grants.
- Grants are keyed by agent, capability and the program's full path in lowercase. A
  program at another path asks again. `desktop` by itself is the desktop-wide view.

**A permission for an app covers everything that app can do.** After control of an app
is allowed, the agent can click, type, scroll and press keys anywhere in that app's
windows, with the same rights the user has there. It is one permission for the app,
not one per button or per window. The permission question says so.

A button whose words, or whose nearby words, look risky (paying, deleting an account,
erasing data, posting, sending a message, changing security) asks the user for a click
every time. Pressing Enter or Space on such a focused button counts too. The list is
matched by words; a button without words is not found.

The agent's cursor is drawn over the app window before each action, in the agent's colour
and with its name. Apps the agent has used show as panels and in the dock, with their icon
and picture.

## Apps agents can't use

`closedApp` hides these windows from discovery and refuses them if a process changes
under an open session:

- **Ghosthands itself**, by process id, executable path or file name. Without its own
  window name, an agent could answer a question of Ghosthands there.
- **Apps that run as administrator**, and windows whose executable path is empty.
- **Password managers**: 1Password, Bitwarden, KeePass, KeePassXC, LastPass, Dashlane,
  NordPass, Enpass, RoboForm, Proton Pass, Keeper, Authy, WinAuth.
- **Parts of Windows**: consent, CredentialUIBroker, LogonUI, LockApp, Winlogon,
  SecurityHealth, Task Manager, regedit, mmc, gpedit, msconfig,
  UserAccountControlSettings, SystemSettingsAdminFlows, rundll32, msiexec.
- **Terminals**: cmd, PowerShell, pwsh, Windows Terminal, wt, conhost, openconsole,
  mintty, bash, WSL, Ubuntu, Debian, alacritty, WezTerm, Hyper, Tabby, PuTTY, kitty,
  wscript, cscript, mshta.
- **Browsers**: Chrome, Edge, Firefox, Chromium, Brave, Opera, Opera GX, Vivaldi, Arc,
  Zen, LibreWolf, Waterfox, Internet Explorer, Tor, Thorium, Floorp. Websites go
  through `browser_open`, which asks for each website.

These names are matched against the executable's file name without `.exe`.
Administrator windows and Ghosthands are checked separately.

## When the user moves the mouse

The helper reports real mouse and keyboard input anywhere on the computer as a `user`
event. The first agent call starts the helper; until then it doesn't run. On a `user`
event, every app the agent has used is taken over: running actions are aborted, held
keys are released, and the agent is held. After 2 seconds without user input the agent
is handed back and has to look again, because its state ids are forgotten. The user's
own input during a batch therefore stops it, and nothing is sent while the user is
active. There is no **Keep control** here; the hold is only the wait after the last
input.

Only one agent can use the mouse and keyboard at a time. After an agent acts, another
agent is refused for 60 seconds ("Another agent is using the mouse and keyboard").

## How a click is checked

A look reads the app's front window with the Windows accessibility tree, at most 2,000
nodes (a cut is noted). Elements get numbers that stay while the same window and node
live, and a state id is kept for 32 looks per session.

Before an action, the driver checks that the element still exists, has the same role
and name, is enabled, and can be reached at its point on the screen. After the user
answers and the action is allowed, the driver brings the window to the front and
checks again. If something covers it, it disappeared, its role or name changed, or
another window of the app is in front, the step is `stale` and nothing is sent. The
helper checks once more at the moment of the input and sends nothing when the window
isn't in front, the element is covered or gone, or the window changed. For `press`, the
focused element is checked before and after bringing the window to the front. For
`fill`, the click must give the field the focus, or nothing is typed ("The field didn't
take the focus"). If an error comes after input was sent, the outcome is `unknown`.

A picture is refused when a secret field shows a value. Password fields are listed
without their value.

## Known limits

- Windows only. The feature is ignored elsewhere.
- The helper binary is `ghosthands-desktop-helper.exe`, expected at
  `native/desktop-helper/target/release/` in development or under `desktop-helper/` in
  the resources of a packaged app. Its source and build instructions are in
  `native/desktop-helper/` (Rust, Cargo), and the Windows installer workflow builds it.
  Without the binary the first desktop call fails with "The desktop helper is missing.
  Install Ghosthands again, or build native/desktop-helper."
- The app's unit tests use a fake helper (`desktops.test.ts`); the helper has its own
  Rust tests in `native/desktop-helper`. Nothing in the repository records a hand run
  with the real helper and a real app, and the driver has no conformance rig of its own.
- One target is one app with all its windows; actions go to the window in front. A
  minimised window can't be looked at. Another window of the same app coming to the
  front stops the rest of a batch. The driver allows up to 200 open app targets and the
  core can lower that. There is no tool to close one, so they count until their app is
  gone or Ghosthands quits; closing the panel ends the session, and the next look opens
  one again.
- Panels show pictures of an open app while they are open, refreshed about every 400 ms.
  The driver itself has no video stream; `desktop_look` can ask for a picture.
- `select` and `drag` do not exist.
- Risky buttons are found by words only. A field that hides its purpose is not found
  as secret.
- A click is checked right up to the moment it is sent, but the check and the OS input
  are not one atomic step. If the UI changes in between, the click can land somewhere
  else.
