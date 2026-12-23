//! The stdin/stdout protocol shared with Ghosthands (docs/camera-helper.md).
//!
//! Control lines are one UTF-8 JSON object per line. Frames are a 4-byte
//! big-endian length followed by that many bytes: a raw NV12 picture, or one
//! encoded H.264 picture. JSON starts with `{`
//! (0x7b) and frame lengths are capped at 64 MiB, so the first byte of a frame
//! is never `{`.

use std::io::Read;

pub const MAX_CONTROL_LINE: usize = 64 * 1024;
pub const MAX_FRAME_BYTES: usize = 64 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PixelFormat {
    Nv12,
    H264,
}

/// Which frame lengths are allowed right now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FrameRule {
    /// The camera is not started, so no frame may arrive.
    None,
    /// Raw pictures all have the same length.
    Exact(usize),
    /// Encoded pictures vary in length.
    Any,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Control {
    Start { width: u32, height: u32, fps: u32, format: PixelFormat },
    Stop,
    /// A valid control object with a type the helper does not act on.
    Ignored(String),
}

#[derive(Debug, PartialEq, Eq)]
pub enum Incoming {
    Control(Control),
    Frame(Vec<u8>),
}

/// Bytes in one NV12 frame: a full Y plane then interleaved U/V samples.
pub fn expected_nv12_bytes(width: u32, height: u32) -> Result<usize, String> {
    if width == 0 || height == 0 {
        return Err("The camera frame size must be greater than zero.".to_string());
    }
    if width % 2 != 0 || height % 2 != 0 {
        return Err(format!("NV12 needs an even width and height, not {width} x {height}."));
    }
    let pixels = u64::from(width)
        .checked_mul(u64::from(height))
        .ok_or_else(|| "The camera frame size is too large.".to_string())?;
    let bytes = pixels
        .checked_mul(3)
        .and_then(|value| value.checked_div(2))
        .ok_or_else(|| "The camera frame size is too large.".to_string())?;
    if bytes > MAX_FRAME_BYTES as u64 {
        return Err(format!(
            "A {width} x {height} NV12 frame is {bytes} bytes, more than the {MAX_FRAME_BYTES} byte limit."
        ));
    }
    Ok(bytes as usize)
}

pub fn started_line() -> Vec<u8> {
    b"{\"type\":\"started\"}\n".to_vec()
}

pub fn stopped_line() -> Vec<u8> {
    b"{\"type\":\"stopped\"}\n".to_vec()
}

pub fn error_line(message: &str) -> Vec<u8> {
    format!("{{\"type\":\"error\",\"message\":{}}}\n", json_string(message)).into_bytes()
}

fn json_string(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for ch in value.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// Parses one control line (without the newline) and validates the ones the helper acts on.
pub fn parse_control_line(line: &[u8]) -> Result<Control, String> {
    if line.len() > MAX_CONTROL_LINE {
        return Err(format!(
            "The control line is {} bytes, more than the {MAX_CONTROL_LINE} byte limit.",
            line.len()
        ));
    }
    let text = std::str::from_utf8(line).map_err(|_| "The control line is not valid UTF-8.".to_string())?;
    let mut parser = JsonParser::new(text);
    let value = parser.parse_value().map_err(|message| format!("Invalid JSON control line: {message}"))?;
    parser.skip_whitespace();
    if parser.pos != parser.bytes.len() {
        return Err("Invalid JSON control line: unexpected text after the object.".to_string());
    }
    let JsonValue::Object(fields) = value else {
        return Err("A control line must be a JSON object with a string type.".to_string());
    };
    let mut kind: Option<String> = None;
    for (key, value) in &fields {
        if key == "type" {
            match value {
                JsonValue::String(text) if !text.is_empty() => kind = Some(text.clone()),
                _ => return Err("A control line needs a non-empty string type.".to_string()),
            }
            break;
        }
    }
    let kind = kind.ok_or_else(|| "A control line needs a string type.".to_string())?;
    match kind.as_str() {
        "start" => parse_start(&fields),
        "stop" => Ok(Control::Stop),
        _ => Ok(Control::Ignored(kind)),
    }
}

fn field<'a>(fields: &'a [(String, JsonValue)], name: &str) -> Option<&'a JsonValue> {
    fields.iter().rev().find(|(key, _)| key == name).map(|(_, value)| value)
}

