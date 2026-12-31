//! Integration test against a window this test creates itself.
//!
//! It never sends input to any other window: every request targets an HWND
//! owned by this test process. On a locked desktop the test checks that the
//! helper refuses input and skips the interactive parts.

use std::ffi::c_void;
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{self, Receiver};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::{
    GetCurrentProcessId, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, FindWindowW, GetAncestor,
    GetForegroundWindow, GetMessageW, GetWindowLongPtrW, GetWindowRect, IsWindowVisible,
    PostMessageW, RegisterClassExW, SendMessageW, SetWindowPos, ShowWindow, TranslateMessage,
    WindowFromPoint, GA_ROOT, GWL_EXSTYLE, HWND_NOTOPMOST, HWND_TOPMOST, LB_ADDSTRING, MSG,
    SW_HIDE, SW_MINIMIZE, SW_SHOW, WINDOW_EX_STYLE, WINDOW_STYLE, WM_CLOSE, WM_COMMAND, WM_DESTROY,
    WM_GETTEXT, WM_GETTEXTLENGTH, WM_SETTEXT, WNDCLASSEXW, WNDCLASS_STYLES, WS_CHILD,
    WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
    WS_OVERLAPPEDWINDOW, WS_VISIBLE,
};

const BUTTON_ID: usize = 101;
const EDIT_ID: usize = 102;
const PASSWORD_ID: usize = 103;
const LIST_ID: usize = 104;

static CLICKS: AtomicUsize = AtomicUsize::new(0);
static TEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

unsafe extern "system" fn test_window_proc(
    window: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match message {
        WM_COMMAND => {
            if wparam.0 & 0xffff == BUTTON_ID {
                CLICKS.fetch_add(1, Ordering::SeqCst);
            }
            LRESULT(0)
        }
        WM_DESTROY => {
            windows::Win32::UI::WindowsAndMessaging::PostQuitMessage(0);
            LRESULT(0)
        }
        _ => DefWindowProcW(window, message, wparam, lparam),
    }
}

struct OwnWindow {
    hwnd: usize,
    thread: Option<JoinHandle<()>>,
}

