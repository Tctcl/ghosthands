# Ghosthands desktop helper

A small Windows program that lets Ghosthands (the Electron app) see and use one
window on the same computer. It decides nothing about permissions, risky
buttons or logging; the app does that. It reads one JSON object per line on
stdin and writes one JSON object per line on stdout. Anything else goes to
stderr.

The program is per-monitor DPI aware (V2). All coordinates are physical pixels
relative to the window's top left corner (the DWM extended frame bounds). A
window is named by `window` (its HWND as a decimal string) plus `pid`; every
call checks that the HWND still belongs to that pid, otherwise it answers
`gone`.

## Build

```sh
cargo build --release --manifest-path native/desktop-helper/Cargo.toml
cargo clippy --manifest-path native/desktop-helper/Cargo.toml -- -D warnings
cargo test --manifest-path native/desktop-helper/Cargo.toml
```

The executable is `native/desktop-helper/target/release/ghosthands-desktop-helper.exe`.
electron-builder copies it to `resources/desktop-helper/ghosthands-desktop-helper.exe`
in the Windows install; the CI installer workflow builds it next to the camera
helper.

## Protocol

Request: `{"id":1,"do":"...",...}`. Answer:
`{"id":1,"ok":true,"result":{...}}` or
`{"id":1,"ok":false,"code":"gone|not_front|covered|changed|blocked|failed","message":"..."}`.
Events have no id: `{"event":"user"}` means the person used the real mouse or
keyboard (at most once per 200 ms; never says which key).

- `list` -> `{"windows":[{"window","pid","exe","title","elevated","minimized","front","width","height"}]}`.
  Visible top-level app windows only.
- `tree` `{window,pid,max}` -> `{"nodes":[{"key","parent","role","name","value"?,"password","enabled","focused","offscreen","x","y","width","height","patterns":[...]}],"cut":bool}`.
  UI Automation control view with a cache request. `max` defaults to 2000;
  text is capped at 500 characters. Password values are never sent.
- `check` `{window,pid,key}` -> the fresh node plus `"at":{"x","y"}` and `"reachable":bool`.
  Scrolls the element into view first if it is offscreen.
- `front` `{window,pid}` -> restores if minimized and brings the window to the
  front; `not_front` if Windows refuses.
- `click` `{window,pid,x,y,button:"left"|"right",count:1|2}`,
  `scroll` `{window,pid,x,y,dx,dy}`,
  `drag` `{window,pid,from:{x,y},to:{x,y}}`,
  `text` `{window,pid,text}` (Unicode),
  `key` `{window,pid,key,modifiers:["ctrl"|"alt"|"shift"]}`.
  Sent with SendInput. Before every SendInput it checks that the target is the
  foreground window (`not_front`) and for the mouse that WindowFromPoint
  belongs to it (`covered`). The mouse is put back afterwards.
- `release` -> lifts every key and mouse button this program holds down.
- `picture` `{window,pid,quality}` -> `{"jpeg":"base64","width","height"}` from
  PrintWindow with `PW_RENDERFULLCONTENT`.
- `cursor` `{window,pid,x,y,label,color}` shows a click-through,
  never-activated, topmost layered cursor that is excluded from capture;
  without `x` it hides.

On stdin close the program releases held keys and buttons and exits.

## Threads and safety

One thread runs the low-level hooks with a message loop, one runs UI Automation
(MTA), one owns the cursor overlay, and the stdin thread stays free so
`release` works while `tree` runs. The tests only create their own plain Win32
window with a button, an edit, a password edit and a list; they never send
input to another window. On a locked desktop the tests check that input is
refused.
