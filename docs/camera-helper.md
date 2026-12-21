# Camera helper protocol

Status: specification and current implementation of the native Windows camera
helper (`native/camera-helper`). The crate compiles and its protocol and frame
ring have unit tests. A real Windows 11 Frame Server activation, a real
DirectShow graph, elevated registration and apps seeing the camera have not
been verified on hardware yet. Linux uses ffmpeg with v4l2loopback without this
helper.

Windows 11 uses Media Foundation (`MFCreateVirtualCamera`) for its virtual
camera. Windows 10 uses a DirectShow virtual camera filter, registered once
with administrator rights at install; Media Foundation-only apps such as the
Windows Camera app will not see the DirectShow camera. Both use the same
helper protocol on stdin and stdout, with a different helper implementation
behind it.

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
2. **Raw NV12 frames:** a 4-byte big-endian unsigned length `N`, followed by
   exactly `N` bytes of NV12 pixel data. `N` must be at least 1 and at most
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
| Ghosthands to helper | `{"type":"start","width":1280,"height":720,"fps":30,"pixelFormat":"nv12"}` | Start a virtual camera with this format. `pixelFormat` is always `"nv12"`. |
| Helper to Ghosthands | `{"type":"started"}` | The virtual camera exists and is ready for frames. |
| Helper to Ghosthands | `{"type":"error","message":"..."}` | The helper could not start or stream. `message` is plain text for the user. |
| Ghosthands to helper | frame | One NV12 frame as described above. |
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
3. Ghosthands writes frames as length-prefixed NV12. Frames may arrive before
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
  NV12 size before allocating or writing to a driver.
- The helper opens no network sockets and writes nothing outside the virtual
  camera it registers.
- Ghosthands spawns the helper path with an argument array and passes no user
  text as shell syntax.

## Backends

- **Windows 11 (`mf`)**: Media Foundation helper that registers a virtual
  camera with `MFCreateVirtualCamera`. It needs no third-party camera driver.
- **Windows 10 (`directshow`)**: DirectShow helper with a virtual camera filter
  registered once with administrator rights at install. Media Foundation-only
  apps such as the Windows Camera app will not see it.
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
- **Frame bridge:** after `start`, the helper creates a named shared-memory ring
  (`Global\GhosthandsCameraRingV1`, falling back to
  `Local\GhosthandsCameraRingV1`) with four NV12 slots and lock-free sequence
  markers. Each stdin frame is copied into the next slot. The Media Foundation
  media source and the DirectShow filter both run in other processes (the frame
  server or the consuming app), open the same ring and read the newest complete
  frame. The source DLL does not sit in the helper process.
- **Windows 11 (`mf`):** the helper loads `MFCreateVirtualCamera` from
  `mfsensorgroup.dll` at run time, creates a session-lifetime virtual camera for
  the current user with friendly name "Ghosthands Camera" and `sourceId` equal to
  the media source CLSID, and removes it on stop or when stdin closes. The
  media source is the COM class in the helper DLL, registered under HKLM.
- **Windows 10 (`directshow`):** the helper only creates the shared-memory ring
  and writes frames. The DirectShow filter in the helper DLL enumerates one NV12
  output pin, reads the ring on a worker thread while running and pushes
  `IMediaSample` frames to the connected input pin.
- **Registration:** `ghosthands-camera-helper register` writes the Media
  Foundation source CLSID, the DirectShow filter CLSID and the video input
  device category instance under HKLM;
  `ghosthands-camera-helper unregister` removes them. Both need administrator
  rights and are called by the NSIS include `build/installer.nsh` on install and
  uninstall. The DLL also exports `DllGetClassObject`, `DllCanUnloadNow`,
  `DllRegisterServer` and `DllUnregisterServer`.
- **Ghosthands wiring:** `src/main/camera/windows-helper.ts` resolves the
  helper under `resources/camera-helper` when packaged and under
  `native/camera-helper/target/release` in development, starts it with an
  argument array (`--backend mf` or `--backend directshow`), and reports the
  backend available only when the executable, the DLL and the backend's HKLM
  CLSID registration are present.
- **Verified locally:** `cargo test` (14 tests covering control-line JSON
  parsing and validation, NV12 size limits, stream framing, ring layout, slot
  wrapping, header validation, incomplete slots and a frame passing through
  the named shared memory), `cargo build --release`,
  a directshow start/frame/stop exchange with the built helper over
  stdin/stdout, and `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm build`.
- **Not verified:** a Windows 11 app or Frame Server actually activating the
  media source and showing the camera; a Windows 10 DirectShow graph or app
  showing the filter; the elevated `register`/`unregister` commands or the NSIS
  installer running them; delivering camera frames end to end through
  Ghosthands (the protocol carries NV12, and the camera session output still
  has to be provided in that format). Some optional COM methods (pause, seek
  and sample media type) return `E_NOTIMPL`.
