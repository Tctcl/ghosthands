# Camera helper protocol

Status: specification and current implementation of the native Windows camera
helper (`native/camera-helper`). Checked on Windows 11 with OBS 33 and ffmpeg.
Windows 10, Discord, Teams and browsers have not been tried yet. Linux uses
ffmpeg with v4l2loopback without this helper.

Windows 10 and 11 use the same DirectShow camera filter, which runs inside the
receiving program, the way OBS's own virtual camera does. Programs that only
use Media Foundation, such as the Windows Camera app, do not see it. The
Windows 11 camera API (`MFCreateVirtualCamera`) is not used: its camera runs in
a Windows service that can reach neither the user's shared memory nor a
per-user installation.

The main process speaks the protocol through
`src/main/camera/helper-client.ts`. The helper is started with an argument
array (never a shell string). Ghosthands writes control messages and frames to
the helper's stdin, reads control messages from its stdout, and ignores or logs
stderr output.

## Framing

The helper's stdin and stdout carry two kinds of messages in one stream:

1. **Control lines:** one UTF-8 JSON object per line, ending with `\n`. Every
   object has a string `type` field. There is no other whitespace between
   messages. A JSON object begins with `{` (`0x7b`).
2. **Frames:** a 4-byte big-endian unsigned length `N`, followed by exactly `N`
   bytes: a raw NV12 picture, or one encoded H.264 picture (Annex B), depending
   on `pixelFormat`. `N` must be at least 1 and at most
   67,108,864 bytes (64 MiB). Because the length limit is far below `0x7b000000`,
   the first byte of a frame is never `{`, so the two kinds cannot be confused.

Each frame's width and height are the values from the active `start` control
message. A frame has `N = width * height * 3 / 2` bytes:

- `width * height` bytes of Y samples, row by row from top to bottom;
- `width * height / 2` bytes of interleaved U and V samples, with U and V for
  each 2x2 block and rows in pairs (`height / 2` chroma rows of `width` bytes).

Width and height must be even. Frames are sent in presentation order at the
frame rate in `start`. A frame has no newline and no JSON header.

## Control messages

All messages are JSON objects with a string `type`.

| Direction | Message | Meaning |
| --- | --- | --- |
| Ghosthands to helper | `{"type":"start","width":1280,"height":720,"fps":30,"pixelFormat":"nv12"}` | Start a virtual camera with this format. `pixelFormat` is `"nv12"` or `"h264"`. With H.264 the size is only a first guess; the video decides. |
| Helper to Ghosthands | `{"type":"started"}` | The virtual camera exists and is ready for frames. |
| Helper to Ghosthands | `{"type":"error","message":"..."}` | The helper could not start or stream. `message` is plain text for the user. |
| Ghosthands to helper | frame | One frame as described above. |
| Ghosthands to helper | `{"type":"stop"}` | Stop streaming and remove the virtual camera. |
| Helper to Ghosthands | `{"type":"stopped"}` | The camera stopped and resources are released. |
| Helper to Ghosthands | `{"type":"error","message":"..."}` | An error while streaming. |

The helper may send other control lines with a `type` field; Ghosthands ignores
unknown types and passes them to its control listeners. An error line rejects a
pending `start` or `stop` request.

## Lifecycle

1. Ghosthands starts the helper process when the camera mode starts and a
   virtual camera backend reports available.
2. Ghosthands writes the `start` control line. The helper must answer with
   exactly one `started` or `error` line before frames are sent.
3. Ghosthands writes length-prefixed frames. Frames may arrive before
   the helper finishes presentation setup; the helper can drop frames until it
   is ready, but must keep reading.
4. On stop, Ghosthands writes `{"type":"stop"}` and waits up to 5 seconds for
   `stopped`, then kills the process. The helper must also exit when stdin
   closes, and must clean up its camera registration and threads before exit.
5. If the helper exits or reports an error, Ghosthands marks the virtual camera
   unavailable for that session and keeps the live preview working. Errors are
   shown in plain words; the helper never blocks the whole app.

## Validation and security

- The helper parses control lines with a size limit (64 KiB is enough) and
  rejects malformed JSON or objects without a string `type`.
- Frame lengths are validated against 64 MiB and the active format's expected
  size (raw NV12) before allocating or writing to a driver.
- The helper opens no network sockets and writes nothing outside the virtual
  camera it registers.
- Ghosthands spawns the helper path with an argument array and passes no user
  text as shell syntax.

## Backends

- **Windows 10 and 11 (`directshow`)**: this helper and its camera filter, added
  for the current Windows account. No administrator rights.
- **Linux (`v4l2loopback`)**: not a helper process; Ghosthands starts `ffmpeg`
  as a child process and writes frames to its stdin, targeting a
  `/dev/videoN` device whose `card_label` is `Ghosthands`.

Setup instructions for users are at
<https://tctcl.de/apps/ghosthands/docs/camera-and-audio/>.

## As built

- **Crate:** `native/camera-helper` builds the executable
  `ghosthands-camera-helper.exe` and the COM server DLL
  `ghosthands_camera_helper.dll`. Dependencies are `windows` and `windows-core`
  from Microsoft (listed in NOTICE).
- **Decoding:** with `h264` the helper decodes the phone's video with the decoder
  built into Windows. Windows N editions need the Media Feature Pack.
- **Frame bridge:** the helper writes pictures into a named shared-memory ring
  (`Local\GhosthandsCameraRingV2`) with four NV12 slots and lock-free sequence
  markers. It always has room for 3840 x 2160, because a program can keep it open
  while the phone's camera restarts in another format.
- **Camera filter:** the DLL is loaded by the receiving program. It offers NV12,
  I420 and YUY2 in the phone's own size and common sizes, scales the picture to
  the chosen size with black bars where needed, and shows black while the phone's
  camera is off.
- **Registration:** `ghosthands-camera-helper register` writes the filter's CLSID
  and its entry in the video input category under `HKEY_CURRENT_USER`;
  `unregister` removes them. The installer option and **Add virtual camera** in
  the app run it. Programs running as administrator ignore registrations of a
  single account and do not see the camera.
- **Ghosthands wiring:** `src/main/camera/windows-helper.ts` resolves the
  helper under `resources/camera-helper` when packaged and under
  `native/camera-helper/target/release` in development, starts it with an
  argument array, and reports the camera available only when the executable, the
  DLL and a registration of that same DLL are present.
- **Verified on Windows 11:** unit tests; ffmpeg receiving all three formats in
  five sizes, wide and upright; OBS 33 listing the camera, showing it, turning
  black when it stops and continuing when it returns; a phone's camera going
  through Ghosthands into OBS.
- **Not verified:** Windows 10, Discord, Teams, Zoom and browsers. 32-bit
  programs do not see the camera, because the DLL is 64-bit.
