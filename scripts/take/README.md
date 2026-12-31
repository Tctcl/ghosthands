# Takes: what a test run leaves behind for a progress video

A test writes a **take**: a folder with `take.json` and the media it names. The cutter turns one or more takes into a video.
The recorder lives in the public Ghosthands repo (`scripts/take/`), the cutter in the private marketing repo (`media/`). This file is the contract.

```jsonc
{
  "version": 1,
  "title": "Phone cameras as real cameras",   // what was worked on, for the opening card
  "area": "camera",                           // short word: camera, browser, desktop, phone, flows...
  "startedAt": "2026-12-30T15:19:00.000Z",
  "commit": "d01c31c",
  "run": "2026-12-30-1519-m3k8a1",            // optional, the run id in .take-run
  "device": "Pixel 7 Pro",                    // optional, a model name, never a serial
  "scenes": [
    {
      "id": "tele-manual",
      "caption": "Manual ISO on the tele lens",  // one short plain sentence, sentence case
      "detail": "It was ignored before",         // optional, smaller
      "kind": "clip",                            // clip | compare | pictures | number
      "media": [
        { "file": "tele.mp4", "label": "ISO 1142", "seconds": 4.2, "turn": 90, "crop": [0, 0.2, 1, 0.8],
          "idle": [[1.2, 3.0]] }                 // clip only: waiting that may be run faster, in seconds
      ],
      "values": [{ "label": "Frames a second", "before": 30, "after": 60, "unit": "fps" }],
      "ok": true
    }
  ],
  "checks": { "passed": 2907, "failed": 0 }      // optional, for the closing card
}
```

- `compare` has exactly two media, before then after. `pictures` one to six. `number` has `values` and may have media behind it.
- `run` is the run id already in the take's `.take-run` file. Takes with the same `run` share the same `checks`.
- `crop` is [left, top, width, height] as fractions of the upright picture: only that part may ever be shown. `turn` is clockwise in degrees.
- Files are plain names inside the folder. A media file that is missing or a scene without anything to show is skipped with a line in the log.
- Scenes are in the order they happened. A scene with `ok: false` is a real failure and is shown as one, never as a success.
- A take is private: it can show the owner's desk or screen. It is git-ignored in both repos and never uploaded by a tool.

## How to use it in a test

Call it always. Without `GHOSTHANDS_TAKE` every call does nothing and costs nothing, and no file is written.

```ts
import { onTestFailed, onTestFinished } from "vitest";
import { browserPage, startTake } from "../../../../scripts/take/take.ts";

it("fills a form in one call", async () => {
  const take = startTake({ title: "Fill a form in one call", area: "browser" });
  const scene = take.scene("form", "Fill a form in one call", { detail: "Select, tick, type and press" });
  const recording = browserPage(browser.cdp);
  await recording.start();
  onTestFailed(() => scene.fail());
  onTestFinished(async () => {
    try {
      take.clip(scene, await recording.stop(), { label: "Form" });
    } finally {
      take.finish();
    }
  });
  // test actions here
});
```

`startTake({ title, area, device? })` makes its own folder under `GHOSTHANDS_TAKE` (date and area) and writes `take.json` after every change. `device` is a model name, never a serial.

- `take.scene(id, caption, { detail?, kind? })` returns a scene. `scene.picture(fileOrBytes, { label?, crop?, turn? })` adds a picture; `scene.clip(clipResult, options)` adds a clip; `scene.compare(before, after)` adds before and after; `scene.number(label, before, after, unit)` adds a value; `scene.fail()` marks a real failure. Pictures and clips can also be added with `take.picture(scene, ...)` and `take.clip(scene, ...)`.
- `take.checks(passed, failed)` sets the closing numbers and `take.finish()` writes the final `take.json`. A crash before `finish()` still leaves a valid take.
- Sources have `await start()` and `await stop()`. `stop()` gives `{ file, seconds, idle? }` for `take.clip`.
  - `phoneScreen(serial)` records with `adb shell screenrecord` in the phone's temporary folder, pulls and deletes it, and records longer than 3 minutes in parts. It needs the serial from the caller and never picks a phone.
  - `browserPage(pageOrCdp)` records a page of a browser the test started with `Page.startScreencast`, keeping the real times of the frames, and encodes an mp4 with ffmpeg. Start it after the page has loaded. It uses a 1280x720 viewport (deviceScaleFactor 2 when the screencast frames get bigger, otherwise 1), clears the viewport afterwards, and keeps recording for 0.8 s after `stop()` is called.
  - `window(title)` records one Windows window by its exact title with ffmpeg `gdigrab`. It is only for windows the test opened itself. Recording the whole desktop is not possible and the call says so.
  - `videoFile(path)` uses an existing recording, such as a camera MP4, and leaves it untouched.
- Missing files, missing sources and empty scenes are skipped with a line on stderr. Nothing is written outside the take folder.

Run a test run with takes:

```sh
pnpm take pnpm test:browser
```

`pnpm take` sets `GHOSTHANDS_TAKE` to `takes/` (or the folder already in `GHOSTHANDS_TAKE`), runs the command, and prints each take folder with the command to cut it in the marketing repo's `media/` folder. The Vitest reporter adds the passed and failed test counts to the takes of that run, or writes a take with only the checks when the run made none. Parallel runs get their own folders and do not touch each other's takes. ffmpeg and ffprobe must be on `PATH` when a video source runs; recording a window needs Windows.
