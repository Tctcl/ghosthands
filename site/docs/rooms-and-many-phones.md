---
title: Rooms and many phones
description: Put several phones side by side, save layouts as rooms, open virtual displays for agents and use one macro on several phones.
sidebar:
  order: 11
  label: Rooms and many phones
---

Ghosthands can run several scrcpy sessions on one phone and on many phones at the same time. A room is a virtual
display with an app launched into it, so an agent can work there without touching the phone's main screen.

The room menu in the top bar is something else: those rooms are saved layouts of your panels.

:::note
Status: **Built, not yet tested on hardware.** Macros on a phone are tested on a Pixel 7 Pro, and schedules in a browser.
Rooms, several phones on one canvas and one macro or your input on several screens are built, not yet tested on
hardware.
:::

## Rooms for agents

A room is a scrcpy virtual display created with `new_display=WIDTHxHEIGHT/DPI`. Ghosthands starts the app inside it
with scrcpy's `start_app` control message. The room can be shown as its own panel, with the agent cursor on it.

| MCP tool         | Script API endpoint       | What it does                                                    |
| ---------------- | ------------------------- | --------------------------------------------------------------- |
| `open_room`      | `POST /api/v1/open-room`  | Opens a virtual display and launches an app into it.            |
| `list_rooms`     | `GET /api/v1/rooms`       | Lists open rooms, their app, device and effective display.       |
| `close_room`     | `POST /api/v1/close-room` | Closes a room and stops its virtual display session.             |

`open_room` takes the device serial and an app package name (the script API accepts `package` or `app`, and the MCP
tool accepts `package` or `app`). It returns a room with an `id`. Pass that id as `display` (or `room`) to every other
action and read tool, including `screenshot`, `ui_tree`, `screen_state`, `tap`, `swipe`, `type_text`, `key`,
`launch_app` and `run_macro`. Leave `display` out to use the phone's main screen. The script API accepts `display` or
`room` as a query parameter on read endpoints and as a field on action bodies.

Rooms need control permission on the device. Opening and closing a room both write an entry to the action log.

### Fallback to the main screen

Virtual displays need Android 10 (API 29) or later for scrcpy to inject input into them. Some devices or apps also
refuse virtual displays, for example secure windows, some games and DRM video. When a virtual display cannot start,
Ghosthands falls back to the main screen:

- The app opens on the phone's main screen instead, and the main screen tile opens if it was not already.
- The room is still listed, with `fallback: true`, `display: "main"` and a plain `message` explaining what happened.
- `open_room` returns that message to the agent, and it stays in the room list.

Use the room id as `display` as usual; Ghosthands maps a fallback room to the main screen.

## Locks

Actions are serialized per device and per display. Actions on the main screen of a phone, in one of its rooms, or on
another phone run in parallel. Two actions on the same room, or two actions on the main screen, still wait for each
other so touches never interleave. A fallback room uses the main screen's lock.

## Several phones side by side

Click a phone in the left rail and pick a screen. It opens as a panel on the canvas. Do the same with the next phone,
then drag the panels where you want them and pull a corner to resize them.

The room menu in the top bar saves layouts. **New room** adds one, and each room keeps its own screens and layout. The
cross deletes a room and its layout; the last one always stays.

Each phone's page shows its connection, whether the screen is on, and its battery.

## Do one thing on several phones

Press **Many phones** above the canvas and tick the screens, or pick them by connection: All, USB, Wi-Fi or Emulator.
A button there opens the phones that aren't on the canvas yet.

- **Same input.** Turn on **Send my input to all ticked**. What you tap, scroll or type on one goes to the others. Taps use
  the relative position on each screen.
- **Same macro.** Pick a macro and press **Run on ... screens**. It runs a macro for one phone. Every phone has its own
  lock, so the runs don't wait for each other.

Phones that are warm or low on battery are listed at the bottom. Pause (Ctrl+Alt+P) stops the macro steps on every screen.

To run a macro at set times, open it in the **Macros** side panel, open **Schedule** and tick the phones. Scripts and
agents can send the same input with `broadcast_input`.

Everything on this page is built. Several phones at once, rooms and running one macro or your input on several screens
are not yet tested on hardware.

Macros themselves are described in [Macros](../macros/). The HTTP API is described in [Script API](../script-api/),
including the room endpoints.

## Limits

- Virtual displays need Android 10 or later. Older devices fall back to the main screen.
- Some apps refuse to run on virtual displays; Ghosthands falls back to the main screen with a message instead.

Next: [Architecture](../architecture/).
