//! Synthetic input through SendInput, with foreground and coverage checks.

use std::collections::HashSet;
use std::mem::size_of;
use std::sync::{Mutex, OnceLock};

use windows::Win32::Foundation::POINT;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    MapVirtualKeyW, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT,
    KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, MAPVK_VK_TO_VSC,
    MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_HWHEEL, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP,
    MOUSEEVENTF_MOVE, MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_VIRTUALDESK,
    MOUSEEVENTF_WHEEL, MOUSEINPUT, MOUSE_EVENT_FLAGS, VIRTUAL_KEY, VK_0, VK_A, VK_BACK, VK_CONTROL,
    VK_DELETE, VK_DOWN, VK_END, VK_ESCAPE, VK_F1, VK_HOME, VK_LEFT, VK_MENU, VK_NEXT, VK_PRIOR,
    VK_RETURN, VK_RIGHT, VK_SHIFT, VK_SPACE, VK_TAB, VK_UP,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetCursorPos, GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN,
    SM_YVIRTUALSCREEN,
};

use crate::protocol::{Failure, Outcome};
use crate::win::Target;

#[derive(Default)]
struct Held {
    keys: HashSet<u16>,
    left: bool,
    right: bool,
}

fn held() -> &'static Mutex<Held> {
    static HELD: OnceLock<Mutex<Held>> = OnceLock::new();
    HELD.get_or_init(|| Mutex::new(Held::default()))
}