fn positive_u32(fields: &[(String, JsonValue)], name: &str) -> Result<u32, String> {
    let value = field(fields, name).ok_or_else(|| format!("The start message needs {name}."))?;
    let JsonValue::Number(raw) = value else {
        return Err(format!("The start message field {name} must be a whole number."));
    };
    let parsed: u32 = raw
        .parse()
        .map_err(|_| format!("The start message field {name} must be a positive whole number."))?;
    if parsed == 0 {
        return Err(format!("The start message field {name} must be greater than zero."));
    }
    Ok(parsed)
}

fn parse_start(fields: &[(String, JsonValue)]) -> Result<Control, String> {
    let format = match field(fields, "pixelFormat") {
        None => PixelFormat::Nv12,
        Some(JsonValue::String(text)) if text == "nv12" => PixelFormat::Nv12,
        Some(JsonValue::String(text)) if text == "h264" => PixelFormat::H264,
        Some(_) => return Err("The camera helper only accepts nv12 or h264 frames.".to_string()),
    };
    let width = positive_u32(fields, "width")?;
    let height = positive_u32(fields, "height")?;
    let fps = positive_u32(fields, "fps")?;
    if fps > 240 {
        return Err(format!("The frame rate {fps} is too high; use at most 240 fps."));
    }
    expected_nv12_bytes(width, height)?;
    Ok(Control::Start { width, height, fps, format })
}

enum JsonValue {
    Null,
    Bool,
    Number(String),
    String(String),
    Array,
    Object(Vec<(String, JsonValue)>),
}

struct JsonParser<'a> {
    bytes: &'a [u8],
    pos: usize,
    depth: u32,
}

impl<'a> JsonParser<'a> {
    fn new(text: &'a str) -> Self {
        Self { bytes: text.as_bytes(), pos: 0, depth: 0 }
    }

    fn skip_whitespace(&mut self) {
        while let Some(byte) = self.bytes.get(self.pos) {
            if matches!(byte, b' ' | b'\t' | b'\r' | b'\n') {
                self.pos += 1;
            } else {
                break;
            }
        }
    }

    fn parse_value(&mut self) -> Result<JsonValue, String> {
        self.depth += 1;
        if self.depth > 32 {
            return Err("the JSON is nested too deeply.".to_string());
        }
        self.skip_whitespace();
        let byte = *self.bytes.get(self.pos).ok_or_else(|| "the JSON ends early.".to_string())?;
        let value = match byte {
            b'{' => self.parse_object(),
            b'[' => self.parse_array(),
            b'"' => self.parse_string().map(JsonValue::String),
            b't' => self.parse_literal("true", JsonValue::Bool),
            b'f' => self.parse_literal("false", JsonValue::Bool),
            b'n' => self.parse_literal("null", JsonValue::Null),
            b'-' | b'0'..=b'9' => self.parse_number(),
            _ => Err(format!("unexpected character at byte {}.", self.pos)),
        };
        self.depth -= 1;
        value
    }

    fn parse_literal(&mut self, literal: &str, value: JsonValue) -> Result<JsonValue, String> {
        if self.bytes[self.pos..].starts_with(literal.as_bytes()) {
            self.pos += literal.len();
            Ok(value)
        } else {
            Err(format!("unexpected token at byte {}.", self.pos))
        }
    }

    fn parse_object(&mut self) -> Result<JsonValue, String> {
        self.pos += 1;
        let mut fields = Vec::new();
        self.skip_whitespace();
        if self.bytes.get(self.pos) == Some(&b'}') {
            self.pos += 1;
            return Ok(JsonValue::Object(fields));
        }
        loop {
            self.skip_whitespace();
            if self.bytes.get(self.pos) != Some(&b'"') {
                return Err(format!("expected a string key at byte {}.", self.pos));
            }
            let key = self.parse_string()?;
            self.skip_whitespace();
            if self.bytes.get(self.pos) != Some(&b':') {
                return Err(format!("expected a colon at byte {}.", self.pos));
            }
            self.pos += 1;
            let value = self.parse_value()?;
            fields.push((key, value));
            self.skip_whitespace();
            match self.bytes.get(self.pos) {
                Some(b',') => self.pos += 1,
                Some(b'}') => {
                    self.pos += 1;
                    return Ok(JsonValue::Object(fields));
                }
                _ => return Err(format!("expected a comma or closing brace at byte {}.", self.pos)),
            }
        }
    }

    fn parse_array(&mut self) -> Result<JsonValue, String> {
        self.pos += 1;
        self.skip_whitespace();
        if self.bytes.get(self.pos) == Some(&b']') {
            self.pos += 1;
            return Ok(JsonValue::Array);
        }
        loop {
            self.parse_value()?;
            self.skip_whitespace();
            match self.bytes.get(self.pos) {
                Some(b',') => self.pos += 1,
                Some(b']') => {
                    self.pos += 1;
                    return Ok(JsonValue::Array);
                }
                _ => return Err(format!("expected a comma or closing bracket at byte {}.", self.pos)),
            }
        }
    }

