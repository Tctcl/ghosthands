//! Ghosthands desktop helper: sees and uses one Windows window.
//!
//! Reads JSON lines on stdin and writes JSON lines on stdout. Permissions,
//! risky buttons and logging live in the Ghosthands app.

mod capture;
mod cursor;
mod hooks;
mod input;
mod protocol;
mod uia;
mod win;

use std::io::{self, BufRead};

use serde_json::{json, Value};
use windows::Win32::UI::HiDpi::{
    SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
};
use windows::Win32::UI::WindowsAndMessaging::{PeekMessageW, MSG, PM_NOREMOVE};

use protocol::{Failure, Outcome};

fn parse_point(value: &Value, name: &str) -> Outcome<(i64, i64)> {
    let (x_value, y_value) = match value {
        Value::Array(items) if items.len() == 2 => (&items[0], &items[1]),
        _ => (
            value.get("x").ok_or_else(|| {
                Failure::failed(format!("{name}.y and {name}.x must be numbers."))
            })?,
            value.get("y").ok_or_else(|| {
                Failure::failed(format!("{name}.y and {name}.x must be numbers."))
            })?,
        ),
    };
    let x = x_value
        .as_f64()
        .map(|n| n.round() as i64)
        .ok_or_else(|| Failure::failed(format!("{name}.y and {name}.x must be numbers.")))?;
    let y = y_value
        .as_f64()
        .map(|n| n.round() as i64)
        .ok_or_else(|| Failure::failed(format!("{name}.y and {name}.x must be numbers.")))?;
    Ok((x, y))
}

fn main() {
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        // Force a message queue on this thread so AttachThreadInput works
        // when bringing a window to the front.
        let mut message = MSG::default();
        let _ = PeekMessageW(&mut message, None, 0, 0, PM_NOREMOVE);
    }
    hooks::start();
    let uia_tx = uia::start();
    let cursor_tx = cursor::start();

    let stdin = io::stdin();
    let lines = stdin.lock().lines();
    for line in lines {
        let line = match line {
            Ok(value) => value,
            Err(_) => break,
        };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let request: Value = match serde_json::from_str(trimmed) {
            Ok(value) => value,
            Err(_) => {
                protocol::error(&Value::Null, "failed", "The request is not valid JSON.");
                continue;
            }
        };
        let id = request.get("id").cloned().unwrap_or(Value::Null);
        let action = match request.get("do").and_then(Value::as_str) {
            Some(value) => value.to_string(),
            None => {
                protocol::error(&id, "failed", "The request needs do.");
                continue;
            }
        };
        let result = dispatch(&action, &id, &request, &uia_tx, &cursor_tx);
        match result {
            Ok(Some(value)) => protocol::ok(&id, value),
            Ok(None) => {}
            Err(error) => protocol::error(&id, error.code, &error.message),
        }
    }
    input::release_held();
}

