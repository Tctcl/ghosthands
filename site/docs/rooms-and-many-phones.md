---
title: Rooms and many phones
description: Open virtual displays for agents, watch phones and rooms in a grid, and run one macro on several screens at once.
sidebar:
  order: 11
  label: Rooms and many phones
---

Ghosthands can run several scrcpy sessions on one phone and on many phones at the same time. A room is a virtual
display with an app launched into it, so an agent can work there without touching the phone's main screen. The Grid
view shows every open phone screen and room as a smaller tile, and bulk actions run one macro on selected tiles in
parallel.

:::note
Status: **Built, not yet tested on hardware.**
:::

## Rooms

A room is a scrcpy virtual display created with `new_display=WIDTHxHEIGHT/DPI`. Ghosthands starts the app inside it
with scrcpy's `start_app` control message. The room appears in the window as its own live tile, with the agent cursor
and status on that tile.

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
- `open_room` returns that message to the agent, and the window shows it in the Rooms list and in Grid view.

Use the room id as `display` as usual; Ghosthands maps a fallback room to the main screen.

## Locks

Actions are serialized per device and per display. Actions on the main screen of a phone, in one of its rooms, or on
another phone run in parallel. Two actions on the same room, or two actions on the main screen, still wait for each
other so touches never interleave. A fallback room uses the main screen's lock.

## The Grid view

Pick **Grid** in the top bar to see every open screen (phones and rooms) as reduced-size tiles:

- Each tile asks scrcpy for a lower `max_size` and `max_fps` while it is a grid tile.
- Click a tile to focus it at full size. The focused tile asks for the full stream again; **Back to grid** returns to
  the reduced layout.
- Every tile shows its status: **Running**, **Connecting**, **Reconnecting**, **Offline**, **Paused** or an error.
  Agent cursors and presence badges are still drawn on the tiles.
- The header shows how many phones are offline. Open screens whose phone disappeared also count as offline.
- A tile warns when the battery is at or below 20% or the battery temperature is at or above 40 °C. **Check
  connection** opens connection diagnostics, per-device health and remembered Wi-Fi devices.
- When a phone drops, its sessions reconnect on their own with the existing watchdog (after 1, 3 and 10 seconds). If
  the phone stays away, the tile reports offline until it returns.

## Bulk actions

In Grid view, select several tiles with their checkboxes (or **Select all**), pick a saved macro, and press **Run on
selected**. Each selected screen runs the macro in parallel, and each run goes through the hub as its own call:

- Its own permission checks apply when an agent or script starts the run; the window's own bulk run counts as you.
- Each screen takes its own device+display lock, draws its own cursor labelled with the macro's name, and writes its
  own action log line.
- Pause (Ctrl+Alt+P) stops the macro steps on every screen.
- Results stay per screen. A failure on one tile does not stop the others, and the bar reports how many screens ran
  and which step failed where.

## Broadcast input

Press **Send input to selected** with tiles selected to send your taps, swipes, scrolls, keys and text to every
selected screen at once. A banner says how many screens receive the input. Taps and swipes are mapped by relative
position on each screen, and each screen goes through its own device+display lock, cursor and action log line. Press
the button again to stop broadcasting.

Broadcast input, bulk macro runs and the Grid health warnings are built, not yet tested on hardware.

Macros themselves are described in [Macros](../macros/). The HTTP API is described in [Script API](../script-api/),
including the room endpoints.

Macros themselves are described in [Macros](../macros/). The HTTP API is described in [Script API](../script-api/),
including the new room endpoints.

## Limits

- Virtual displays need Android 10 or later. Older devices fall back to the main screen.
- Some apps refuse to run on virtual displays; Ghosthands falls back to the main screen with a message instead.
- A bulk run uses the selected macro on each selected screen; it does not reorder steps between screens or wait for
  one screen to finish before starting the next.

Next: [Architecture](../architecture/).