    fn parse_string(&mut self) -> Result<String, String> {
        self.pos += 1;
        let mut out = String::new();
        loop {
            let byte = *self.bytes.get(self.pos).ok_or_else(|| "the string ends early.".to_string())?;
            self.pos += 1;
            match byte {
                b'"' => return Ok(out),
                b'\\' => {
                    let escape = *self.bytes.get(self.pos).ok_or_else(|| "the escape ends early.".to_string())?;
                    self.pos += 1;
                    match escape {
                        b'"' => out.push('"'),
                        b'\\' => out.push('\\'),
                        b'/' => out.push('/'),
                        b'b' => out.push('\u{0008}'),
                        b'f' => out.push('\u{000c}'),
                        b'n' => out.push('\n'),
                        b'r' => out.push('\r'),
                        b't' => out.push('\t'),
                        b'u' => {
                            let code = self.parse_hex4()?;
                            if (0xd800..=0xdbff).contains(&code) {
                                if self.bytes.get(self.pos..self.pos + 2) != Some(b"\\u") {
                                    return Err("invalid surrogate pair.".to_string());
                                }
                                self.pos += 2;
                                let low = self.parse_hex4()?;
                                if !(0xdc00..=0xdfff).contains(&low) {
                                    return Err("invalid surrogate pair.".to_string());
                                }
                                let combined = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
                                let ch = char::from_u32(combined).ok_or_else(|| "invalid Unicode escape.".to_string())?;
                                out.push(ch);
                            } else {
                                let ch = char::from_u32(code).ok_or_else(|| "invalid Unicode escape.".to_string())?;
                                out.push(ch);
                            }
                        }
                        _ => return Err("invalid string escape.".to_string()),
                    }
                }
                b if b < 0x20 => return Err("a control character is not allowed in a string.".to_string()),
                b if b < 0x80 => out.push(b as char),
                _ => {
                    self.pos -= 1;
                    let rest = std::str::from_utf8(&self.bytes[self.pos..])
                        .map_err(|_| "the string is not valid UTF-8.".to_string())?;
                    let ch = rest.chars().next().ok_or_else(|| "the string ends early.".to_string())?;
                    self.pos += ch.len_utf8();
                    out.push(ch);
                }
            }
        }
    }

    fn parse_hex4(&mut self) -> Result<u32, String> {
        let slice = self.bytes.get(self.pos..self.pos + 4).ok_or_else(|| "the Unicode escape ends early.".to_string())?;
        let mut value = 0u32;
        for byte in slice {
            let digit = match byte {
                b'0'..=b'9' => u32::from(byte - b'0'),
                b'a'..=b'f' => u32::from(byte - b'a') + 10,
                b'A'..=b'F' => u32::from(byte - b'A') + 10,
                _ => return Err("invalid Unicode escape.".to_string()),
            };
            value = value * 16 + digit;
        }
        self.pos += 4;
        Ok(value)
    }

    fn parse_number(&mut self) -> Result<JsonValue, String> {
        let start = self.pos;
        if self.bytes.get(self.pos) == Some(&b'-') {
            self.pos += 1;
        }
        let digits_start = self.pos;
        while matches!(self.bytes.get(self.pos), Some(b'0'..=b'9')) {
            self.pos += 1;
        }
        if self.pos == digits_start {
            return Err(format!("expected a number at byte {start}."));
        }
        if self.bytes.get(self.pos) == Some(&b'.') {
            self.pos += 1;
            let fraction_start = self.pos;
            while matches!(self.bytes.get(self.pos), Some(b'0'..=b'9')) {
                self.pos += 1;
            }
            if self.pos == fraction_start {
                return Err(format!("expected digits after the decimal point at byte {start}."));
            }
        }
        if matches!(self.bytes.get(self.pos), Some(b'e' | b'E')) {
            self.pos += 1;
            if matches!(self.bytes.get(self.pos), Some(b'+' | b'-')) {
                self.pos += 1;
            }
            let exponent_start = self.pos;
            while matches!(self.bytes.get(self.pos), Some(b'0'..=b'9')) {
                self.pos += 1;
            }
            if self.pos == exponent_start {
                return Err(format!("expected digits in the exponent at byte {start}."));
            }
        }
        let raw = std::str::from_utf8(&self.bytes[start..self.pos])
            .map_err(|_| "invalid number.".to_string())?
            .to_string();
        Ok(JsonValue::Number(raw))
    }
}