fn dispatch(
    action: &str,
    id: &Value,
    request: &Value,
    uia_tx: &std::sync::mpsc::Sender<uia::Job>,
    cursor_tx: &std::sync::mpsc::Sender<cursor::CursorRequest>,
) -> Outcome<Option<Value>> {
    match action {
        "list" => Ok(Some(win::list_windows())),
        "front" => {
            let target = win::target(request)?;
            win::bring_to_front(&target)?;
            Ok(Some(json!({})))
        }
        "tree" => {
            let target = win::target(request)?;
            let max = protocol::opt_number(request, "max")?.unwrap_or(2000);
            if max < 1 {
                return Err(Failure::failed("max must be at least 1."));
            }
            let _ = uia_tx.send(uia::Job::Tree {
                id: id.clone(),
                window: target.window,
                pid: target.pid,
                max: max as usize,
            });
            Ok(None)
        }
        "check" => {
            let target = win::target(request)?;
            let key = protocol::string(request, "key")?;
            let _ = uia_tx.send(uia::Job::Check {
                id: id.clone(),
                window: target.window,
                pid: target.pid,
                key,
            });
            Ok(None)
        }
        "click" => {
            let target = win::target(request)?;
            let x = protocol::number(request, "x")?;
            let y = protocol::number(request, "y")?;
            let button = match request.get("button").and_then(Value::as_str) {
                None | Some("left") => "left",
                Some("right") => "right",
                Some(_) => return Err(Failure::failed("button must be left or right.")),
            };
            let count = protocol::opt_number(request, "count")?.unwrap_or(1);
            if count != 1 && count != 2 {
                return Err(Failure::failed("count must be 1 or 2."));
            }
            input::click(&target, x, y, button, count as u32)?;
            Ok(Some(json!({})))
        }
        "scroll" => {
            let target = win::target(request)?;
            let x = protocol::number(request, "x")?;
            let y = protocol::number(request, "y")?;
            let dx = protocol::opt_number(request, "dx")?.unwrap_or(0);
            let dy = protocol::opt_number(request, "dy")?.unwrap_or(0);
            input::scroll(&target, x, y, dx, dy)?;
            Ok(Some(json!({})))
        }
        "drag" => {
            let target = win::target(request)?;
            let from = request
                .get("from")
                .ok_or_else(|| Failure::failed("The request needs from."))?;
            let to = request
                .get("to")
                .ok_or_else(|| Failure::failed("The request needs to."))?;
            let from = parse_point(from, "from")?;
            let to = parse_point(to, "to")?;
            input::drag(&target, from, to)?;
            Ok(Some(json!({})))
        }
        "text" => {
            let target = win::target(request)?;
            let text = protocol::string(request, "text")?;
            input::text(&target, &text)?;
            Ok(Some(json!({})))
        }
        "key" => {
            let target = win::target(request)?;
            let key = protocol::string(request, "key")?;
            let modifiers = protocol::string_array(request, "modifiers")?;
            input::key(&target, &key, &modifiers)?;
            Ok(Some(json!({})))
        }
        "release" => {
            input::release_held();
            Ok(Some(json!({})))
        }
        "picture" => {
            let target = win::target(request)?;
            let quality = protocol::opt_number(request, "quality")?.unwrap_or(80);
            Ok(Some(capture::picture(&target, quality)?))
        }
        "cursor" => {
            if request.get("window").is_some() || request.get("pid").is_some() {
                let _ = win::target(request)?;
            }
            let x = protocol::opt_number(request, "x")?;
            let y = protocol::opt_number(request, "y")?;
            if x.is_some() != y.is_some() {
                return Err(Failure::failed("cursor needs both x and y."));
            }
            if let (Some(x), Some(y)) = (x, y) {
                let target = win::target(request)?;
                let frame = target.frame();
                let label = protocol::opt_string(request, "label")?.unwrap_or_default();
                let color = protocol::opt_string(request, "color")?
                    .unwrap_or_else(|| "#7cf2c4".to_string());
                let face = protocol::opt_string(request, "face")?;
                let hat = protocol::opt_string(request, "hat")?;
                let (reply, done) = std::sync::mpsc::channel();
                let _ = cursor_tx.send(cursor::CursorRequest {
                    show: true,
                    screen_x: frame.left + x as i32,
                    screen_y: frame.top + y as i32,
                    label,
                    color,
                    face,
                    hat,
                    reply: Some(reply),
                });
                let _ = done.recv_timeout(std::time::Duration::from_secs(2));
            } else {
                let (reply, done) = std::sync::mpsc::channel();
                let _ = cursor_tx.send(cursor::CursorRequest {
                    show: false,
                    screen_x: 0,
                    screen_y: 0,
                    label: String::new(),
                    color: String::new(),
                    face: None,
                    hat: None,
                    reply: Some(reply),
                });
                let _ = done.recv_timeout(std::time::Duration::from_secs(2));
            }
            Ok(Some(json!({})))
        }
        other => Err(Failure::failed(format!("Unknown request {other}."))),
    }
}
