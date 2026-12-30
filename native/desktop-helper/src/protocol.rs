//! JSON-lines protocol on stdin/stdout.
//!
//! Responses and events are one JSON object per line. Nothing else is ever
//! written to stdout; diagnostics go to stderr.

use std::io::{self, Stdout, Write};
use std::sync::{Mutex, OnceLock};

use serde_json::{json, Value};

static OUT: OnceLock<Mutex<Stdout>> = OnceLock::new();

fn out() -> &'static Mutex<Stdout> {
    OUT.get_or_init(|| Mutex::new(io::stdout()))
}

/// Writes one JSON line to stdout.
pub fn write_line(value: &Value) {
    if let Ok(mut guard) = out().lock() {
        if let Ok(text) = serde_json::to_string(value) {
            let _ = guard.write_all(text.as_bytes());
            let _ = guard.write_all(b"\n");
            let _ = guard.flush();
        }
    }
}

/// Writes one event line if stdout is free; used from hook callbacks so a
/// busy stdout never stalls the hook.
pub fn try_write_event(value: &Value) {
    if let Ok(mut guard) = out().try_lock() {
        if let Ok(text) = serde_json::to_string(value) {
            let _ = guard.write_all(text.as_bytes());
            let _ = guard.write_all(b"\n");
            let _ = guard.flush();
        }
    }
}

pub fn ok(id: &Value, result: Value) {
    write_line(&json!({ "id": id, "ok": true, "result": result }));
}

pub fn error(id: &Value, code: &str, message: &str) {
    write_line(&json!({ "id": id, "ok": false, "code": code, "message": message }));
}

pub fn user_event() {
    try_write_event(&json!({ "event": "user" }));
}

/// A protocol error with a stable code.
#[derive(Debug, Clone)]
pub struct Failure {
    pub code: &'static str,
    pub message: String,
}

impl Failure {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn failed(message: impl Into<String>) -> Self {
        Self::new("failed", message)
    }

    pub fn gone() -> Self {
        Self::new("gone", "The window is no longer open.")
    }
}

pub type Outcome<T> = Result<T, Failure>;

pub fn field<'a>(req: &'a Value, name: &str) -> Outcome<&'a Value> {
    req.get(name)
        .ok_or_else(|| Failure::failed(format!("The request needs {name}.")))
}

pub fn string(req: &Value, name: &str) -> Outcome<String> {
    let value = field(req, name)?;
    value
        .as_str()
        .map(str::to_string)
        .ok_or_else(|| Failure::failed(format!("{name} must be a string.")))
}

pub fn opt_string(req: &Value, name: &str) -> Outcome<Option<String>> {
    match req.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(text)) => Ok(Some(text.clone())),
        Some(_) => Err(Failure::failed(format!("{name} must be a string."))),
    }
}

pub fn number(req: &Value, name: &str) -> Outcome<i64> {
    let value = field(req, name)?;
    value
        .as_f64()
        .filter(|n| n.is_finite())
        .map(|n| n.round() as i64)
        .ok_or_else(|| Failure::failed(format!("{name} must be a number.")))
}

pub fn opt_number(req: &Value, name: &str) -> Outcome<Option<i64>> {
    match req.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(_) => number(req, name).map(Some),
    }
}

pub fn string_array(req: &Value, name: &str) -> Outcome<Vec<String>> {
    match req.get(name) {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(items)) => {
            let mut out = Vec::with_capacity(items.len());
            for item in items {
                let text = item
                    .as_str()
                    .ok_or_else(|| Failure::failed(format!("{name} must be a list of strings.")))?;
                out.push(text.to_string());
            }
            Ok(out)
        }
        Some(_) => Err(Failure::failed(format!(
            "{name} must be a list of strings."
        ))),
    }
}

pub fn truncate_chars(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        return text.to_string();
    }
    text.chars().take(max).collect()
}