fn mouse_input(dx: i32, dy: i32, data: u32, flags: MOUSE_EVENT_FLAGS) -> INPUT {
    INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx,
                dy,
                mouseData: data,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

fn key_input(vk: u16, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VIRTUAL_KEY(vk),
                wScan: scan,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

fn absolute_move_flags() -> MOUSE_EVENT_FLAGS {
    MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK
}

/// Normalized absolute coordinates across the virtual desktop.
fn normalized(point: POINT) -> (i32, i32) {
    unsafe {
        let left = GetSystemMetrics(SM_XVIRTUALSCREEN) as i64;
        let top = GetSystemMetrics(SM_YVIRTUALSCREEN) as i64;
        let width = (GetSystemMetrics(SM_CXVIRTUALSCREEN) as i64).max(2);
        let height = (GetSystemMetrics(SM_CYVIRTUALSCREEN) as i64).max(2);
        let nx = ((point.x as i64 - left) * 65535 / (width - 1)).clamp(0, 65535) as i32;
        let ny = ((point.y as i64 - top) * 65535 / (height - 1)).clamp(0, 65535) as i32;
        (nx, ny)
    }
}

fn move_input(point: POINT) -> INPUT {
    let (nx, ny) = normalized(point);
    mouse_input(nx, ny, 0, absolute_move_flags())
}

fn send(inputs: &[INPUT]) -> Outcome<()> {
    if inputs.is_empty() {
        return Ok(());
    }
    let sent = unsafe { SendInput(inputs, size_of::<INPUT>() as i32) };
    if sent as usize == inputs.len() {
        Ok(())
    } else {
        Err(Failure::new("blocked", "Windows did not accept the input."))
    }
}

fn current_cursor() -> POINT {
    let mut point = POINT::default();
    unsafe {
        let _ = GetCursorPos(&mut point);
    }
    point
}

fn restore_cursor(point: POINT) {
    let _ = send(&[move_input(point)]);
}

/// Checks the window is in front and (for mouse input) owns the point.
pub fn require_foreground(target: &Target) -> Outcome<()> {
    if target.is_foreground() {
        Ok(())
    } else {
        Err(Failure::new(
            "not_front",
            "The window is not in the foreground.",
        ))
    }
}

fn require_point(target: &Target, point: POINT) -> Outcome<()> {
    require_foreground(target)?;
    if target.owns_screen_point(point) {
        Ok(())
    } else {
        Err(Failure::new("covered", "Another window covers that place."))
    }
}

fn remember_failed_buttons(button: &str) {
    if let Ok(mut state) = held().lock() {
        match button {
            "right" => state.right = true,
            _ => state.left = true,
        }
    }
}

pub fn click(target: &Target, x: i64, y: i64, button: &str, count: u32) -> Outcome<()> {
    let point = target.to_screen(x, y);
    require_point(target, point)?;
    let (down, up) = if button == "right" {
        (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP)
    } else {
        (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP)
    };
    let mut inputs = vec![move_input(point)];
    for _ in 0..count.clamp(1, 2) {
        inputs.push(mouse_input(0, 0, 0, down));
        inputs.push(mouse_input(0, 0, 0, up));
    }
    let saved = current_cursor();
    let result = send(&inputs);
    restore_cursor(saved);
    if result.is_err() {
        remember_failed_buttons(button);
    }
    result
}

pub fn scroll(target: &Target, x: i64, y: i64, dx: i64, dy: i64) -> Outcome<()> {
    let point = target.to_screen(x, y);
    require_point(target, point)?;
    let mut inputs = vec![move_input(point)];
    if dy != 0 {
        inputs.push(mouse_input(
            0,
            0,
            (dy.clamp(-100, 100) * 120) as i32 as u32,
            MOUSEEVENTF_WHEEL,
        ));
    }
    if dx != 0 {
        inputs.push(mouse_input(
            0,
            0,
            (dx.clamp(-100, 100) * 120) as i32 as u32,
            MOUSEEVENTF_HWHEEL,
        ));
    }
    let saved = current_cursor();
    let result = send(&inputs);
    restore_cursor(saved);
    result
}

pub fn drag(target: &Target, from: (i64, i64), to: (i64, i64)) -> Outcome<()> {
    let start = target.to_screen(from.0, from.1);
    let end = target.to_screen(to.0, to.1);
    require_point(target, start)?;
    require_point(target, end)?;
    let saved = current_cursor();
    let mut inputs = vec![
        move_input(start),
        mouse_input(0, 0, 0, MOUSEEVENTF_LEFTDOWN),
    ];
    let steps = 6;
    for step in 1..=steps {
        let x = start.x + (end.x - start.x) * step / steps;
        let y = start.y + (end.y - start.y) * step / steps;
        inputs.push(move_input(POINT { x, y }));
    }
    inputs.push(mouse_input(0, 0, 0, MOUSEEVENTF_LEFTUP));
    let result = send(&inputs);
    if result.is_err() {
        remember_failed_buttons("left");
    }
    restore_cursor(saved);
    result
}

pub fn text(target: &Target, text: &str) -> Outcome<()> {
    require_foreground(target)?;
    let mut inputs = Vec::new();
    for unit in text.encode_utf16() {
        inputs.push(key_input(0, unit, KEYEVENTF_UNICODE));
        inputs.push(key_input(0, unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
    }
    send(&inputs)
}

fn parse_key(name: &str) -> Outcome<(u16, bool)> {
    let lower = name.to_ascii_lowercase();
    let simple: Option<(u16, bool)> = match lower.as_str() {
        "enter" | "return" => Some((VK_RETURN.0, false)),
        "tab" => Some((VK_TAB.0, false)),
        "escape" | "esc" => Some((VK_ESCAPE.0, false)),
        "backspace" => Some((VK_BACK.0, false)),
        "delete" | "del" => Some((VK_DELETE.0, true)),
        "up" | "arrowup" => Some((VK_UP.0, true)),
        "down" | "arrowdown" => Some((VK_DOWN.0, true)),
        "left" | "arrowleft" => Some((VK_LEFT.0, true)),
        "right" | "arrowright" => Some((VK_RIGHT.0, true)),
        "home" => Some((VK_HOME.0, true)),
        "end" => Some((VK_END.0, true)),
        "pageup" | "pgup" => Some((VK_PRIOR.0, true)),
        "pagedown" | "pgdn" => Some((VK_NEXT.0, true)),
        "space" => Some((VK_SPACE.0, false)),
        _ => None,
    };
    if let Some(found) = simple {
        return Ok(found);
    }
    if let Some(rest) = lower.strip_prefix('f') {
        if let Ok(number) = rest.parse::<u16>() {
            if (1..=12).contains(&number) {
                return Ok((VK_F1.0 + number - 1, false));
            }
        }
    }
    let bytes = lower.as_bytes();
    if bytes.len() == 1 {
        let byte = bytes[0];
        if byte.is_ascii_lowercase() {
            return Ok((VK_A.0 + u16::from(byte - b'a'), false));
        }
        if byte.is_ascii_digit() {
            return Ok((VK_0.0 + u16::from(byte - b'0'), false));
        }
    }
    Err(Failure::failed(format!("Unsupported key {name}.")))
}

fn parse_modifiers(list: &[String]) -> Outcome<Vec<u16>> {
    let mut keys = Vec::new();
    for item in list {
        match item.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => keys.push(VK_CONTROL.0),
            "alt" => keys.push(VK_MENU.0),
            "shift" => keys.push(VK_SHIFT.0),
            other => return Err(Failure::failed(format!("Unsupported modifier {other}."))),
        }
    }
    Ok(keys)
}

fn scan_code(vk: u16) -> u16 {
    unsafe { MapVirtualKeyW(u32::from(vk), MAPVK_VK_TO_VSC) as u16 }
}

pub fn key(target: &Target, key_name: &str, modifiers: &[String]) -> Outcome<()> {
    let (vk, extended) = parse_key(key_name)?;
    let modifiers = parse_modifiers(modifiers)?;
    require_foreground(target)?;
    let mut flags = KEYBD_EVENT_FLAGS(0);
    if extended {
        flags |= KEYEVENTF_EXTENDEDKEY;
    }
    let mut inputs = Vec::new();
    for modifier in &modifiers {
        inputs.push(key_input(
            *modifier,
            scan_code(*modifier),
            KEYBD_EVENT_FLAGS(0),
        ));
    }
    inputs.push(key_input(vk, scan_code(vk), flags));
    inputs.push(key_input(vk, scan_code(vk), flags | KEYEVENTF_KEYUP));
    for modifier in modifiers.iter().rev() {
        inputs.push(key_input(*modifier, scan_code(*modifier), KEYEVENTF_KEYUP));
    }
    let result = send(&inputs);
    if result.is_err() {
        if let Ok(mut state) = held().lock() {
            state.keys.insert(vk);
            for modifier in modifiers {
                state.keys.insert(modifier);
            }
        }
    }
    result
}

/// Lifts every key and mouse button this program may still hold down.
pub fn release_held() {
    let mut keys = Vec::new();
    let mut left = false;
    let mut right = false;
    if let Ok(mut state) = held().lock() {
        keys.extend(state.keys.drain());
        left = state.left;
        right = state.right;
        state.left = false;
        state.right = false;
    }
    let mut inputs = Vec::new();
    for vk in keys {
        let extended = matches!(vk, x if x == VK_DELETE.0 || x == VK_HOME.0 || x == VK_END.0 || x == VK_PRIOR.0 || x == VK_NEXT.0 || x == VK_UP.0 || x == VK_DOWN.0 || x == VK_LEFT.0 || x == VK_RIGHT.0);
        let mut flags = KEYEVENTF_KEYUP;
        if extended {
            flags |= KEYEVENTF_EXTENDEDKEY;
        }
        inputs.push(key_input(vk, scan_code(vk), flags));
    }
    if left {
        inputs.push(mouse_input(0, 0, 0, MOUSEEVENTF_LEFTUP));
    }
    if right {
        inputs.push(mouse_input(0, 0, 0, MOUSEEVENTF_RIGHTUP));
    }
    let _ = send(&inputs);
}
