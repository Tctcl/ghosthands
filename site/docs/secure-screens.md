---
title: Secure screens
description: Why banking apps and other FLAG_SECURE windows show black in Ghosthands, and what is and is not possible.
sidebar:
  order: 16
  label: Secure screens
---

Some apps, including many banking apps, password managers, payment screens and DRM video players, tell Android to
protect their window. Android calls this flag `FLAG_SECURE`. The system then blocks screenshots, screen recording and
screen capture of that window. Other apps on the same phone can't capture it either. This is a feature of Android, not
a setting in an app.

## Why the screen is black

Ghosthands captures the screen through scrcpy's device server and shows that stream in the window. When the focused
window has `FLAG_SECURE`, Android returns a black or blank surface for it. The phone's own screen still shows the app
normally, but the mirrored tile and every screenshot are black or blank for the protected window. The rest of the
screen may still appear if the protected window does not cover it.

A black screen on a banking, payment or DRM page is therefore expected. It means the app is protecting its content,
not that the session or the phone failed.

## What Ghosthands does

- The live tile and `screenshot` show the black or blank picture that Android provides.
- `screen_state` reports `secure: yes` when it can read the flag from the focused window. It reports `unknown` when
  it can't tell.
- The MCP `screenshot` tool and the script API `screenshot` endpoint add a warning (the script API sends it in the
  `X-Ghosthands-Warning` response header) when the focused window is secure, so an agent knows the image is not
  usable.
- `ui_tree`, `find_element` and `wait_for_element` read Android's accessibility tree. That tree can still contain
  the text, resource ids and buttons of a secure window, depending on the app. It is not guaranteed: some apps hide
  content from accessibility services or block them.
- Input tools still send taps, swipes, typing and keys to a secure window, unless the app itself refuses them. The
  cursor and permission prompts still appear in Ghosthands, but you and the agent cannot see the app's content in the
  mirror.
- A room is a virtual display. Some apps refuse to run in one, and secure windows can make the room fall back to the
  main screen. See [Rooms and many phones](../rooms-and-many-phones/).

## What is not possible

Ghosthands does not get past `FLAG_SECURE`, and there is no supported setting in Ghosthands, adb or scrcpy to turn
screen capture on for a protected window. The app does not use root, does not patch Android and does not ship
recording modules or other workarounds. There is no reliable way to capture a banking app's screen through adb.

Some apps add their own checks on top of `FLAG_SECURE`, such as detecting screen casting, USB debugging or
accessibility services. Those apps may show a warning, refuse to open, or log out even when Ghosthands only has the
screen open. That behaviour comes from the app.

## What you can do

- Use the phone's own screen for banking, payments and other protected pages.
- If an agent needs to work in an app with secure screens, check `screen_state` first. A `secure: yes` answer warns
  the agent that screenshots are black. Use `ui_tree` or `find_element` only if the app exposes readable elements,
  and check the result on the phone when it matters.
- If you are developing an Android app and want to test this, set or clear `FLAG_SECURE` in your own debug build.
  Test how the app behaves with the flag on and off before changing it.
- For an app that only refuses mirroring because it detects USB debugging, turn USB debugging off when you are not
  using Ghosthands. That does not remove `FLAG_SECURE` capture protection.

Next: [FAQ](../faq/). See also [Security](../security/) and [Connect an agent](../agents/).
