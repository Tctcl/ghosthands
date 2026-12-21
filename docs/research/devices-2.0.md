Research for Ghosthands 2.0, 2026-12-21. Not a commitment.

# Ghosthands 2.0: beyond Android

Each driver needs video and an input sink; UI tree/app launch are bonuses. S/M/L = effort; Value = user/strategic. Planned Switch excluded.

## Summary

|Device|Video|Input|Needs|Effort|Value|
|-|-|-|-|-|-|
|PS4|chiaki-ng Remote Play|Virtual DS4|PSN; Remote Play; GoldHEN optional|S/M|High|
|PS5|chiaki-ng Remote Play|Virtual DualSense|PSN; Remote Play|S/M|High|
|Xbox One/Series (retail)|Greenlight (WebRTC)|Gamepad/keyboard|MS account; Remote features, Sleep|M|High|
|Xbox Dev Mode|HDMI; stills|WebSocket remote input|Partner Center; no retail games|L|Low/Med|
|Wii U|HDMI (TV); slow grabs|Aroma plugin; physical GamePad|Aroma CFW|L|Med|
|3DS|NTR-HR + 3DSnickerStream|Luma InputRedirection|Luma3DS CFW|M|Med|
|PS Vita|USB UVC (vitastream)|vitacompanion TCP|taiHEN CFW|M|Med|
|Steam Deck|Portal/PipeWire; Gamescope capture|uinput|Linux/Flatpak; Game Mode hard|M/L|High|
|Windows handheld PCs|Windows capture|Synthetic input|Windows agent|S/M|High|
|Meta Quest|scrcpy|Keys/text only|Developer Mode, ADB|S/M|Med|
|Android TV/Google TV/Fire TV|scrcpy|D-pad/key events|ADB debugging|S|Med|
|Wear OS|scrcpy/screencap|ADB key/touch|Wireless debugging|M|Low|
|Android Automotive|ADB/scrcpy (test)|ADB input|OEM unlock; production locked|L|Low|
|Android retro handhelds|scrcpy|Touch, keys, UHID pad|ADB debugging|S|High|
|Chromebooks (Android)|scrcpy (Android only)|Android apps|ADB toggle; Linux on|S/M|Low/Med|
|LG webOS|Screenshots; HDMI fallback|SSAP pointer/key|Dev Mode or root|M|Med|
|Samsung Tizen|HDMI; app-only DevTools|Control 2.0 WebSocket|Dev Mode (sdb); pairing|M|Low/Med|
|Roku|HDMI capture|ECP keypress|Enable Control by mobile apps|S|Med|
|Apple TV|HDMI capture|pyatv remote/app launch|Pairing; no jailbreak|M|Med|
|iPhone / iPad|HDMI adapter + capture|Pointer + AssistiveTouch; WDA|No jailbreak; macOS for WDA|L|Low/Med|
|Raspberry Pi / Linux|PipeWire portal; Pi Connect|uinput|Linux agent|S/M|High|
|Kindle|Framebuffer grabs|evdev taps|Jailbreak + SSH|L|Low|
|Any HDMI device|UVC capture|RP2040 USB HID|Capture card + RP2040|M|High|

## Devices

### PlayStation 4 and 5

chiaki-ng (AGPL-3.0, active, ~3.6k stars) implements Sony's Remote Play protocol [1]. Enable Remote Play; register with PSN/Account-ID and the 8-digit PIN [2]. Console-encoded video (bitrate/audio-buffer controls); virtual DualShock/DualSense input [1][2]. Unofficial; protocol changes may break it [1]. GoldHEN (PS4, closed-source, firmware-specific) enables Remote Play [3]; PS5 etaHEN (GPL-3.0) has a Remote Play menu for offline accounts [4]. Keep homebrew offline.

### Xbox One / Series

