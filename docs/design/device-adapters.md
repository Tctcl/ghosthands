# Device adapters and an engine of our own

Status: **proposed** for the shared library and ability schema, 2026-12-28. Built so far: the
driver contract ([ADR 0002](../adr/0002-device-driver-contract.md)) with Android, browser and
desktop drivers; helper scopes; and the flow format, runner and run records (see [flows](flows.md)).
Not built: the shared adapter library, own abilities, device modes and replacing scrcpy. From a
talk with Luke. An ADR comes before the rest is built.

## The layers

```
Flows, pieces, app adapters     how a task is done             swappable
Core                            safety, flow engine, identity, fixed
                                network, showing video, UI
Device adapters                 Android, browser, Switch, PC   swappable
```

Device adapters (today: drivers) need USB, network or other programs, so they can't be locked in as
pieces can. They come through the same repository with a stricter review. The built drivers stay in
`src/main/drivers`; the Android, browser and desktop ones share the contract.

## One library, thin adapters

| Shared library | Each device's own |
| --- | --- |
| Transport, encryption, reconnecting | Capturing the picture |
| Quality that follows the connection | Its hardware encoder |
| One format for touch, keys, mouse, gamepad | Putting that input into the system |
| Channels for clipboard, files, sound | Permissions, starting up |
| Showing and recording | Quirks |

What ours could do better than tools made for people watching: picture and text from the same
moment, a "page is ready" signal, sending only what changed, video only when it is needed.

scrcpy is replaced last, if at all: first the interface with scrcpy behind it, then the browser on
it, then our agent features next to scrcpy, then our own capture, compared on real phones.

RustDesk is AGPL-3.0 and Ghosthands is MIT: learn from its ideas, copy no code. scrcpy is
Apache-2.0 and can be reused with credit.

## Abilities: a common part and anything else

**Common abilities** mean the same everywhere: see, read, tap, type, sound, clipboard, files. Flows that
use only these work on every device that has them.

**Own abilities** can be anything: fastboot, a Switch in RCM, a game's save files, a printer's queue.
The adapter describes each one, and the app makes the rest from that:

| It says | The app uses it for |
| --- | --- |
| Name and what it does in one sentence | Agent tool, piece in the editor, button in the UI |
| Input and output, as a schema | Checks, forms, wiring in a flow |
| Which mode the device must be in | Greyed out when it doesn't fit |
| **What can go wrong**: nothing, changes something, loses data, can break the device | Whether it asks, and how |

Names carry the adapter: `android.fastboot.reboot`, `switch.rcm.start`. A flow lists the ones it needs, so
it is clear at once which devices it runs on.

**File types.** An adapter names the files it takes in and gives out, and what it does with them, for
example an APK to install. Dropping a file on a device then offers only what fits. Files from
elsewhere are checked before anything opens them.

## One device, several modes

The same phone is Android, then fastboot, then recovery. The same Switch is the normal system, the
homebrew menu, then RCM. Each mode has other abilities, often another USB id, and going from one to the
other disconnects it for a while.

So an adapter lists its modes and the ways between them. The app keeps showing **one device** that
changes its mode, waits for it to come back, and says what to do when it doesn't.

## Limits

- The adapter can't lower a risk that the core knows, such as wiping or flashing.
- "Can break the device" always asks a person, for this device and this file, also in YOLO.
  Today such steps need a click of the user already.
- An adapter without an answer to "what can go wrong" doesn't load.
- No breaking of copy protection, no pirated games, and no getting past a lock that isn't the owner's.
