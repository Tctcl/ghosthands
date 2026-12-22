# Phone audio helper

`PhoneAudioServer.java` is the small Android-side player for **Phone speaker**
(PC audio on the phone). It reads raw PCM (48 kHz, stereo, signed 16-bit little
endian) from a local abstract socket reached through `adb forward` and plays it
with `AudioTrack` using the media usage, so Android routes it to the phone
speaker or a connected Bluetooth headset.

The app pushes the compiled dex to `/data/local/tmp/ghosthands-phone-audio.dex`
and runs it like scrcpy-server:

```sh
adb shell CLASSPATH=/data/local/tmp/ghosthands-phone-audio.dex app_process / com.ghosthands.audio.PhoneAudioServer ghosthands_audio_00000001
```

## Build

Requires a JDK (`javac` and `java` on PATH or `JAVA_HOME`) and the Android SDK
with platform-tools/platform (`android.jar`) and build-tools (`d8.jar`). The
SDK is looked up through `ANDROID_HOME`, `ANDROID_SDK_ROOT`, or the default
Android Studio folders.

```sh
pnpm build:phone-audio
```

The script lives at `native/phone-audio/build.ts`. It compiles the source with `javac` and converts it with the
SDK's `d8` into `resources/phone-audio.dex`. Ghosthands does not bundle the
Android SDK. If the dex is missing, Phone speaker returns:

```
Phone speaker needs the helper built: run pnpm build:phone-audio
```
