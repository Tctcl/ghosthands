//! Window inspection and validation helpers.

use std::ffi::c_void;
use std::mem::size_of;

use serde_json::{json, Value};
use windows::core::{BOOL, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Dwm::{
    DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS,
};
use windows::Win32::Security::{
    GetSidSubAuthority, GetSidSubAuthorityCount, GetTokenInformation, TokenIntegrityLevel,
    TOKEN_MANDATORY_LABEL, TOKEN_QUERY,
};
use windows::Win32::System::Threading::{
    AttachThreadInput, GetCurrentProcess, GetCurrentThreadId, OpenProcess, OpenProcessToken,
    QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::WindowsAndMessaging::{
    BringWindowToTop, EnumWindows, GetAncestor, GetForegroundWindow, GetWindowLongPtrW,
    GetWindowRect, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsIconic,
    IsWindow, IsWindowVisible, SetForegroundWindow, SetWindowPos, ShowWindow, SwitchToThisWindow,
    WindowFromPoint, GA_ROOT, GWL_EXSTYLE, HWND_NOTOPMOST, HWND_TOPMOST, SWP_NOMOVE, SWP_NOSIZE,
    SWP_SHOWWINDOW, SW_RESTORE, SW_SHOW, WS_EX_TOOLWINDOW,
};

use crate::protocol::{Failure, Outcome};

/// HWND as a plain integer so it can cross threads and live in JSON.
pub type Hwnd = usize;

pub fn hwnd(value: Hwnd) -> HWND {
    HWND(value as *mut c_void)
}

pub fn hwnd_value(window: HWND) -> Hwnd {
    window.0 as usize
}

pub fn exe_of(hwnd: HWND) -> String {
    unsafe {
        let process = match OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, {
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            pid
        }) {
            Ok(handle) => handle,
            Err(_) => return String::new(),
        };
        let mut buffer = [0u16; 32768];
        let mut len = buffer.len() as u32;
        let result = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(buffer.as_mut_ptr()),
            &mut len,
        );
        let _ = CloseHandle(process);
        if result.is_ok() {
            String::from_utf16_lossy(&buffer[..len as usize])
        } else {
            String::new()
        }
    }
}

fn integrity_rid(process: HANDLE) -> Option<u32> {
    unsafe {
        let mut token = HANDLE::default();
        if OpenProcessToken(process, TOKEN_QUERY, &mut token).is_err() {
            return None;
        }
        let mut needed = 0u32;
        let mut buffer = vec![0u64; 32];
        let ok = GetTokenInformation(
            token,
            TokenIntegrityLevel,
            Some(buffer.as_mut_ptr() as *mut c_void),
            (buffer.len() * 8) as u32,
            &mut needed,
        );
        let rid = if ok.is_ok() {
            let label = *(buffer.as_ptr() as *const TOKEN_MANDATORY_LABEL);
            let sid = label.Label.Sid;
            if sid.0.is_null() {
                None
            } else {
                let count_ptr = GetSidSubAuthorityCount(sid);
                if count_ptr.is_null() || *count_ptr == 0 {
                    None
                } else {
                    let count = *count_ptr as u32;
                    let sub = GetSidSubAuthority(sid, count - 1);
                    if sub.is_null() {
                        None
                    } else {
                        Some(*sub)
                    }
                }
            }
        } else {
            None
        };
        let _ = CloseHandle(token);
        rid
    }
}

pub fn is_elevated(pid: u32) -> bool {
    unsafe {
        let process = match OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
            Ok(handle) => handle,
            Err(_) => return true,
        };
        let target = integrity_rid(process);
        let _ = CloseHandle(process);
        let me = integrity_rid(GetCurrentProcess());
        match (target, me) {
            (Some(target), Some(me)) => target > me,
            _ => true,
        }
    }
}