impl OwnWindow {
    fn close(&mut self) {
        unsafe {
            let _ = PostMessageW(
                Some(HWND(self.hwnd as *mut _)),
                WM_CLOSE,
                WPARAM(0),
                LPARAM(0),
            );
        }
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

fn create_window(
    title: &str,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    with_controls: bool,
    topmost: bool,
) -> OwnWindow {
    let (tx, rx) = mpsc::channel::<usize>();
    let title = title.to_string();
    let thread = std::thread::spawn(move || unsafe {
        let instance = GetModuleHandleW(None).expect("module handle");
        let class_name = wide("GhosthandsHelperTestWindow");
        let class = WNDCLASSEXW {
            cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
            style: WNDCLASS_STYLES(0),
            lpfnWndProc: Some(test_window_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: instance.into(),
            hIcon: Default::default(),
            hCursor: Default::default(),
            hbrBackground: windows::Win32::Graphics::Gdi::HBRUSH(
                (windows::Win32::Graphics::Gdi::COLOR_WINDOW.0 + 1) as usize as *mut c_void,
            ),
            lpszMenuName: PCWSTR::null(),
            lpszClassName: PCWSTR(class_name.as_ptr()),
            hIconSm: Default::default(),
        };
        let _ = RegisterClassExW(&class);
        let wide_title = wide(&title);
        let exstyle = if topmost {
            WINDOW_EX_STYLE(WS_EX_TOPMOST.0)
        } else {
            WINDOW_EX_STYLE(0)
        };
        let parent = CreateWindowExW(
            exstyle,
            PCWSTR(class_name.as_ptr()),
            PCWSTR(wide_title.as_ptr()),
            WS_OVERLAPPEDWINDOW | WS_VISIBLE,
            x,
            y,
            width,
            height,
            None,
            None,
            Some(instance.into()),
            None,
        )
        .expect("test window");
        if with_controls {
            let button_text = wide("Press");
            let empty = wide("");
            let list_class = wide("LISTBOX");
            let static_class = wide("STATIC");
            let button_class = wide("BUTTON");
            let edit_class = wide("EDIT");
            let child = |class: PCWSTR,
                         text: PCWSTR,
                         style: WINDOW_STYLE,
                         x: i32,
                         y: i32,
                         w: i32,
                         h: i32,
                         id: usize| {
                CreateWindowExW(
                    WINDOW_EX_STYLE(0),
                    class,
                    text,
                    WS_CHILD | WS_VISIBLE | style,
                    x,
                    y,
                    w,
                    h,
                    Some(parent),
                    Some(windows::Win32::UI::WindowsAndMessaging::HMENU(id as *mut _)),
                    Some(instance.into()),
                    None,
                )
                .expect("child control")
            };
            let box_text = wide("Extra cheese");
            // An automatic checkbox (BS_AUTOCHECKBOX), ticked at once (BM_SETCHECK).
            let ticked = child(
                PCWSTR(button_class.as_ptr()),
                PCWSTR(box_text.as_ptr()),
                WINDOW_STYLE(3),
                200,
                230,
                150,
                24,
                900,
            );
            SendMessageW(ticked, 0x00F1, Some(WPARAM(1)), Some(LPARAM(0)));
            let _ = child(
                PCWSTR(button_class.as_ptr()),
                PCWSTR(button_text.as_ptr()),
                WINDOW_STYLE(0),
                10,
                10,
                110,
                32,
                BUTTON_ID,
            );
            let _ = child(
                PCWSTR(edit_class.as_ptr()),
                PCWSTR(empty.as_ptr()),
                WINDOW_STYLE(0x80),
                10,
                50,
                220,
                24,
                EDIT_ID,
            );
            let _ = child(
                PCWSTR(edit_class.as_ptr()),
                PCWSTR(empty.as_ptr()),
                WINDOW_STYLE(0x80 | 0x20),
                10,
                80,
                220,
                24,
                PASSWORD_ID,
            );
            let _ = child(
                PCWSTR(list_class.as_ptr()),
                PCWSTR(static_class.as_ptr()),
                WINDOW_STYLE(0x800000),
                10,
                112,
                220,
                100,
                LIST_ID,
            );
            let list_window =
                windows::Win32::UI::WindowsAndMessaging::GetDlgItem(Some(parent), LIST_ID as i32)
                    .unwrap();
            for item in ["First item", "Second item", "Third item"] {
                let item_text = wide(item);
                SendMessageW(
                    list_window,
                    LB_ADDSTRING,
                    Some(WPARAM(0)),
                    Some(LPARAM(item_text.as_ptr() as isize)),
                );
            }
            let label = wide("Label text");
            let _ = child(
                PCWSTR(static_class.as_ptr()),
                PCWSTR(label.as_ptr()),
                WINDOW_STYLE(0),
                10,
                220,
                200,
                20,
                105,
            );
        }
        let _ = tx.send(parent.0 as usize);
        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).0 > 0 {
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }
    });
    let hwnd = rx
        .recv_timeout(Duration::from_secs(10))
        .expect("window handle");
    OwnWindow {
        hwnd,
        thread: Some(thread),
    }
}

struct Client {
    child: Child,
    stdin: ChildStdin,
    rx: Receiver<Value>,
    next_id: u64,
}

impl Client {
    fn start() -> Self {
        let mut child = Command::new(env!("CARGO_BIN_EXE_ghosthands-desktop-helper"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()
            .expect("start helper");
        let stdin = child.stdin.take().expect("stdin");
        let stdout = child.stdout.take().expect("stdout");
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines() {
                let Ok(line) = line else { break };
                if let Ok(value) = serde_json::from_str::<Value>(&line) {
                    if tx.send(value).is_err() {
                        break;
                    }
                }
            }
        });
        Self {
            child,
            stdin,
            rx,
            next_id: 1,
        }
    }

    fn call(&mut self, mut request: Value) -> Value {
        let id = self.next_id;
        self.next_id += 1;
        request
            .as_object_mut()
            .unwrap()
            .insert("id".to_string(), json!(id));
        let line = serde_json::to_string(&request).unwrap();
        self.stdin.write_all(line.as_bytes()).unwrap();
        self.stdin.write_all(b"\n").unwrap();
        self.stdin.flush().unwrap();
        let deadline = Instant::now() + Duration::from_secs(15);
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            let value = self
                .rx
                .recv_timeout(remaining)
                .expect("helper response in time");
            if value.get("event").is_some() {
                continue;
            }
            if value.get("id") == Some(&json!(id)) {
                return value;
            }
        }
    }

    fn ok(&mut self, request: Value) -> Value {
        let response = self.call(request);
        assert_eq!(
            response.get("ok"),
            Some(&json!(true)),
            "response: {response}"
        );
        response.get("result").cloned().unwrap_or(Value::Null)
    }

    fn fail(&mut self, request: Value, expected_code: &str) -> Value {
        let response = self.call(request);
        assert_eq!(
            response.get("ok"),
            Some(&json!(false)),
            "response: {response}"
        );
        assert_eq!(
            response.get("code").and_then(Value::as_str),
            Some(expected_code),
            "response: {response}"
        );
        response
    }

    fn stop(mut self) {
        drop(self.stdin);
        let status = self.child.wait().expect("helper exit");
        assert!(status.success());
    }
}

fn control_text(hwnd: HWND) -> String {
    unsafe {
        let len = SendMessageW(hwnd, WM_GETTEXTLENGTH, Some(WPARAM(0)), Some(LPARAM(0))).0 as usize;
        let mut buffer = vec![0u16; len + 1];
        SendMessageW(
            hwnd,
            WM_GETTEXT,
            Some(WPARAM(buffer.len())),
            Some(LPARAM(buffer.as_mut_ptr() as isize)),
        );
        String::from_utf16_lossy(&buffer[..len])
    }
}

fn find_key(nodes: &[Value], role: &str, name: &str) -> String {
    nodes
        .iter()
        .find(|node| {
            node.get("role").and_then(Value::as_str) == Some(role)
                && node.get("name").and_then(Value::as_str) == Some(name)
        })
        .and_then(|node| node.get("key").and_then(Value::as_str))
        .map(str::to_string)
        .unwrap_or_else(|| panic!("no node {role} {name}"))
}

/// 0 = unlocked desktop, 1 = lock screen, 2 = no interactive desktop.
fn desktop_state() -> u8 {
    unsafe {
        let foreground = windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow();
        if foreground.0.is_null() {
            return 2;
        }
        let mut pid = 0u32;
        windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId(
            foreground,
            Some(&mut pid),
        );
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return 0;
        };
        let mut buffer = [0u16; 1024];
        let mut len = buffer.len() as u32;
        let ok = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(buffer.as_mut_ptr()),
            &mut len,
        )
        .is_ok();
        let _ = CloseHandle(process);
        if ok
            && String::from_utf16_lossy(&buffer[..len as usize])
                .to_lowercase()
                .contains("lockapp.exe")
        {
            1
        } else {
            0
        }
    }
}