Retail: Greenlight (MIT) streams Xbox One/Series remote play over WebRTC with gamepad, xCloud rumble and keyboard mapping [5]; console needs remote features + Sleep, no extra subscription [7]. xbox-xcloud-player declares no licence [6]. No UI tree/app launch. Dev Mode: retail consoles can switch, but need a Partner Center account, have limited activations, and cannot play retail games [8]. Device Portal gives screenshots/app management [9]; community docs cover `/ext/remoteinput` (gamepad/keyboard/mouse) and `/ext/screenshot` stills [10][11]. Live video: HDMI capture. QA/dev-kit only.

### Wii U

Aroma supports firmware 5.5.5/5.5.6 [12]. wiiu-remote-mcp (GPL-3.0-or-later, new) adds TV/GamePad screenshots, buttons, sticks and touch, but needs a physical GamePad and cannot inject HOME, Wii Remote, motion or text [13]. Video is slow: per-request BMPs; StreamingPluginWiiU (GPL-3.0) is a 2018 software-encoded 428x240 proof-of-concept that can slow gameplay [14]. HDMI capture covers TV output only. L, Med.

### Nintendo 3DS

Luma3DS (GPL-3.0) Rosalina InputRedirection takes controller/touch via InputRedirectionClient-Qt (MIT); lag tracks Wi-Fi [15][16][17]. Video: NTR-HR (GPL-2.0, active fork) with 3DSnickerStream (GPL-3.0) [18][19]; network stream, quality varies. CFW required; M.

### PS Vita

vitastream (GPL-3.0), a taiHEN kernel plugin, exposes USB UVC video + UAC audio at 960x544, up to 60 fps, on firmware 3.60-3.74; hold L at boot to skip a bad plugin [20]. vitacompanion (MIT, active) accepts button/stick/touch and launch commands on TCP 1338 [21]. vita-agent-bridge (MIT, new) bundles screenshots, input, launch and MCP but is immature [22]. CFW/taiHEN; M.

### Steam Deck and handheld PCs

SteamOS: Linux, KDE Desktop Mode, read-only image, Flatpak [23][24]. Linux agent: ScreenCast portal/PipeWire capture, uinput injection [26][27]. Desktop Mode is straightforward; Game Mode uses gamescope, which lacks XDG Portal/KDE screencast support, so Sunshine's Flatpak cannot capture there; it needs KMS/compositor capture with extra privileges [25]. Sunshine (GPL-3.0) is a useful engine; its Windows host covers Windows handheld PCs [28][29].

### Android-based devices

Core: scrcpy (Apache-2.0): Android 5.0+, ADB, 35-70 ms, UHID keyboard/mouse/gamepad, OTG without debugging [30]. All need debugging; input/OEM locks differ.

- **Android TV, Google TV, Fire TV:** enable debugging [32][33]; scrcpy + D-pad profile—mouse clicks become touches, ignored by leanback UIs [31]. S, Med.
- **Android retro handhelds:** same route (touch, keys, UHID gamepad); Retroid documents ADB pairing [38]. S, High.
- **Meta Quest:** Developer Mode via Meta Horizon app (Meta warns non-development use risks account limits [60]); Wi-Fi ADB via Meta Quest Developer Hub [34]. scrcpy view works, but Android keys/text/touch do not drive VR controllers/hands; 2D panels/scripts only. S/M, Med.
- **Wear OS:** wireless debugging with on-watch code [35]; screencap/scrcpy and key/touch work, but tiny screen, battery and weak use case. M, Low.
- **Chromebooks:** ADB toggle in Linux settings (no developer mode since Chrome 81) [36]; exposes only the Android container, so scrcpy controls Android apps, not ChromeOS. S/M, Low/Med.
- **Android Automotive:** AOSP gates ADB behind OEM-signed tokens, so production cars normally block `no_debugging_features` [37]. Emulators/bench units/unlocked cars only. L, Low; safety risk.

### Smart TVs

No clean third-party video API; combine HDMI capture with remote/screenshot control.