/// Visible top-level app window check used by `list`.
unsafe fn is_app_window(window: HWND) -> bool {
    if !IsWindowVisible(window).as_bool() {
        return false;
    }
    let style = GetWindowLongPtrW(window, GWL_EXSTYLE) as u32;
    if style & WS_EX_TOOLWINDOW.0 != 0 {
        return false;
    }
    let mut cloaked = 0u32;
    let cloaked_ok = DwmGetWindowAttribute(
        window,
        DWMWA_CLOAKED,
        &mut cloaked as *mut u32 as *mut c_void,
        size_of::<u32>() as u32,
    )
    .is_ok();
    if cloaked_ok && cloaked != 0 {
        return false;
    }
    let title = window_title(window);
    if title.is_empty() {
        return false;
    }
    let frame = extended_frame(window);
    frame.right > frame.left && frame.bottom > frame.top
}

pub fn window_title(window: HWND) -> String {
    unsafe {
        let len = GetWindowTextLengthW(window);
        if len <= 0 {
            return String::new();
        }
        let mut buffer = vec![0u16; len as usize + 1];
        let copied = GetWindowTextW(window, &mut buffer);
        String::from_utf16_lossy(&buffer[..copied.max(0) as usize])
    }
}

pub fn extended_frame(window: HWND) -> RECT {
    unsafe {
        let mut rect = RECT::default();
        let ok = DwmGetWindowAttribute(
            window,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut rect as *mut RECT as *mut c_void,
            size_of::<RECT>() as u32,
        )
        .is_ok();
        if ok && rect.right > rect.left && rect.bottom > rect.top {
            return rect;
        }
        let mut fallback = RECT::default();
        if GetWindowRect(window, &mut fallback).is_ok() {
            fallback
        } else {
            rect
        }
    }
}

pub fn process_id(window: HWND) -> u32 {
    unsafe {
        let mut pid = 0u32;
        GetWindowThreadProcessId(window, Some(&mut pid));
        pid
    }
}

/// A validated target window: the HWND belongs to this pid right now.
pub struct Target {
    pub window: Hwnd,
    pub pid: u32,
}

impl Target {
    pub fn hwnd(&self) -> HWND {
        hwnd(self.window)
    }

    pub fn frame(&self) -> RECT {
        extended_frame(self.hwnd())
    }

    /// Converts window-relative coordinates to screen coordinates.
    pub fn to_screen(&self, x: i64, y: i64) -> POINT {
        let frame = self.frame();
        POINT {
            x: frame.left + x as i32,
            y: frame.top + y as i32,
        }
    }

    pub fn is_foreground(&self) -> bool {
        unsafe { hwnd_value(GetForegroundWindow()) == self.window }
    }

    /// True when the top-level window at a screen point is this window.
    pub fn owns_screen_point(&self, point: POINT) -> bool {
        unsafe {
            let hit = WindowFromPoint(point);
            if hit.0.is_null() {
                return false;
            }
            let root = GetAncestor(hit, GA_ROOT);
            let root_value = if root.0.is_null() {
                hwnd_value(hit)
            } else {
                hwnd_value(root)
            };
            root_value == self.window
        }
    }
}

/// Parses `window` and `pid` and checks the HWND still belongs to that pid.
pub fn target(req: &Value) -> Outcome<Target> {
    let window_value = req
        .get("window")
        .ok_or_else(|| Failure::failed("The request needs window."))?;
    let window = match window_value {
        Value::String(text) => text
            .trim()
            .parse::<usize>()
            .map_err(|_| Failure::failed("window must be a decimal HWND string."))?,
        Value::Number(number) => number
            .as_u64()
            .map(|n| n as usize)
            .ok_or_else(|| Failure::failed("window must be a decimal HWND string."))?,
        _ => return Err(Failure::failed("window must be a decimal HWND string.")),
    };
    let pid_value = req
        .get("pid")
        .ok_or_else(|| Failure::failed("The request needs pid."))?;
    let pid = match pid_value {
        Value::Number(number) => number
            .as_u64()
            .and_then(|n| u32::try_from(n).ok())
            .ok_or_else(|| Failure::failed("pid must be a positive number."))?,
        _ => return Err(Failure::failed("pid must be a positive number.")),
    };
    if window == 0 {
        return Err(Failure::gone());
    }
    let handle = hwnd(window);
    unsafe {
        if !IsWindow(Some(handle)).as_bool() {
            return Err(Failure::gone());
        }
    }
    if process_id(handle) != pid {
        return Err(Failure::gone());
    }
    Ok(Target { window, pid })
}