fn create_many_controls_window(count: usize) -> OwnWindow {
    let (tx, rx) = mpsc::channel::<usize>();
    let thread = std::thread::spawn(move || unsafe {
        let instance = GetModuleHandleW(None).expect("module handle");
        let class_name = wide("GhosthandsHelperManyWindow");
        let class = WNDCLASSEXW {
            cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
            style: WNDCLASS_STYLES(0),
            lpfnWndProc: Some(test_window_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: instance.into(),
            hIcon: Default::default(),
            hCursor: Default::default(),
            hbrBackground: windows::Win32::Graphics::Gdi::HBRUSH(
                (windows::Win32::Graphics::Gdi::COLOR_WINDOW.0 + 1) as usize as *mut c_void,
            ),
            lpszMenuName: PCWSTR::null(),
            lpszClassName: PCWSTR(class_name.as_ptr()),
            hIconSm: Default::default(),
        };
        let _ = RegisterClassExW(&class);
        let title = wide("Ghosthands helper many");
        let parent = CreateWindowExW(
            WINDOW_EX_STYLE(0),
            PCWSTR(class_name.as_ptr()),
            PCWSTR(title.as_ptr()),
            WS_OVERLAPPEDWINDOW | WS_VISIBLE,
            20,
            20,
            360,
            500,
            None,
            None,
            Some(instance.into()),
            None,
        )
        .expect("many window");
        let list_class = wide("LISTBOX");
        let empty = wide("");
        let list = CreateWindowExW(
            WINDOW_EX_STYLE(0),
            PCWSTR(list_class.as_ptr()),
            PCWSTR(empty.as_ptr()),
            WS_CHILD | WS_VISIBLE | WINDOW_STYLE(0x800000),
            5,
            5,
            320,
            430,
            Some(parent),
            Some(windows::Win32::UI::WindowsAndMessaging::HMENU(
                std::ptr::dangling_mut::<c_void>(),
            )),
            Some(instance.into()),
            None,
        )
        .expect("list");
        for index in 0..count {
            let text = wide(&format!("Row {index}"));
            SendMessageW(
                list,
                LB_ADDSTRING,
                Some(WPARAM(0)),
                Some(LPARAM(text.as_ptr() as isize)),
            );
        }
        let _ = tx.send(parent.0 as usize);
        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).0 > 0 {
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }
    });
    let hwnd = rx
        .recv_timeout(Duration::from_secs(30))
        .expect("many window handle");
    OwnWindow {
        hwnd,
        thread: Some(thread),
    }
}

