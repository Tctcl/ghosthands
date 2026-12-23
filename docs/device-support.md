# Device support

Ghosthands talks to phones over standard adb and the scrcpy server, so most modern Android
phones should work. But it has only been tested on the two phones below. This page is the
honest picture, not a promise — help us fill it in.

## Report your phone

Tried Ghosthands on a phone? Open a [device report](https://github.com/Tctcl/ghosthands/issues/new?template=device_report.yml):
it takes a minute and says what worked and what broke. Reports go straight into the matrix
here and on GitHub, whether the phone worked or not — a phone that fails is just as useful to
record as one that works.

## Legend

| Mark | Meaning |
| ---- | ------- |
| ✅ | Worked |
| ⚠️ | Worked with issues (see notes) |
| ❌ | Did not work |
| — | Not tested yet |

## Tested phones

| Phone | Android | Connection | Screen & input | Files | Camera | Extra screen | Reporter |
| ----- | ------- | ---------- | -------------- | ----- | ------ | ------------ | -------- |
| Pixel 7 Pro | 17 | USB + Wi-Fi | ✅ | ✅ | ✅ both at once | ✅ | maintainer |
| Nothing Phone (A059) | 16 | Wi-Fi | ✅ | ✅ | ✅ both at once | ✅ | maintainer |

Notes:

- **Pixel 7 Pro** — screen, touch, typing, clipboard, the file browser, both cameras at once,
  and an extra (virtual) screen all work. The rotation menu works; its lock screen stays
  upright, and overriding an app that forces its own orientation is not confirmed yet.
- **Nothing Phone (A059)** — the file browser, an extra screen (it wakes a sleeping phone
  first), and both cameras at once all work. Nothing OS on Android 16.

Nothing else has been tested on real hardware yet. If a column is blank for a phone you have,
that is exactly the gap a [device report](https://github.com/Tctcl/ghosthands/issues/new?template=device_report.yml)
fills.