/// Reads control lines and length-prefixed frames from a byte stream.
pub struct MessageReader<R: Read> {
    inner: R,
}

impl<R: Read> MessageReader<R> {
    pub fn new(inner: R) -> Self {
        Self { inner }
    }

    fn read_byte(&mut self) -> Result<Option<u8>, String> {
        let mut byte = [0u8; 1];
        loop {
            match self.inner.read(&mut byte) {
                Ok(0) => return Ok(None),
                Ok(_) => return Ok(Some(byte[0])),
                Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(error) => return Err(format!("Could not read from Ghosthands: {error}")),
            }
        }
    }

    /// Reads one control line or frame. `expected_frame_bytes` is set while a format is active.
    pub fn read_message(&mut self, rule: FrameRule) -> Result<Option<Incoming>, String> {
        let mut first = match self.read_byte()? {
            Some(byte) => byte,
            None => return Ok(None),
        };
        while first == b'\n' || first == b'\r' {
            first = match self.read_byte()? {
                Some(byte) => byte,
                None => return Ok(None),
            };
        }
        if first == b'{' {
            let mut line = vec![first];
            loop {
                let byte = self
                    .read_byte()?
                    .ok_or_else(|| "The control line ended before a newline.".to_string())?;
                if byte == b'\n' {
                    break;
                }
                if line.len() >= MAX_CONTROL_LINE {
                    return Err(format!("The control line is longer than the {MAX_CONTROL_LINE} byte limit."));
                }
                line.push(byte);
            }
            if line.last() == Some(&b'\r') {
                line.pop();
            }
            return parse_control_line(&line).map(|control| Some(Incoming::Control(control)));
        }
        let b1 = self.read_byte()?.ok_or_else(|| "The frame length ended early.".to_string())?;
        let b2 = self.read_byte()?.ok_or_else(|| "The frame length ended early.".to_string())?;
        let b3 = self.read_byte()?.ok_or_else(|| "The frame length ended early.".to_string())?;
        let length = u32::from_be_bytes([first, b1, b2, b3]) as usize;
        if length == 0 || length > MAX_FRAME_BYTES {
            return Err(format!("The frame length {length} is outside the allowed 1 to {MAX_FRAME_BYTES} bytes."));
        }
        match rule {
            FrameRule::None => return Err("A frame arrived before the camera was started.".to_string()),
            FrameRule::Exact(expected) if length != expected => {
                return Err(format!("The frame is {length} bytes, but the active NV12 format needs {expected} bytes."));
            }
            FrameRule::Exact(_) | FrameRule::Any => {}
        }
        let mut data = vec![0u8; length];
        self.inner
            .read_exact(&mut data)
            .map_err(|error| format!("The frame data ended early: {error}"))?;
        Ok(Some(Incoming::Frame(data)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn parses_start_and_stop_controls() {
        let start = parse_control_line(
            br#"{"type":"start","width":1280,"height":720,"fps":30,"pixelFormat":"nv12"}"#,
        )
        .unwrap();
        assert_eq!(start, Control::Start { width: 1280, height: 720, fps: 30, format: PixelFormat::Nv12 });
        assert_eq!(parse_control_line(br#"{"type":"stop"}"#).unwrap(), Control::Stop);
        assert_eq!(
            parse_control_line(br#"{"type":"status","ok":true,"nested":{"a":[1,2]}}"#).unwrap(),
            Control::Ignored("status".to_string())
        );
    }

    #[test]
    fn rejects_bad_control_lines() {
        assert!(parse_control_line(br#"{"width":2}"#).is_err());
        assert!(parse_control_line(br#"{"type":7}"#).is_err());
        assert!(parse_control_line(br#"["type"]"#).is_err());
        assert!(parse_control_line(br#""type":"start""#).is_err());
        assert!(parse_control_line(br#"{"type":"start","width":3,"height":2,"fps":30}"#).is_err());
        assert!(parse_control_line(br#"{"type":"start","width":2,"height":2,"fps":30,"pixelFormat":"h265"}"#).is_err());
        assert!(parse_control_line(br#"{"type":"start","width":2.5,"height":2,"fps":30}"#).is_err());
        assert!(parse_control_line(br#"{"type":"start","width":2,"height":2,"fps":0}"#).is_err());
        let long = format!("{{\"type\":\"{}\"}}", "a".repeat(MAX_CONTROL_LINE));
        assert!(parse_control_line(long.as_bytes()).is_err());
    }

    #[test]
    fn parses_escaped_strings_and_numbers() {
        let control = parse_control_line(br#"{"type":"start","width":4,"height":2,"fps":15}"#).unwrap();
        assert_eq!(control, Control::Start { width: 4, height: 2, fps: 15, format: PixelFormat::Nv12 });
        let ignored = parse_control_line(br#"{"type":"\u0073tatus","note":"a\nb\"c"}"#).unwrap();
        assert_eq!(ignored, Control::Ignored("status".to_string()));
    }

    #[test]
    fn computes_nv12_sizes_and_limits() {
        assert_eq!(expected_nv12_bytes(1280, 720).unwrap(), 1_382_400);
        assert_eq!(expected_nv12_bytes(2, 2).unwrap(), 6);
        assert!(expected_nv12_bytes(1920, 1080).is_ok());
        assert!(expected_nv12_bytes(0, 2).is_err());
        assert!(expected_nv12_bytes(3, 2).is_err());
        assert!(expected_nv12_bytes(16384, 16384).is_err());
    }

    #[test]
    fn encodes_control_lines_with_escaped_errors() {
        assert_eq!(String::from_utf8(started_line()).unwrap(), "{\"type\":\"started\"}\n");
        assert_eq!(String::from_utf8(stopped_line()).unwrap(), "{\"type\":\"stopped\"}\n");
        let line = String::from_utf8(error_line("bad \"frame\"\n")).unwrap();
        assert_eq!(line, "{\"type\":\"error\",\"message\":\"bad \\\"frame\\\"\\n\"}\n");
        assert_eq!(line.matches('\n').count(), 1);
    }

    #[test]
    fn reads_controls_and_frames_in_order() {
        let frame = [9u8, 8, 7, 6, 5, 4];
        let mut bytes = b"{\"type\":\"start\",\"width\":2,\"height\":2,\"fps\":30,\"pixelFormat\":\"nv12\"}\n".to_vec();
        bytes.extend_from_slice(&(frame.len() as u32).to_be_bytes());
        bytes.extend_from_slice(&frame);
        bytes.extend_from_slice(b"{\"type\":\"stop\"}\n");
        let mut reader = MessageReader::new(Cursor::new(bytes));
        assert_eq!(
            reader.read_message(FrameRule::None).unwrap(),
            Some(Incoming::Control(Control::Start { width: 2, height: 2, fps: 30, format: PixelFormat::Nv12 }))
        );
        let expected = FrameRule::Exact(6);
        match reader.read_message(expected).unwrap() {
            Some(Incoming::Frame(data)) => assert_eq!(data, frame),
            other => panic!("expected frame, got {other:?}"),
        }
        assert_eq!(reader.read_message(FrameRule::None).unwrap(), Some(Incoming::Control(Control::Stop)));
        assert!(reader.read_message(FrameRule::None).unwrap().is_none());
    }

    #[test]
    fn accepts_encoded_frames_of_any_length() {
        let start = parse_control_line(br#"{"type":"start","width":4,"height":2,"fps":30,"pixelFormat":"h264"}"#).unwrap();
        assert_eq!(start, Control::Start { width: 4, height: 2, fps: 30, format: PixelFormat::H264 });
        let mut reader = MessageReader::new(Cursor::new([0, 0, 0, 3, 1, 2, 3]));
        assert_eq!(reader.read_message(FrameRule::Any).unwrap(), Some(Incoming::Frame(vec![1, 2, 3])));
    }

    #[test]
    fn rejects_bad_frame_lengths_before_allocating() {
        let mut reader = MessageReader::new(Cursor::new(vec![0, 0, 0, 0]));
        assert!(reader.read_message(FrameRule::Exact(6)).unwrap_err().contains("outside"));
        let mut reader = MessageReader::new(Cursor::new(vec![0x7f, 0xff, 0xff, 0xff]));
        assert!(reader.read_message(FrameRule::Exact(6)).unwrap_err().contains("outside"));
        let mut reader = MessageReader::new(Cursor::new(vec![0, 0, 0, 4, 1, 2, 3, 4]));
        assert!(reader.read_message(FrameRule::Exact(6)).unwrap_err().contains("needs 6"));
        let mut reader = MessageReader::new(Cursor::new(vec![0, 0, 0, 4, 1, 2, 3, 4]));
        assert!(reader.read_message(FrameRule::None).unwrap_err().contains("before the camera was started"));
    }

    #[test]
    fn rejects_a_truncated_frame() {
        let mut reader = MessageReader::new(Cursor::new(vec![0, 0, 0, 6, 1, 2, 3]));
        assert!(reader.read_message(FrameRule::Exact(6)).unwrap_err().contains("ended early"));
    }
}