#[test]
fn tree_thousand_elements() {
    let _guard = TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let pid = unsafe { GetCurrentProcessId() };
    let mut window = create_many_controls_window(1000);
    let mut client = Client::start();
    let handle = window.hwnd.to_string();
    let first = Instant::now();
    let tree = client.ok(json!({ "do": "tree", "window": handle, "pid": pid }));
    let first_time = first.elapsed();
    let nodes = tree["nodes"].as_array().expect("nodes");
    eprintln!(
        "tree first call with {} nodes took {:?}",
        nodes.len(),
        first_time
    );
    assert!(nodes.len() >= 1000, "tree has {} nodes", nodes.len());
    assert_eq!(tree["cut"], json!(false));
    let second = Instant::now();
    let tree = client.ok(json!({ "do": "tree", "window": handle, "pid": pid }));
    let second_time = second.elapsed();
    eprintln!(
        "tree second call with {} nodes took {:?}",
        tree["nodes"].as_array().unwrap().len(),
        second_time
    );
    assert!(second_time < Duration::from_secs(10));
    window.close();
    client.stop();
}

#[test]
fn helper_sees_and_uses_its_own_window() {
    let _guard = TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let pid = unsafe { GetCurrentProcessId() };
    let mut first = create_window("Ghosthands helper test", 80, 80, 420, 320, true, false);
    let mut second = create_window("Ghosthands helper second", 600, 120, 320, 240, false, false);
    let mut client = Client::start();
    let first_window = first.hwnd.to_string();
    let second_window = second.hwnd.to_string();

    // list finds the window.
    let listed = client.ok(json!({ "do": "list" }));
    let windows = listed["windows"].as_array().expect("windows");
    let found = windows
        .iter()
        .find(|item| item["window"].as_str() == Some(first_window.as_str()))
        .expect("test window in list");
    assert_eq!(found["pid"], json!(pid));
    assert_eq!(found["title"], json!("Ghosthands helper test"));
    assert_eq!(found["minimized"], json!(false));
    assert!(found["exe"]
        .as_str()
        .unwrap()
        .to_lowercase()
        .ends_with(".exe"));
    assert!(found["elevated"].is_boolean());
    assert!(found["width"].as_i64().unwrap() > 0);
    assert!(found["height"].as_i64().unwrap() > 0);

    // tree has the button, edit, password edit and list.
    let started = Instant::now();
    let tree = client.ok(json!({ "do": "tree", "window": first_window, "pid": pid }));
    let tree_time = started.elapsed();
    eprintln!("tree of test window took {tree_time:?}");
    assert!(tree_time < Duration::from_secs(5));
    let nodes = tree["nodes"].as_array().expect("nodes");
    let button_key = find_key(nodes, "button", "Press");
    let edit_key = find_key(nodes, "edit", "");
    let password_node = nodes
        .iter()
        .find(|node| node["password"] == json!(true))
        .expect("password node");
    assert!(
        password_node.get("value").is_none(),
        "password value must not be sent: {password_node}"
    );
    assert!(nodes.iter().any(|node| node["role"] == json!("list")));
    assert!(nodes
        .iter()
        .any(|node| node["role"] == json!("listitem") && node["name"] == json!("First item")));
    assert!(nodes.iter().any(|node| {
        node["role"] == json!("button")
            && node["patterns"]
                .as_array()
                .is_some_and(|p| p.contains(&json!("invoke")))
    }));

    let ticked = nodes
        .iter()
        .find(|node| node["name"] == json!("Extra cheese"))
        .expect("checkbox");
    assert_eq!(ticked["toggled"], json!("on"));

    // No two elements share a key, list rows included, and each can be found again by it.
    let keys: std::collections::HashSet<&str> =
        nodes.iter().map(|n| n["key"].as_str().unwrap()).collect();
    assert_eq!(
        keys.len(),
        nodes.len(),
        "every element has a key of its own"
    );
    assert!(!keys.contains(""));
    let row_key = find_key(nodes, "listitem", "First item");
    let row = client.ok(json!({
        "do": "check", "window": first_window, "pid": pid, "key": row_key
    }));
    assert_eq!(row["name"], json!("First item"));

    let limited = client.ok(json!({ "do": "tree", "window": first_window, "pid": pid, "max": 2 }));
    assert_eq!(limited["nodes"].as_array().unwrap().len(), 2);
    assert_eq!(limited["cut"], json!(true));

    // Password value never appears anywhere in output.
    let secret = "s3cret-Pa55word";
    unsafe {
        let password = windows::Win32::UI::WindowsAndMessaging::GetDlgItem(
            Some(HWND(first.hwnd as *mut _)),
            PASSWORD_ID as i32,
        )
        .unwrap();
        let secret_wide = wide(secret);
        SendMessageW(
            password,
            WM_SETTEXT,
            Some(WPARAM(0)),
            Some(LPARAM(secret_wide.as_ptr() as isize)),
        );
    }
    let tree_text = serde_json::to_string(&tree).unwrap();
    assert!(!tree_text.contains(secret));
    let check_password = client.ok(json!({
        "do": "check", "window": first_window, "pid": pid, "key": password_node["key"]
    }));
    assert_eq!(check_password["password"], json!(true));
    assert!(check_password.get("value").is_none());
    assert!(!serde_json::to_string(&check_password)
        .unwrap()
        .contains(secret));
    let tree_after = client.ok(json!({ "do": "tree", "window": first_window, "pid": pid }));
    assert!(!serde_json::to_string(&tree_after).unwrap().contains(secret));

    // picture gives a JPEG.
    let picture =
        client.ok(json!({ "do": "picture", "window": first_window, "pid": pid, "quality": 70 }));
    let jpeg = picture["jpeg"].as_str().expect("jpeg string");
    assert!(!jpeg.is_empty());
    assert!(jpeg.starts_with("/9j/"), "JPEG magic");
    assert_eq!(picture["width"], found["width"]);
    assert_eq!(picture["height"], found["height"]);

    // cursor shows as a click-through, never-activated, topmost tool window
    // and hides again.
    client.ok(json!({
        "do": "cursor", "window": first_window, "pid": pid, "x": 20, "y": 20, "label": "agent", "color": "#ff8800"
    }));
    let cursor_class = wide("GhosthandsAgentCursor");
    let cursor_window =
        unsafe { FindWindowW(PCWSTR(cursor_class.as_ptr()), None).expect("cursor window") };
    assert_ne!(cursor_window.0 as usize, first.hwnd);
    unsafe {
        assert!(IsWindowVisible(cursor_window).as_bool());
        let style = GetWindowLongPtrW(cursor_window, GWL_EXSTYLE) as u32;
        assert_ne!(style & WS_EX_LAYERED.0, 0);
        assert_ne!(style & WS_EX_TRANSPARENT.0, 0);
        assert_ne!(style & WS_EX_TOPMOST.0, 0);
        assert_ne!(style & WS_EX_TOOLWINDOW.0, 0);
        assert_ne!(style & WS_EX_NOACTIVATE.0, 0);
        assert_ne!(GetForegroundWindow().0 as usize, cursor_window.0 as usize);
        let mut rect = windows::Win32::Foundation::RECT::default();
        GetWindowRect(cursor_window, &mut rect).unwrap();
        let inside = windows::Win32::Foundation::POINT {
            x: rect.left + 8,
            y: rect.top + 8,
        };
        let hit = WindowFromPoint(inside);
        let root = GetAncestor(hit, GA_ROOT);
        assert_ne!(
            root.0 as usize, cursor_window.0 as usize,
            "cursor overlay must be click-through"
        );
    }
    client.ok(json!({ "do": "cursor" }));
    unsafe {
        assert!(!IsWindowVisible(cursor_window).as_bool());
    }
    client.ok(json!({ "do": "release" }));

    match desktop_state() {
        2 => {
            eprintln!("no interactive desktop; skipping interactive input");
        }
        // On a locked desktop Windows keeps the lock screen in front. The
        // helper must refuse input rather than touch the lock screen.
        1 => {
            eprintln!("desktop is locked; checking refusal paths and skipping interactive input");
            let refused = client.call(json!({ "do": "front", "window": first_window, "pid": pid }));
            assert_eq!(refused["ok"], json!(false));
            assert_eq!(refused["code"], json!("not_front"));
            client.fail(
            json!({ "do": "click", "window": first_window, "pid": pid, "x": 20, "y": 20, "button": "left", "count": 1 }),
            "not_front",
        );
            client.fail(
                json!({ "do": "text", "window": first_window, "pid": pid, "text": "nope" }),
                "not_front",
            );
        }
        _ => {
            // front brings the window to the front.
            client.ok(json!({ "do": "front", "window": first_window, "pid": pid }));
            let listed = client.ok(json!({ "do": "list" }));
            let front = listed["windows"]
                .as_array()
                .unwrap()
                .iter()
                .find(|w| w["window"] == json!(first_window))
                .unwrap()["front"]
                .clone();
            assert_eq!(front, json!(true));

            // check reports where the button is and that it is reachable.
            let button_check = client.ok(json!({
                "do": "check", "window": first_window, "pid": pid, "key": button_key
            }));
            assert_eq!(button_check["reachable"], json!(true));
            let button_at = &button_check["at"];
            let bx = button_at["x"].as_i64().expect("at.x");
            let by = button_at["y"].as_i64().expect("at.y");

            // click presses the button.
            let before = CLICKS.load(Ordering::SeqCst);
            client.ok(json!({
            "do": "click", "window": first_window, "pid": pid, "x": bx, "y": by, "button": "left", "count": 1
        }));
            let deadline = Instant::now() + Duration::from_secs(3);
            while CLICKS.load(Ordering::SeqCst) == before && Instant::now() < deadline {
                std::thread::sleep(Duration::from_millis(20));
            }
            assert!(
                CLICKS.load(Ordering::SeqCst) > before,
                "button click arrived"
            );

            // A list row can be reached too.
            let row = client.ok(json!({
                "do": "check", "window": first_window, "pid": pid, "key": row_key
            }));
            assert_eq!(row["reachable"], json!(true), "{row}");

            // The agent's own cursor on the button doesn't count as covering it.
            client.ok(json!({
                "do": "cursor", "window": first_window, "pid": pid, "x": bx, "y": by, "label": "agent: typing", "color": "#ff8800"
            }));
            let under_cursor = client.ok(json!({
                "do": "check", "window": first_window, "pid": pid, "key": button_key
            }));
            assert_eq!(under_cursor["reachable"], json!(true));
            client.ok(json!({ "do": "cursor" }));

            // text arrives in the edit.
            let edit_check = client.ok(json!({
                "do": "check", "window": first_window, "pid": pid, "key": edit_key
            }));
            assert_eq!(edit_check["reachable"], json!(true));
            let ex = edit_check["at"]["x"].as_i64().unwrap();
            let ey = edit_check["at"]["y"].as_i64().unwrap();
            client.ok(json!({
            "do": "click", "window": first_window, "pid": pid, "x": ex, "y": ey, "button": "left", "count": 1
        }));
            client.ok(
                json!({ "do": "text", "window": first_window, "pid": pid, "text": "Hello 42" }),
            );
            let edit = unsafe {
                windows::Win32::UI::WindowsAndMessaging::GetDlgItem(
                    Some(HWND(first.hwnd as *mut _)),
                    EDIT_ID as i32,
                )
                .unwrap()
            };
            let deadline = Instant::now() + Duration::from_secs(3);
            while control_text(edit) != "Hello 42" && Instant::now() < deadline {
                std::thread::sleep(Duration::from_millis(20));
            }
            assert_eq!(control_text(edit), "Hello 42");

            // key works: Tab moves focus, ctrl+a is accepted.
            client.ok(json!({ "do": "key", "window": first_window, "pid": pid, "key": "Tab", "modifiers": [] }));
            client.ok(json!({ "do": "key", "window": first_window, "pid": pid, "key": "a", "modifiers": ["ctrl"] }));

            // front restores a minimized window.
            unsafe {
                let _ = ShowWindow(HWND(first.hwnd as *mut _), SW_MINIMIZE);
            }
            let listed = client.ok(json!({ "do": "list" }));
            let item = listed["windows"]
                .as_array()
                .unwrap()
                .iter()
                .find(|w| w["window"] == json!(first_window))
                .unwrap();
            assert_eq!(item["minimized"], json!(true));
            client.ok(json!({ "do": "front", "window": first_window, "pid": pid }));
            let listed = client.ok(json!({ "do": "list" }));
            let item = listed["windows"]
                .as_array()
                .unwrap()
                .iter()
                .find(|w| w["window"] == json!(first_window))
                .unwrap();
            assert_eq!(item["minimized"], json!(false));
            assert_eq!(item["front"], json!(true));

            // not_front when another own window is in front.
            client.ok(json!({ "do": "front", "window": second_window, "pid": pid }));
            client.fail(
            json!({ "do": "click", "window": first_window, "pid": pid, "x": bx, "y": by, "button": "left", "count": 1 }),
            "not_front",
        );
            client.fail(
                json!({ "do": "text", "window": first_window, "pid": pid, "text": "nope" }),
                "not_front",
            );
            assert_eq!(control_text(edit), "Hello 42");

            // covered when another own window lies on top although the target is front.
            let frame_point = {
                let mut rect = windows::Win32::Foundation::RECT::default();
                unsafe {
                    let _ = windows::Win32::UI::WindowsAndMessaging::GetWindowRect(
                        HWND(first.hwnd as *mut _),
                        &mut rect,
                    );
                }
                windows::Win32::Foundation::POINT {
                    x: rect.left,
                    y: rect.top,
                }
            };
            unsafe {
                SetWindowPos(
                    HWND(second.hwnd as *mut _),
                    Some(HWND_TOPMOST),
                    frame_point.x - 20,
                    frame_point.y - 40,
                    300,
                    200,
                    windows::Win32::UI::WindowsAndMessaging::SWP_NOACTIVATE,
                )
                .unwrap();
                let _ = ShowWindow(HWND(second.hwnd as *mut _), SW_SHOW);
            }
            client.ok(json!({ "do": "front", "window": first_window, "pid": pid }));
            client.fail(
            json!({ "do": "click", "window": first_window, "pid": pid, "x": bx, "y": by, "button": "left", "count": 1 }),
            "covered",
        );
            unsafe {
                let _ = SetWindowPos(
                    HWND(second.hwnd as *mut _),
                    Some(HWND_NOTOPMOST),
                    700,
                    400,
                    300,
                    200,
                    windows::Win32::UI::WindowsAndMessaging::SWP_NOACTIVATE,
                );
                let _ = ShowWindow(HWND(second.hwnd as *mut _), SW_HIDE);
            }
        }
    }

    // gone after closing the target.
    first.close();
    let response = client.call(json!({ "do": "tree", "window": first_window, "pid": pid }));
    assert_eq!(response["ok"], json!(false));
    assert_eq!(response["code"], json!("gone"));
    let response = client.call(json!({ "do": "front", "window": first_window, "pid": pid }));
    assert_eq!(response["code"], json!("gone"));
    let listed = client.ok(json!({ "do": "list" }));
    assert!(!listed["windows"]
        .as_array()
        .unwrap()
        .iter()
        .any(|w| w["window"] == json!(first_window)));

    second.close();
    client.stop();
}
