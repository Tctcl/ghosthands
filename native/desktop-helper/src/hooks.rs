//! Low-level mouse and keyboard hooks that report real person input.
//!
//! Only the fact that the person used the mouse or keyboard is reported, at
//! most once per 200 ms. Which key was pressed is never inspected or sent.

use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetMessageW, SetWindowsHookExW, KBDLLHOOKSTRUCT, LLKHF_INJECTED,
    LLMHF_INJECTED, MSG, MSLLHOOKSTRUCT, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_MOUSEMOVE,
};

use crate::protocol::user_event;

struct HookState {
    last_event: Option<Instant>,
    last_move: Option<POINT>,
}

fn state() -> &'static Mutex<HookState> {
    static STATE: OnceLock<Mutex<HookState>> = OnceLock::new();
    STATE.get_or_init(|| {
        Mutex::new(HookState {
            last_event: None,
            last_move: None,
        })
    })
}

fn emit_throttled() {
    let now = Instant::now();
    if let Ok(mut state) = state().lock() {
        let allowed = match state.last_event {
            None => true,
            Some(last) => now.duration_since(last) >= Duration::from_millis(200),
        };
        if allowed {
            state.last_event = Some(now);
            drop(state);
            user_event();
        }
    }
}

fn count_move(point: POINT) {
    let mut far_enough = false;
    if let Ok(mut state) = state().lock() {
        match state.last_move {
            None => state.last_move = Some(point),
            Some(last) => {
                let dx = i64::from(point.x) - i64::from(last.x);
                let dy = i64::from(point.y) - i64::from(last.y);
                if dx * dx + dy * dy >= 64 {
                    state.last_move = Some(point);
                    far_enough = true;
                }
            }
        }
    }
    if far_enough {
        emit_throttled();
    }
}

unsafe extern "system" fn keyboard_hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0 {
        let info = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
        if info.flags.0 & LLKHF_INJECTED.0 == 0 {
            emit_throttled();
        }
    }
    CallNextHookEx(None, code, wparam, lparam)
}

unsafe extern "system" fn mouse_hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0 {
        let info = &*(lparam.0 as *const MSLLHOOKSTRUCT);
        if info.flags & LLMHF_INJECTED == 0 {
            if wparam.0 as u32 == WM_MOUSEMOVE {
                count_move(info.pt);
            } else {
                emit_throttled();
            }
        }
    }
    CallNextHookEx(None, code, wparam, lparam)
}

/// Starts the dedicated hook thread with its own message loop.
pub fn start() {
    std::thread::Builder::new()
        .name("hooks".to_string())
        .spawn(|| unsafe {
            let keyboard = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_hook), None, 0);
            let mouse = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_hook), None, 0);
            if keyboard.is_err() || mouse.is_err() {
                // Without them the person couldn't take over, so nothing may be used at all.
                eprintln!("desktop helper could not install input hooks");
                std::process::exit(1);
            }
            let mut message = MSG::default();
            loop {
                let result = GetMessageW(&mut message, None, 0, 0);
                if result.0 <= 0 {
                    break;
                }
            }
            let _ = (keyboard, mouse);
        })
        .expect("hook thread");
}
