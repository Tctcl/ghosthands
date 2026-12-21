# Unified UI model

Ghosthands is one shell for every mode. Modes change the centre stage and right panel; sessions, permissions, holds and pauses stay. Agent cursors, presence and permission prompts remain visible in every mode, and switching never pauses, stops or grants anything.

## Shell

At 1440 × 900 the window has five regions.

- **Top bar (56 px).** Wordmark; mode tabs Use, Agents, Camera and audio, Games, Rescue, Many phones; device picker; control pill (You, Shared or Agent); Pause; request chip; Connect; settings.
- **Left sidebar (226 px, collapses to 56 px).** Devices and live stats only: fps, latency, battery, temperature for the selected device. Collapsed, it shows device icons and state dots; the stage widens.
- **Centre stage.** Main screen, tile grid, camera preview or Rescue twin; agent cursors always draw here. The header names the mode and device and holds Take over.
- **Right mode panel (332 px).** Mode controls on one screen, no inner scrolling. Extra detail uses tabs, disclosures or the stage; primary action at bottom.
- **Activity timeline (148 px).** One newest-first list for you, agents, scripts. Rows show time, actor, action, device and result. Filters: All, You, Agents, Scripts. Held and paused rows say so.

## Control, takeover and pause

Shared is the default. You and permitted agents can act. The pill reports one state; it is not a switch.

- Shared: idle default.
- Agent: one or more are sending input; the pill shows the first agent's name and colour.
- You: you have taken over the selected device.

User input wins. A tap, key, swipe, typed text or paste on a device moves it to You before dispatch, never behind an agent queue. Every agent on that device, including rooms, goes on hold. Input already at the device finishes; nothing later starts. New calls return held-by-user with a retry hint. Reads continue. Other devices are unaffected; the timeline records the hold.

Take over does this without touching the phone: it sets You and offers Release and Let `<agent>` continue. Release returns to Shared; letting an agent continue sets Agent. Clicking the phone also takes over.

Global pause is separate. Pause or Ctrl+Alt+P stops all agent, macro and script input on every device, even with remembered permissions. New calls return paused. You can still use every device. Paused lasts until resumed; mode switches, release or reconnects do not clear it. Hold and pause use text, not colour alone.

## Shared action registry and parity

Every device action is declared once in `src/shared` with id, label, parameter schema, allowed actors, capability, device scope, user-click rule, hold and pause behaviour and audit fields.

Generators produce UI commands (menus, quick actions, shortcuts), MCP tools, Script API routes and SDK methods. One handler serves every surface, with the same permission, hold, pause and audit checks. Rescue tools (pairing, fastboot identify, twin, file copy) use it too.

A parity test fails if an action is missing from a surface or differs in id, schema, capability, actor policy or result shape. It calls each action through all four surfaces and compares results and audit rows. Actions needing a person stay listed everywhere, but agent or script calls return `needs_user` and open the prompt: new pairing, copy destination, flashing, unlock, wipe. They never get always-allow.

## Modes

| Mode | Centre stage | Right panel |
| --- | --- | --- |
| **Use** | Main screen at full size for mouse, keyboard and clipboard; agent cursors drawn. | Quick actions (Back, Home, Recents, Wake, Rotate, volume, clipboard), text field, clipboard state, hints. |
| **Agents** | Main screen and open rooms, cursors, presence badges, waiting permission summary. | Agent list with presence and devices; permissions (Allow once, Allow for this session, Deny, revocable saved answers); token card with MCP endpoint, Show, Copy, Add agent. |
| **Camera and audio** | Camera preview or audio-only view with Live badge, source, mic level. | Camera source, resolution, frame rate, virtual camera; phone mic, device audio, speaker, level; backend status. Windows 10 uses DirectShow; Linux uses v4l2loopback and PipeWire. Missing backend shows a notice and guide. |
| **Games** | Main screen with mapped control circles for keys, mouse or gamepad, plus agent cursors. | Per-app profile, input device, bindings, edit, reset, overlay switches. Game macros and agent game tools: planned. |
| **Rescue** | Real phone and emulator twin side by side. The twin shows the expected screen; the real phone takes keyboard steps. File copy progress appears here. | Seven steps: Identify the phone, Prepare a keyboard, Set up the twin, Rehearse the keys, Run on the phone, Save and print, Copy files. Current step shows its checkpoint, Back and Next; pairing and copy details fit in the card or a disclosure. Pairing needs a click; copies go only to a folder you pick. |
| **Many phones** | Six-tile grid of open screens and rooms; each tile shows battery, temperature, presence, selection. | Selection count, macro picker with Run on selected, parameter field, bulk quick actions; warnings for warm phones and low batteries. |