pub fn list_windows() -> Value {
    let mut windows: Vec<Hwnd> = Vec::new();
    unsafe extern "system" fn collect(window: HWND, lparam: LPARAM) -> BOOL {
        let list = &mut *(lparam.0 as *mut Vec<Hwnd>);
        if is_app_window(window) {
            list.push(hwnd_value(window));
        }
        BOOL(1)
    }
    unsafe {
        let _ = EnumWindows(
            Some(collect),
            LPARAM(&mut windows as *mut Vec<Hwnd> as isize),
        );
    }
    let foreground = unsafe { hwnd_value(GetForegroundWindow()) };
    let mut items = Vec::with_capacity(windows.len());
    for value in windows {
        let window = hwnd(value);
        let pid = process_id(window);
        let frame = extended_frame(window);
        items.push(json!({
            "window": value.to_string(),
            "pid": pid,
            "exe": exe_of(window),
            "title": window_title(window),
            "elevated": is_elevated(pid),
            "minimized": unsafe { IsIconic(window).as_bool() },
            "front": value == foreground,
            "width": frame.right - frame.left,
            "height": frame.bottom - frame.top,
        }));
    }
    json!({ "windows": items })
}

/// Restores and brings the target window to the front. `not_front` when
/// Windows keeps another window in front.
/// Restores and brings the target window to the front. `not_front` when
/// Windows keeps another window in front.
pub fn bring_to_front(target: &Target) -> Outcome<()> {
    unsafe {
        let window = target.hwnd();
        if IsIconic(window).as_bool() {
            let _ = ShowWindow(window, SW_RESTORE);
            let deadline = std::time::Instant::now() + std::time::Duration::from_millis(800);
            while IsIconic(window).as_bool() && std::time::Instant::now() < deadline {
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
        }
        if !IsWindowVisible(window).as_bool() {
            let _ = ShowWindow(window, SW_SHOW);
        }
        if hwnd_value(GetForegroundWindow()) == target.window {
            return Ok(());
        }
        let _ = SetForegroundWindow(window);
        if hwnd_value(GetForegroundWindow()) != target.window {
            let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW;
            let _ = SetWindowPos(window, Some(HWND_TOPMOST), 0, 0, 0, 0, flags);
            let _ = SetWindowPos(window, Some(HWND_NOTOPMOST), 0, 0, 0, 0, flags);
            let _ = SetForegroundWindow(window);
        }
        if hwnd_value(GetForegroundWindow()) != target.window {
            SwitchToThisWindow(window, true);
        }
        if hwnd_value(GetForegroundWindow()) != target.window {
            let foreground = GetForegroundWindow();
            let foreground_thread = if foreground.0.is_null() {
                0
            } else {
                GetWindowThreadProcessId(foreground, None)
            };
            let current_thread = GetCurrentThreadId();
            let attached = foreground_thread != 0
                && foreground_thread != current_thread
                && AttachThreadInput(current_thread, foreground_thread, true).as_bool();
            let _ = BringWindowToTop(window);
            let _ = SetForegroundWindow(window);
            if attached {
                let _ = AttachThreadInput(current_thread, foreground_thread, false);
            }
        }
        if hwnd_value(GetForegroundWindow()) == target.window {
            Ok(())
        } else {
            // Behind the lock screen no window can be used, whatever is tried.
            let front = exe_of(GetForegroundWindow()).to_ascii_lowercase();
            let locked = front.ends_with("\\lockapp.exe") || front.ends_with("\\logonui.exe");
            Err(Failure::new(
                "not_front",
                if locked {
                    "This computer is locked, so its programs can't be used until the user unlocks it."
                } else {
                    "Windows did not let this window come to the front."
                },
            ))
        }
    }
}

pub fn root_at(point: POINT) -> Hwnd {
    unsafe {
        let hit = WindowFromPoint(point);
        if hit.0.is_null() {
            return 0;
        }
        let root = GetAncestor(hit, GA_ROOT);
        if root.0.is_null() {
            hwnd_value(hit)
        } else {
            hwnd_value(root)
        }
    }
}