- **LG webOS:** Developer Mode + webOS CLI (Apache-2.0) [39]; `executeOneShot` saves PNG/BMP frames [40]. Paired SSAP pointer socket sends buttons/click/move (`wss://TV:3001` on 2023+; lgtv2, MIT) [42]. Some calls need root; Homebrew Channel (MIT) exists where exploits do [41]. M, Med.
- **Samsung Tizen:** Dev Mode (Apps, `12345`, host IP) + certificate enables sdb [43]. Control 2.0 (port 8002, PIN token) sends keys [44]; TizenBrew (GPL-3.0) simplifies homebrew [45]. sdb targets app deployment/debugging, not system capture [43][44]; use HDMI capture. M, Low/Med.
- **Roku:** ECP (port 8060) sends keys and launches apps; since OS 14.1, keys require Control by mobile apps = Enabled [46]. No retail ECP capture endpoint; use HDMI capture [47]. S, Med.

### Apple TV and iPhone/iPad

Apple TV: HDMI capture; HDCP playback is blocked [51]. pyatv (MIT) gives remote commands, keyboard, app list/launch on tvOS 15+ after pairing; navigation/media only [48]. M, Med.

iPhone/iPad: Digital AV adapter + HDMI capture; HDCP switches on in media apps [50][51]. Without jailbreak, wired/Bluetooth pointer + AssistiveTouch gives pointer clicks, not raw multitouch [49]; PC acts as BLE/USB HID bridge. Official automation: Developer Mode + UI Automation + signed WebDriverAgent/Appium (UI tree, taps, screenshots; macOS-only) [52][53]. L, Low/Med.

### Raspberry Pi and Linux

Native Linux agent: ScreenCast portal/PipeWire capture (Wayland; X11/DRM fallbacks), uinput injection [26][27]. Raspberry Pi OS Bookworm+ uses Wayland; Pi Connect already offers free browser screen-share + shell on Wayland desktops, not Lite [54]. Ship .deb/AppImage/Flatpak. S/M, High for labs, kiosks, Pi clusters.

### Kindle

Jailbroken Kindles: grab the framebuffer, inject taps/keys via evdev. kindle-dev shows screenshot, 4 fps recording, taps and swipes over SSH [57]; FBInk (GPL-3.0) handles e-ink drawing [56]. WinterBreak is model/firmware-specific and fails on 5.18.1+ [55]. No video out; e-ink defeats video. L, Low.

### Generic HDMI capture + RP2040 HID

Pair a UVC HDMI capture card with an RP2040 enumerating as USB HID keyboard/mouse/gamepad. TinyUSB (MIT) and the Pico HID-composite example provide the stack and reports [58][59]. Stock on HDMI-out + USB-HID devices; no jailbreak, no UI tree. HDCP sources stay black [51]; OCR/screen understanding is the real cost. Latency is capture + vision + HID. M, high breadth; hardware BOM/support.

## Recommended 2.0 order

1. **Windows handheld PCs + Linux/Raspberry Pi agent** (S/M, High): reuse PC capture/input; prove the local agent.
2. **Android ADB expansion** (S-M, High): Android TV/Google TV/Fire TV remote and retro profiles first; then Quest, Wear OS, Chromebook apps.
3. **PS4, then PS5 via chiaki-ng** (S/M, High): isolate AGPL, add PSN/PIN pairing.
4. **Xbox retail via Greenlight** (M, High).
5. **3DS and PS Vita** (M, Med).
6. **HDMI-capture + RP2040 kit** (M, high breadth), then Roku ECP (S), Apple TV pyatv (S/M), LG webOS (M), Samsung Tizen (M).
7. **Steam Deck** (M/L, High): Desktop Mode first, Game Mode later.
8. **Defer:** Wii U, iPhone/iPad, Xbox Dev Mode, Kindle, Android Automotive.

## Sources