## Connect wizard

Connect opens one wizard with two tabs.

- **Wired.** Pick Pixel, Samsung, Xiaomi/HyperOS, OnePlus, Motorola or Generic for illustrated steps to enable Developer options and USB debugging. USB vendor ID suggests the brand before authorization. A live state list advances No device, Unauthorized, Offline, Ready, each with one next instruction. Non-Pixel phones on Windows see a driver hint.
- **Wireless.** The PC shows a QR code for `WIFI:T:ADB;S:<name>;P:<pw>;;`, watches for `_adb-tls-pairing`, then pairs and connects. Pairing code is the fallback. For a USB-allowed phone, Switch this phone to Wi-Fi enables wireless debugging, connects and remembers it. Remembered phones reconnect on the same network. adb path, port and manual ip:port sit under Advanced.

Errors use plain words and a next step.

## Settings menu

- **Agents and MCP:** endpoint, port, shared token, connected agents.
- **Configure agents:** client setup and stdio bridge.
- **Script API and SDKs:** API switch, tokens, examples.
- **Devices and adb:** adb path, platform-tools download, remembered Wi-Fi devices.
- **Appearance:** theme, reduced motion.
- **About:** version, licences, data folder, docs.

## Shortcuts

| Keys | Action |
| --- | --- |
| Ctrl+Alt+P | Pause or resume agents, macros, scripts. |
| Ctrl+Alt+T | Take over selected device, or release it. |
| Ctrl+1 to Ctrl+6 | Switch mode in tab order. |
| Ctrl+B | Collapse or expand sidebar. |
| Ctrl+, | Open settings menu. |
| Ctrl+Alt+N | Open Connect wizard. |
| Esc | Close a menu or dialog; otherwise goes to the phone. |

Arrow keys move within tabs, filters, menus and steps. Pause and Take over work while typing; other shortcuts wait for focus to leave the field.

## Empty states

- **No device or not ready.** Stage shows Connect or the next step; panels disable actions with reasons; stats show dashes.
- **No agents or requests.** List says none connected and points to the token card; permissions say none waiting or saved.
- **No camera or microphone.** Preview names the failed source and reason; its settings are disabled; a missing backend links to the guide.
- **No game profile or mapping.** Offer Create profile, Use default layout, Add binding or Reset defaults.
- **No twin, files or failed step.** The step links to setup; keyboard steps work without one. No copy reads No files copied; a failed step keeps its message and Back.
- **Fewer than six phones.** Tiles fill the grid; a note gives the missing count. No selection disables Run (Select at least one screen). No macros points to recording one.
- **Empty timeline filter.** Rows say what is missing, such as No script actions yet.

## Accessibility

Landmarks: top bar, device sidebar, stage, mode panel, timeline. Mode tabs use the tab pattern (arrow keys, `aria-selected`, labelled panel). Dialogs trap focus. Menus cycle with arrow keys, close on Tab or Esc and return focus to their button.

Every action has a keyboard path and visible focus ring; icon buttons have names. Agent identity and state use text and shape, not colour alone: named cursors, labelled presence, Live in words. Contrast meets WCAG 2.2 AA. Takeover, holds, pause and permission results are announced politely; reduced motion removes non-essential animation. At 200% text size, stage and panel stack and the page scrolls; the panel never scrolls alone.