[1] https://github.com/streetpea/chiaki-ng
[2] https://chiaki-ng.github.io/chiaki-ng/setup/configuration
[3] https://github.com/GoldHEN/GoldHEN
[4] https://github.com/etaHEN/etaHEN
[5] https://github.com/unknownskl/greenlight
[6] https://github.com/unknownskl/xbox-xcloud-player
[7] https://support.xbox.com/en-US/help/games-apps/game-setup-and-play/how-to-set-up-remote-play
[8] https://learn.microsoft.com/en-us/windows/uwp/xbox-apps/devkit-activation
[9] https://learn.microsoft.com/en-us/windows/uwp/xbox-apps/device-portal-xbox
[10] https://xboxoneresearch.github.io/wiki/development/dev-portal-api/ext/remoteinput/
[11] https://xboxoneresearch.github.io/wiki/development/device-portal/
[12] https://github.com/wiiu-env/Aroma
[13] https://github.com/lousyphreak/wiiu-remote-mcp
[14] https://github.com/Maschell/StreamingPluginWiiU
[15] https://github.com/LumaTeam/Luma3DS
[16] https://github.com/LumaTeam/Luma3DS/wiki/Rosalina
[17] https://github.com/TuxSH/InputRedirectionClient-Qt
[18] https://github.com/xzn/NTR-HR
[19] https://github.com/samaBR85/3DSnickerStream
[20] https://github.com/devnoname120/vitastream
[21] https://github.com/devnoname120/vitacompanion
[22] https://github.com/hotdog-face/vita-agent-bridge
[23] https://store.steampowered.com/steamos/
[24] https://partner.steamgames.com/doc/steamhardware/steamdeck/faq
[25] https://docs.bazzite.gg/Advanced/sunshine/
[26] https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.ScreenCast.html
[27] https://docs.kernel.org/input/uinput.html
[28] https://github.com/LizardByte/Sunshine
[29] https://docs.lizardbyte.dev/projects/sunshine/latest/md_docs_2getting__started.html
[30] https://github.com/Genymobile/scrcpy
[31] https://github.com/viarotel-org/escrcpy/issues/665
[32] https://developer.android.com/training/tv/get-started/create
[33] https://developer.amazon.com/docs/fire-tv/connecting-adb-to-device.html
[34] https://developers.meta.com/vr/documentation/native/android/ts-mqdh-basic-usage
[35] https://developer.android.com/training/wearables/get-started/debug-wifi
[36] https://developer.android.com/develop/devices/chromeos/learn/development-environment
[37] https://source.android.com/docs/automotive/security/secure_dev_options
[38] https://github.com/gevky/classic-dockmode
[39] https://github.com/webos-tools/cli
[40] https://www.webosbrew.org/pages/commands-cheatsheet
[41] https://github.com/webosbrew/webos-homebrew-channel
[42] https://github.com/hobbyquaker/lgtv2
[43] https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html
[44] https://github.com/lvndry/samsung-tv-toolbox
[45] https://github.com/reisxd/TizenBrew
[46] https://developer.roku.com/dev/docs/external-control-api
[47] https://developer.roku.com/dev/docs/rsg-sdk-standing-docs-advanced-rk-ecp
[48] https://github.com/postlund/pyatv
[49] https://support.apple.com/en-us/111775
[50] https://support.apple.com/guide/ipad/connect-to-a-display-with-a-cable-ipadf1276cde/ipados
[51] https://help.elgato.com/hc/en-us/articles/360040482032-HDCP-and-Elgato-Capture-Devices
[52] https://developer.apple.com/videos/play/wwdc2022/110344/
[53] https://appium.github.io/appium-xcuitest-driver/latest/getting-started/device-setup/
[54] https://www.raspberrypi.com/documentation/services/connect.html
[55] https://kindlemodding.org/jailbreaking/WinterBreak/
[56] https://github.com/KindleModding/FBInk
[57] https://github.com/zampierilucas/kindle-dev
[58] https://github.com/hathach/tinyusb
[59] https://github.com/raspberrypi/pico-examples/tree/master/usb/device/dev_hid_composite
[60] https://developers.meta.com/horizon/documentation/native/android/mobile-device-setup/
